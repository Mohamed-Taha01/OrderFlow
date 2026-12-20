import type { CartQuote, DashboardView, OrderDetail, StoreSettings } from '@orderflow/shared';
import { createBody, detailOf, insertOrder } from './support/admin-orders';
import { employeeOf, ownerWithStore } from './support/accounts';
import { bootApp, newAgent, type TestApp } from './support/app';
import { checkoutBody, quoteBody } from './support/checkout';
import { createProduct } from './support/storefront';

/**
 * specs/011-daily-dashboard contracts/http-api.md § SettingsAdminController,
 * as orderflow_api: the shipping fee (US2, SC-003), the low-stock threshold
 * (US3), the different-reviewer setting through the route (US4, scenario 10,
 * SC-004), and the permission (US5, SC-005).
 */
describe('Store settings (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  const patch = (agent: Awaited<ReturnType<typeof ownerWithStore>>['agent'], body: unknown) =>
    agent.patch('/api/admin/settings').send(body as object);

  async function denials(userId: string): Promise<number> {
    const { rows } = await t.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM permission_denials WHERE user_id = $1 AND permission_key = 'settings.manage'`,
      [userId],
    );
    return rows[0].n;
  }

  describe('shipping fee (US2)', () => {
    it('reads the defaults of a new store', async () => {
      const owner = await ownerWithStore(t);
      const response = await owner.agent.get('/api/admin/settings').expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body as StoreSettings).toEqual({
        shippingFee: '0.00',
        lowStockThreshold: 3,
        requireDifferentReviewer: false,
      });
    });

    it('applies a new fee to new quotes and orders only, and refuses a checkout on the old quote (SC-003)', async () => {
      const owner = await ownerWithStore(t);
      const product = await createProduct(t.db, owner.storeId, { basePrice: '200.00', variants: [{ physical: 50 }] });
      const variantId = product.variantIds[0];
      const shop = (path: string) => `/api/public/stores/${owner.store.slug}${path}`;

      const earlier = await owner.agent
        .post('/api/admin/orders')
        .send(createBody([{ variantId, quantity: 1 }]))
        .expect(201);
      const oldQuote = (await newAgent(t).post(shop('/cart')).send(quoteBody([{ variantId, quantity: 1 }])).expect(200))
        .body as CartQuote;
      expect(oldQuote.shippingFee).toBe('0.00');

      const saved = await patch(owner.agent, { shippingFee: '60' }).expect(200);
      expect(saved.headers['cache-control']).toBe('no-store');
      expect(saved.body).toEqual({ shippingFee: '60.00', lowStockThreshold: 3, requireDifferentReviewer: false });

      const before = await detailOf(owner.agent, (earlier.body as OrderDetail).id);
      expect(before).toMatchObject({ shippingFee: '0.00', total: '200.00' });

      const newQuote = (await newAgent(t).post(shop('/cart')).send(quoteBody([{ variantId, quantity: 1 }])).expect(200))
        .body as CartQuote;
      expect(newQuote.shippingFee).toBe('60.00');

      const refused = await newAgent(t).post(shop('/orders')).send(checkoutBody(oldQuote)).expect(409);
      expect(refused.body.reasons).toContain('fee_changed');

      const placed = await newAgent(t).post(shop('/orders')).send(checkoutBody(newQuote));
      expect(placed.status).toBe(201);

      const later = await owner.agent
        .post('/api/admin/orders')
        .send(createBody([{ variantId, quantity: 1 }]))
        .expect(201);
      expect(later.body as OrderDetail).toMatchObject({ shippingFee: '60.00', total: '260.00' });
    });

    it('accepts a free fee of 0', async () => {
      const owner = await ownerWithStore(t);
      await patch(owner.agent, { shippingFee: '15.5' }).expect(200);
      const saved = await patch(owner.agent, { shippingFee: 0 }).expect(200);
      expect(saved.body.shippingFee).toBe('0.00');
    });

    it.each([
      ['-1', 'money_negative'],
      ['1.234', 'money_too_many_decimals'],
      ['abc', 'money_invalid'],
      ['99999999999', 'money_invalid'],
    ])('refuses the fee %p on its field with %s, changing nothing', async (shippingFee, code) => {
      const owner = await ownerWithStore(t);
      const response = await patch(owner.agent, { shippingFee }).expect(400);
      expect(response.body).toMatchObject({ code: 'invalid_input', fields: { shippingFee: code } });
      expect((await owner.agent.get('/api/admin/settings').expect(200)).body.shippingFee).toBe('0.00');
    });

    it('refuses an empty change with no_change', async () => {
      const owner = await ownerWithStore(t);
      const response = await patch(owner.agent, {}).expect(400);
      expect(response.body).toMatchObject({ code: 'invalid_input', fields: { _: 'no_change' } });
    });
  });

  describe('permission (US5)', () => {
    it('refuses a member without settings.manage on both routes, with one denial row each, and changes nothing (SC-005)', async () => {
      const owner = await ownerWithStore(t);
      const everythingElse = await employeeOf(t, owner, [
        'orders.create_manual',
        'orders.confirm',
        'orders.deposit',
        'orders.cancel',
        'catalog.manage',
        'inventory.receive',
        'inventory.adjust',
        'fulfillment.pick',
        'fulfillment.review',
        'fulfillment.pack',
        'shipping.handover',
        'shipping.update',
      ]);

      const read = await everythingElse.agent.get('/api/admin/settings').expect(403);
      expect(read.body).toMatchObject({ code: 'permission_denied', fields: { permission: 'settings.manage' } });
      expect(await denials(everythingElse.userId)).toBe(1);

      await patch(everythingElse.agent, { shippingFee: '99' }).expect(403);
      expect(await denials(everythingElse.userId)).toBe(2);
      expect((await owner.agent.get('/api/admin/settings').expect(200)).body.shippingFee).toBe('0.00');

      // The counters stay open to them (FR-007).
      await everythingElse.agent.get('/api/admin/dashboard').expect(200);
    });

    it('lets a member who holds settings.manage change the settings', async () => {
      const owner = await ownerWithStore(t);
      const manager = await employeeOf(t, owner, ['settings.manage']);
      await patch(manager.agent, { lowStockThreshold: 7 }).expect(200);
      expect((await owner.agent.get('/api/admin/settings').expect(200)).body.lowStockThreshold).toBe(7);
    });

    it('refuses a disabled member on both routes', async () => {
      const owner = await ownerWithStore(t);
      const manager = await employeeOf(t, owner, ['settings.manage']);
      await owner.agent.patch(`/api/admin/members/${manager.membershipId}`).send({ status: 'Disabled' }).expect(200);
      const read = await manager.agent.get('/api/admin/settings');
      expect(read.status).toBe(403);
      expect(read.body.code).toBe('member_disabled');
      expect((await patch(manager.agent, { shippingFee: '5' })).status).toBe(403);
      expect((await owner.agent.get('/api/admin/settings').expect(200)).body.shippingFee).toBe('0.00');
    });
  });

  describe('low-stock threshold (US3)', () => {
    it('moves the dashboard counter and the storefront label together', async () => {
      const owner = await ownerWithStore(t);
      const product = await createProduct(t.db, owner.storeId, {
        variants: [
          { size: 'M', physical: 4 },
          { size: 'L', physical: 6 },
        ],
      });
      const label = async () => {
        const body = (await newAgent(t).get(`/api/public/stores/${owner.store.slug}/products/${product.id}`).expect(200))
          .body as { variants: { size: string; stock: { state: string } }[] };
        return body.variants.find((v) => v.size === 'M')?.stock.state;
      };
      const lowStock = async () =>
        ((await owner.agent.get('/api/admin/dashboard').expect(200)).body as DashboardView).lowStock;

      expect(await lowStock()).toBe(0);
      expect(await label()).toBe('in_stock');

      await patch(owner.agent, { lowStockThreshold: 5 }).expect(200);
      expect(await lowStock()).toBe(1);
      expect(await label()).toBe('low');

      await patch(owner.agent, { lowStockThreshold: 0 }).expect(200);
      expect(await lowStock()).toBe(0);
    });

    it.each([-1, 1.5, 1001, '5', true])('refuses the threshold %p on its field', async (lowStockThreshold) => {
      const owner = await ownerWithStore(t);
      const response = await patch(owner.agent, { lowStockThreshold }).expect(400);
      expect(response.body).toMatchObject({ code: 'invalid_input', fields: { lowStockThreshold: 'threshold_invalid' } });
    });
  });

  describe('different reviewer, set through the route (US4, scenario 10)', () => {
    it('lets the preparer review while off, refuses them while on, accepts another reviewer, and lets them again when off (SC-004)', async () => {
      const owner = await ownerWithStore(t);
      const preparer = await employeeOf(t, owner, ['fulfillment.pick', 'fulfillment.review']);
      const reviewer = await employeeOf(t, owner, ['fulfillment.review']);
      const product = await createProduct(t.db, owner.storeId, {
        variants: [{ size: 'S', physical: 10 }, { size: 'M', physical: 10 }, { size: 'L', physical: 10 }],
      });
      const { id } = await insertOrder(t.db, owner.storeId, {
        lines: product.variantIds.map((variantId) => ({ variantId, quantity: 1 })),
      });
      const { updatedAt } = await detailOf(owner.agent, id);
      await owner.agent
        .post(`/api/admin/orders/${id}/contact-attempts`)
        .send({ expectedUpdatedAt: updatedAt, result: 'Confirmed' })
        .expect(200);
      const base = `/api/admin/fulfillment/orders/${id}`;
      await preparer.agent.post(`${base}/start`).send({}).expect(200);
      const lineIds = (await detailOf(owner.agent, id)).lines.map((line) => line.id);
      for (const lineId of lineIds) {
        await preparer.agent.post(`${base}/lines/${lineId}/pick`).send({ pickedQuantity: 1 }).expect(200);
      }
      const review = (agent: typeof preparer.agent, lineId: string) =>
        agent.post(`${base}/lines/${lineId}/review`).send({});

      expect((await review(preparer.agent, lineIds[0])).status).toBe(200);

      await patch(owner.agent, { requireDifferentReviewer: true }).expect(200);
      const refused = await review(preparer.agent, lineIds[1]);
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('reviewer_is_preparer');
      expect((await review(reviewer.agent, lineIds[1])).status).toBe(200);

      await patch(owner.agent, { requireDifferentReviewer: false }).expect(200);
      expect((await review(preparer.agent, lineIds[2])).status).toBe(200);
    });

    it('refuses a non-boolean switch', async () => {
      const owner = await ownerWithStore(t);
      const response = await patch(owner.agent, { requireDifferentReviewer: 'yes' }).expect(400);
      expect(response.body.fields).toEqual({ requireDifferentReviewer: 'invalid' });
    });
  });
});
