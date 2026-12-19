import type { TrackingView } from '@orderflow/shared';
import { ownerWithStore } from './support/accounts';
import { detailOf, insertOrder } from './support/admin-orders';
import { bootApp, newAgent, type TestApp } from './support/app';
import { handOver, packedOrder, shipmentStatusRequest, shippingVariant } from './support/shipping';

/**
 * specs/010-shipping-tracking contracts/http-api.md § TrackingPublicController:
 * a customer finds their order by number and phone, sees only what §6.6
 * allows, and every miss answers alike.
 */

type Owner = Awaited<ReturnType<typeof ownerWithStore>>;

describe('Customer tracking (e2e)', () => {
  let t: TestApp;
  let owner: Owner;
  let address = 0;

  beforeAll(async () => {
    t = await bootApp();
    owner = await ownerWithStore(t);
  });

  afterAll(async () => {
    await t.close();
  });

  /** Each test looks up from its own client address, so the per-address limit never leaks between tests. */
  function lookup(body: Record<string, unknown>, from = `10.77.0.${(address += 1)}`, slug = owner.store.slug) {
    return newAgent(t).post(`/api/public/stores/${slug}/tracking`).set('X-Forwarded-For', from).send(body);
  }

  const variant = (physical = 20) => shippingVariant(t, owner.storeId, physical);

  async function numberOf(id: string): Promise<string> {
    return (await detailOf(owner.agent, id)).orderNumber;
  }

  it('finds an order by either phone form and a lower-case number with spaces, and shows no private detail', async () => {
    const v = await variant();
    const { orderNumber } = await insertOrder(t.db, owner.storeId, {
      phone: '+201098765432',
      lines: [{ variantId: v, quantity: 2 }],
    });
    const spaced = orderNumber.toLowerCase().replace(/-/g, ' - ');

    for (const [number, phone] of [
      [orderNumber, '01098765432'],
      [spaced, '+20 10 9876 5432'],
    ]) {
      const response = await lookup({ orderNumber: number, phone });
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const view = response.body as TrackingView;
      expect(view).toMatchObject({
        orderNumber,
        label: 'pending_confirmation',
        maskedPhone: '+20 10•• ••• 432',
        total: '600.00',
        deposit: null,
        balanceDue: '600.00',
        preparing: [{ quantity: 2, unitPrice: '300.00' }],
        shipments: [],
      });
      const text = JSON.stringify(view);
      expect(text).not.toContain('98765');
      expect(text).not.toContain(owner.email);
      for (const key of ['area', 'street', 'landmark', 'notes', 'customerName', 'id']) {
        expect(view).not.toHaveProperty(key);
      }
    }
  });

  it('answers each §6.6 label', async () => {
    const v = await variant(50);
    const phone = '01012345678';
    const labelOf = async (id: string) =>
      ((await lookup({ orderNumber: await numberOf(id), phone })).body as TrackingView).label;

    const deposit = await insertOrder(t.db, owner.storeId, { lines: [{ variantId: v, quantity: 1 }] });
    const { updatedAt } = await detailOf(owner.agent, deposit.id);
    await owner.agent
      .post(`/api/admin/orders/${deposit.id}/contact-attempts`)
      .send({ expectedUpdatedAt: updatedAt, result: 'Confirmed', deposit: { amount: '100', channel: 'Cash' } })
      .expect(200);
    const awaiting = (await lookup({ orderNumber: deposit.orderNumber, phone })).body as TrackingView;
    expect(awaiting).toMatchObject({ label: 'awaiting_deposit', deposit: '100.00' });

    const ready = await insertOrder(t.db, owner.storeId, { lines: [{ variantId: v, quantity: 1 }] });
    const readyAt = (await detailOf(owner.agent, ready.id)).updatedAt;
    await owner.agent
      .post(`/api/admin/orders/${ready.id}/contact-attempts`)
      .send({ expectedUpdatedAt: readyAt, result: 'Confirmed' })
      .expect(200);
    expect(await labelOf(ready.id)).toBe('confirmed');

    const partial = await packedOrder(t, owner.agent, owner.storeId, [
      { variantId: v, quantity: 1 },
      { variantId: v, quantity: 3 },
    ], [0]);
    await handOver(owner.agent, partial.id, [{ orderItemId: partial.lineIds[0], quantity: 1 }], {
      courier: 'بوسطة',
      trackingNumber: 'BST-77',
      customerAgreementNote: 'موافق',
    });
    const both = (await lookup({ orderNumber: partial.orderNumber, phone })).body as TrackingView;
    expect(both).toMatchObject({
      label: 'partially_shipped',
      preparing: [{ quantity: 3 }],
      shipments: [{ courier: 'بوسطة', trackingNumber: 'BST-77', lines: [{ quantity: 1 }] }],
    });
    expect(JSON.stringify(both)).not.toContain('موافق');

    const failed = await packedOrder(t, owner.agent, owner.storeId, [{ variantId: v, quantity: 1 }]);
    const out = await handOver(owner.agent, failed.id, [{ orderItemId: failed.lineIds[0], quantity: 1 }]);
    await shipmentStatusRequest(owner.agent, out.shipmentId, 'Failed').expect(200);
    const shipped = (await lookup({ orderNumber: failed.orderNumber, phone })).body as TrackingView;
    expect(shipped.label).toBe('shipped');
    expect(JSON.stringify(shipped)).not.toContain('Failed');

    await shipmentStatusRequest(owner.agent, out.shipmentId, 'Delivered').expect(200);
    expect(await labelOf(failed.id)).toBe('delivered');

    const cancelledAt = (await detailOf(owner.agent, ready.id)).updatedAt;
    await owner.agent
      .post(`/api/admin/orders/${ready.id}/cancel`)
      .send({ expectedUpdatedAt: cancelledAt, reason: 'x' })
      .expect(200);
    const cancelled = (await lookup({ orderNumber: ready.orderNumber, phone })).body as TrackingView;
    expect(cancelled).toMatchObject({ label: 'cancelled', preparing: [], shipments: [] });
  });

  it('answers byte-identical 404s for an unknown number, another store’s number, a wrong phone, and a malformed phone', async () => {
    const v = await variant();
    const own = await insertOrder(t.db, owner.storeId, { lines: [{ variantId: v, quantity: 1 }] });
    const other = await ownerWithStore(t);
    const ov = await shippingVariant(t, other.storeId);
    const elsewhere = await insertOrder(t.db, other.storeId, { lines: [{ variantId: ov, quantity: 1 }] });

    const misses = [
      { orderNumber: 'NOPE-0000-0000', phone: '01012345678' },
      { orderNumber: elsewhere.orderNumber, phone: '01012345678' },
      { orderNumber: own.orderNumber, phone: '01011111111' },
      { orderNumber: own.orderNumber, phone: '12345' },
    ];
    const bodies = [];
    for (const body of misses) {
      const response = await lookup(body);
      expect(response.status).toBe(404);
      bodies.push(response.text);
    }
    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(bodies[0])).toEqual({ code: 'order_not_found', message: 'Order not found.' });

    expect((await lookup({ orderNumber: own.orderNumber })).status).toBe(400);
    expect((await lookup({ orderNumber: own.orderNumber, phone: '01012345678' }, '10.77.9.9', 'no-such-store')).status).toBe(
      404,
    );
  });

  it('answers 429 after 10 lookups a minute from one address', async () => {
    const from = '10.78.0.1';
    for (let i = 0; i < 10; i += 1) {
      expect((await lookup({ orderNumber: `ADDR-${i}`, phone: '01012345678' }, from)).status).toBe(404);
    }
    const refused = await lookup({ orderNumber: 'ADDR-10', phone: '01012345678' }, from);
    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe('too_many_requests');
  });

  it('answers 429 after 20 lookups of one number in 15 minutes, from any address', async () => {
    const number = 'many-0000-0001';
    for (let i = 0; i < 20; i += 1) {
      const response = await lookup({ orderNumber: i % 2 ? number : number.toUpperCase(), phone: '01012345678' }, `10.79.0.${i + 1}`);
      expect(response.status).toBe(404);
    }
    const refused = await lookup({ orderNumber: number, phone: '01012345678' }, '10.79.1.1');
    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe('too_many_requests');
  });
});
