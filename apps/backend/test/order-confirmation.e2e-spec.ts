import type { OrderActionResult, OrderDetail, OrderRow, Page } from '@orderflow/shared';
import type TestAgent from 'supertest/lib/agent';
import { employeeOf, ownerWithStore } from './support/accounts';
import { countAll, detailOf, editBody, insertOrder } from './support/admin-orders';
import { bootApp, type TestApp } from './support/app';
import { handOver, packedOrder, shipmentStatusRequest } from './support/shipping';
import { createProduct } from './support/storefront';

/**
 * specs/007-order-confirmation contracts/http-api.md: calls, confirmation,
 * reservation, deposit, and cancellation, against the real database as
 * orderflow_api.
 */

type Owner = Awaited<ReturnType<typeof ownerWithStore>>;

describe('Order confirmation (e2e)', () => {
  let t: TestApp;
  let owner: Owner;
  let moderator: Awaited<ReturnType<typeof employeeOf>>;

  beforeAll(async () => {
    t = await bootApp();
    owner = await ownerWithStore(t);
    moderator = await employeeOf(t, owner, [
      'orders.create_manual',
      'orders.confirm',
      'orders.deposit',
      'orders.cancel',
    ]);
  });

  afterAll(async () => {
    await t.close();
  });

  /** A published variant with `physical` pieces, priced 500. */
  async function variant(physical: number): Promise<string> {
    const product = await createProduct(t.db, owner.storeId, {
      basePrice: '500.00',
      variants: [{ size: 'M', color: 'أسود', physical }],
    });
    return product.variantIds[0];
  }

  async function order(lines: { variantId: string; quantity: number }[]): Promise<string> {
    return (await insertOrder(t.db, owner.storeId, { lines })).id;
  }

  async function stock(variantId: string): Promise<{ physical: number; reserved: number }> {
    const { rows } = await t.db.query<{ physical: number; reserved: number }>(
      'SELECT physical_quantity AS physical, reserved_quantity AS reserved FROM inventory WHERE variant_id = $1',
      [variantId],
    );
    return rows[0];
  }

  async function denials(userId: string, key: string): Promise<number> {
    const { rows } = await t.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM permission_denials WHERE user_id = $1 AND permission_key = $2',
      [userId, key],
    );
    return rows[0].n;
  }

  /** Sends an action with the `updatedAt` the agent sees now. */
  async function act(
    agent: TestAgent,
    id: string,
    path: string,
    body: Record<string, unknown> = {},
    method: 'post' | 'put' = 'post',
  ) {
    const { updatedAt } = await detailOf(agent, id);
    return agent[method](`/api/admin/orders/${id}${path}`).send({ expectedUpdatedAt: updatedAt, ...body });
  }

  /** An action that must succeed. */
  async function ok(...args: Parameters<typeof act>): Promise<OrderActionResult> {
    const response = await act(...args);
    expect({ status: response.status, body: response.body }).toMatchObject({ status: 200 });
    return response.body as OrderActionResult;
  }

  describe('confirmation and reservation (US1, scenario 2)', () => {
    it('reserves every open line once and moves the order to Ready', async () => {
      const v = await variant(10);
      const id = await order([{ variantId: v, quantity: 3 }]);

      const response = await act(moderator.agent, id, '/contact-attempts', { result: 'Confirmed', notes: 'وافقت' });
      expect(response.status).toBe(200);
      const result = response.body as OrderActionResult;
      expect(result.outcome).toBe('ready');
      expect(result.order).toMatchObject({
        orderStatus: 'Ready',
        badge: 'ready',
        editable: false,
        contact: { confirmed: true, latest: { result: 'Confirmed', notes: 'وافقت', by: { email: moderator.email } } },
      });
      expect(result.order.lines[0].available).toBeNull();
      expect(result.order.timeline.map((entry) => entry.event)).toEqual([
        'created',
        'contact_attempt',
        'reserved',
        'status_changed',
      ]);
      expect(result.order.timeline[2].lineId).toBe(result.order.lines[0].id);
      expect(await stock(v)).toEqual({ physical: 10, reserved: 3 });
    });

    it('refuses a repeat as not awaiting confirmation, and an old view as stale', async () => {
      const v = await variant(5);
      const id = await order([{ variantId: v, quantity: 1 }]);
      const before = await detailOf(moderator.agent, id);
      await ok(moderator.agent, id, '/contact-attempts', { result: 'Confirmed' });

      const repeat = await act(moderator.agent, id, '/contact-attempts', { result: 'Confirmed' });
      expect(repeat.status).toBe(409);
      expect(repeat.body.code).toBe('order_not_awaiting_confirmation');

      const stale = await moderator.agent
        .post(`/api/admin/orders/${id}/contact-attempts`)
        .send({ expectedUpdatedAt: before.updatedAt, result: 'Confirmed' });
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe('order_stale');
      expect((stale.body.order as OrderDetail).orderStatus).toBe('Ready');
      expect(await stock(v)).toEqual({ physical: 5, reserved: 1 });
    });

    it('refuses a member without orders.confirm with 403 and a denial row', async () => {
      const clerk = await employeeOf(t, owner, ['orders.create_manual']);
      const id = await order([{ variantId: await variant(2), quantity: 1 }]);
      const response = await act(clerk.agent, id, '/contact-attempts', { result: 'NoAnswer' });
      expect(response.status).toBe(403);
      expect(await denials(clerk.userId, 'orders.confirm')).toBe(1);
    });

    it('answers an order of another store, or no order, as not found', async () => {
      const other = await ownerWithStore(t);
      const product = await createProduct(t.db, other.storeId, { variants: [{ physical: 2 }] });
      const foreign = (await insertOrder(t.db, other.storeId, { lines: [{ variantId: product.variantIds[0], quantity: 1 }] }))
        .id;
      const response = await moderator.agent
        .post(`/api/admin/orders/${foreign}/contact-attempts`)
        .send({ expectedUpdatedAt: new Date().toISOString(), result: 'Confirmed' });
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('order_not_found');
      expect((await countAll(t.db, other.storeId)).reservations).toBe(0);
    });
  });

  describe('shortage and retry (US2)', () => {
    it('answers a shortage with the short lines and reserves nothing', async () => {
      const short = await variant(1);
      const plenty = await variant(5);
      const id = await order([
        { variantId: plenty, quantity: 1 },
        { variantId: short, quantity: 2 },
      ]);

      const response = await act(moderator.agent, id, '/contact-attempts', { result: 'Confirmed' });
      expect(response.status).toBe(200);
      const result = response.body as OrderActionResult;
      const shortLine = result.order.lines.find((line) => line.variantId === short)!;
      expect(result.outcome).toBe('shortage');
      expect(result.lines).toEqual([{ orderItemId: shortLine.id, wanted: 2, available: 1 }]);
      expect(result.order).toMatchObject({ orderStatus: 'AwaitingConfirmation', contact: { confirmed: true } });
      expect(shortLine.available).toBe(1);
      expect(result.order.timeline.some((entry) => entry.event === 'reservation_refused')).toBe(true);
      expect(await stock(plenty)).toEqual({ physical: 5, reserved: 0 });
    });

    it('refuses a retry before any confirmed call, then reserves after the line is lowered', async () => {
      const v = await variant(1);
      const id = await order([{ variantId: v, quantity: 2 }]);

      const early = await act(moderator.agent, id, '/reservation');
      expect(early.status).toBe(409);
      expect(early.body.code).toBe('order_not_confirmed');

      await ok(moderator.agent, id, '/contact-attempts', { result: 'Confirmed' });
      const detail = await detailOf(moderator.agent, id);
      await moderator.agent
        .patch(`/api/admin/orders/${id}`)
        .send(
          editBody(detail, {
            lines: [{ id: detail.lines[0].id, variantId: v, quantity: 1 }],
          }),
        )
        .expect(200);

      const retry = await act(moderator.agent, id, '/reservation');
      expect(retry.status).toBe(200);
      expect((retry.body as OrderActionResult).outcome).toBe('ready');
      expect(await stock(v)).toEqual({ physical: 1, reserved: 1 });
    });
  });

  describe('deposit (US3, scenario 3)', () => {
    it('waits for the deposit, then reserves on receipt and sets the balance due', async () => {
      const v = await variant(4);
      const id = await order([{ variantId: v, quantity: 2 }]);

      const confirmed = await act(moderator.agent, id, '/contact-attempts', {
        result: 'Confirmed',
        deposit: { amount: '200', channel: 'Vodafone Cash' },
      });
      expect(confirmed.status).toBe(200);
      expect((confirmed.body as OrderActionResult).outcome).toBe('awaiting_deposit');
      expect((confirmed.body as OrderActionResult).order).toMatchObject({
        orderStatus: 'AwaitingConfirmation',
        badge: 'awaiting_deposit',
        deposit: { status: 'AwaitingTransfer', amount: '200.00', channel: 'Vodafone Cash', reference: null },
      });
      expect(await stock(v)).toEqual({ physical: 4, reserved: 0 });

      const corrected = await act(
        moderator.agent,
        id,
        '/deposit',
        { amount: '250.00', channel: 'InstaPay', reference: 'TX-1' },
        'put',
      );
      expect(corrected.status).toBe(200);
      expect((corrected.body as OrderActionResult).order.deposit).toMatchObject({
        amount: '250.00',
        channel: 'InstaPay',
        reference: 'TX-1',
      });

      const received = await act(moderator.agent, id, '/deposit/receive');
      expect(received.status).toBe(200);
      const result = received.body as OrderActionResult;
      expect(result.outcome).toBe('ready');
      expect(result.order).toMatchObject({
        orderStatus: 'Ready',
        total: '1000.00',
        balanceDue: '750.00',
        deposit: { status: 'Received', receivedBy: { email: moderator.email } },
      });
      expect(result.order.timeline.map((entry) => entry.event)).toEqual(
        expect.arrayContaining(['deposit_requested', 'deposit_corrected', 'deposit_received', 'reserved']),
      );
      expect(await stock(v)).toEqual({ physical: 4, reserved: 2 });
    });

    it('withdraws a request and reserves at once', async () => {
      const v = await variant(3);
      const id = await order([{ variantId: v, quantity: 1 }]);
      await ok(moderator.agent, id, '/contact-attempts', {
        result: 'Confirmed',
        deposit: { amount: '100', channel: 'Cash' },
      });

      const withdrawn = await act(moderator.agent, id, '/deposit/withdraw');
      expect(withdrawn.status).toBe(200);
      expect((withdrawn.body as OrderActionResult).order).toMatchObject({
        orderStatus: 'Ready',
        deposit: { status: 'NotRequested', amount: null, channel: null },
      });
    });

    it('refuses an amount above the total, and a deposit without a confirmed call', async () => {
      const v = await variant(3);
      const id = await order([{ variantId: v, quantity: 1 }]);

      const early = await act(moderator.agent, id, '/deposit', { amount: '100', channel: 'Cash' }, 'put');
      expect(early.status).toBe(409);
      expect(early.body.code).toBe('order_not_confirmed');

      const above = await act(moderator.agent, id, '/contact-attempts', {
        result: 'Confirmed',
        deposit: { amount: '501', channel: 'Cash' },
      });
      expect(above.status).toBe(400);
      expect(above.body.fields).toEqual({ 'deposit.amount': 'above_total' });

      const receive = await act(moderator.agent, id, '/deposit/receive');
      expect(receive.status).toBe(409);
      expect(receive.body.code).toBe('deposit_not_awaiting_transfer');
    });

    it('refuses a deposit request from a member without orders.deposit', async () => {
      const caller = await employeeOf(t, owner, ['orders.confirm']);
      const id = await order([{ variantId: await variant(2), quantity: 1 }]);
      const response = await act(caller.agent, id, '/contact-attempts', {
        result: 'Confirmed',
        deposit: { amount: '100', channel: 'Cash' },
      });
      expect(response.status).toBe(403);
      expect(await denials(caller.userId, 'orders.deposit')).toBe(1);
      expect((await detailOf(caller.agent, id)).contact.latest).toBeNull();
    });

    it('refuses an edit that lowers the total below the requested deposit', async () => {
      const v = await variant(5);
      const id = await order([{ variantId: v, quantity: 2 }]);
      await ok(moderator.agent, id, '/contact-attempts', {
        result: 'Confirmed',
        deposit: { amount: '800', channel: 'Cash' },
      });
      const detail = await detailOf(moderator.agent, id);
      const response = await moderator.agent
        .patch(`/api/admin/orders/${id}`)
        .send(editBody(detail, { lines: [{ id: detail.lines[0].id, variantId: v, quantity: 1 }] }));
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('deposit_above_total');
    });
  });

  describe('calls without an answer (US4, scenario 15)', () => {
    it('records the call, keeps the order waiting, and shows it as the latest', async () => {
      const v = await variant(2);
      const id = await order([{ variantId: v, quantity: 1 }]);

      const response = await act(moderator.agent, id, '/contact-attempts', { result: 'NoAnswer', notes: 'لم ترد' });
      expect(response.status).toBe(200);
      const result = response.body as OrderActionResult;
      expect(result.outcome).toBe('recorded');
      expect(result.order).toMatchObject({
        orderStatus: 'AwaitingConfirmation',
        contact: {
          confirmed: false,
          latest: { result: 'NoAnswer', notes: 'لم ترد', by: { email: moderator.email } },
        },
      });
      expect(await stock(v)).toEqual({ physical: 2, reserved: 0 });
    });
  });

  describe('cancellation (US5, scenario 5)', () => {
    it('releases the reservation, keeps the order findable, and refuses a repeat', async () => {
      const v = await variant(5);
      const id = await order([{ variantId: v, quantity: 2 }]);
      await ok(moderator.agent, id, '/contact-attempts', { result: 'Confirmed' });
      expect(await stock(v)).toEqual({ physical: 5, reserved: 2 });

      const response = await act(moderator.agent, id, '/cancel', { reason: 'غيّرت رأيها' });
      expect(response.status).toBe(200);
      const result = response.body as OrderActionResult;
      expect(result.outcome).toBe('cancelled');
      expect(result.order).toMatchObject({ orderStatus: 'Cancelled', badge: 'cancelled' });
      expect(result.order.lines.map((line) => line.lineStatus)).toEqual(['Cancelled']);
      expect(result.order.timeline.some((entry) => entry.event === 'released')).toBe(true);
      expect(await stock(v)).toEqual({ physical: 5, reserved: 0 });

      const list = (await moderator.agent.get('/api/admin/orders?status=Cancelled').expect(200)).body as Page<OrderRow>;
      expect(list.items.map((row) => row.id)).toContain(id);
      const search = (
        await moderator.agent.get(`/api/admin/orders?q=${encodeURIComponent(result.order.orderNumber)}`).expect(200)
      ).body as Page<OrderRow>;
      expect(search.items.map((row) => row.id)).toEqual([id]);

      const repeat = await act(moderator.agent, id, '/cancel', { reason: 'again' });
      expect(repeat.status).toBe(409);
      expect(repeat.body.code).toBe('order_already_cancelled');
      expect(await stock(v)).toEqual({ physical: 5, reserved: 0 });
    });

    it('requires the disposition of a received deposit, and orders.deposit to give it', async () => {
      const v = await variant(3);
      const id = await order([{ variantId: v, quantity: 1 }]);
      await ok(moderator.agent, id, '/contact-attempts', {
        result: 'Confirmed',
        deposit: { amount: '100', channel: 'Cash' },
      });
      await ok(moderator.agent, id, '/deposit/receive');

      const canceller = await employeeOf(t, owner, ['orders.cancel']);
      const missing = await act(canceller.agent, id, '/cancel', { reason: 'x' });
      expect(missing.status).toBe(409);
      expect(missing.body.code).toBe('disposition_required');
      const denied = await act(canceller.agent, id, '/cancel', { reason: 'x', disposition: 'Kept' });
      expect(denied.status).toBe(403);
      expect(await denials(canceller.userId, 'orders.deposit')).toBe(1);

      const done = await act(moderator.agent, id, '/cancel', {
        reason: 'x',
        disposition: 'ReturnedManually',
        dispositionNote: 'حوّلنا',
      });
      expect(done.status).toBe(200);
      expect((done.body as OrderActionResult).order.deposit).toMatchObject({
        status: 'Received',
        disposition: 'ReturnedManually',
      });
    });

    it('refuses a member without orders.cancel', async () => {
      const clerk = await employeeOf(t, owner, ['orders.confirm']);
      const id = await order([{ variantId: await variant(2), quantity: 1 }]);
      const response = await act(clerk.agent, id, '/cancel', { reason: 'x' });
      expect(response.status).toBe(403);
      expect(await denials(clerk.userId, 'orders.cancel')).toBe(1);
    });

    it('cancels on a refused call under orders.confirm alone (E-18)', async () => {
      const caller = await employeeOf(t, owner, ['orders.confirm']);
      const v = await variant(2);
      const id = await order([{ variantId: v, quantity: 1 }]);
      const response = await act(caller.agent, id, '/contact-attempts', { result: 'Refused' });
      expect(response.status).toBe(200);
      const result = response.body as OrderActionResult;
      expect(result.outcome).toBe('cancelled');
      expect(result.order.orderStatus).toBe('Cancelled');
      expect(result.order.timeline.find((entry) => entry.event === 'status_changed' && entry.to === 'Cancelled'))
        .toMatchObject({ reason: 'customer_refused' });
      expect(await stock(v)).toEqual({ physical: 2, reserved: 0 });
    });
  });

  describe('cancellation until delivery (specs/010-shipping-tracking US4)', () => {
    const cancelLine = (agent: TestAgent, id: string, lineId: string, body: Record<string, unknown>) =>
      agent.post(`/api/admin/orders/${id}/lines/${lineId}/cancel`).send(body);

    it('cancels after handover without restocking, and refuses once a shipment is delivered', async () => {
      const v = await variant(3);
      const shipped = await packedOrder(t, owner.agent, owner.storeId, [{ variantId: v, quantity: 1 }]);
      const { shipmentId } = await handOver(owner.agent, shipped.id, [{ orderItemId: shipped.lineIds[0], quantity: 1 }]);
      expect(await stock(v)).toEqual({ physical: 2, reserved: 0 });

      const response = await act(moderator.agent, shipped.id, '/cancel', { reason: 'العميل لغى' });
      expect(response.status).toBe(200);
      const result = response.body as OrderActionResult;
      expect(result.order.orderStatus).toBe('Cancelled');
      expect(result.order.lines.map((line) => line.lineStatus)).toEqual(['Shipped']);
      expect(result.order.shipments[0]).toMatchObject({ id: shipmentId, cancellationRequested: true });
      expect(await stock(v)).toEqual({ physical: 2, reserved: 0 });

      const delivered = await packedOrder(t, owner.agent, owner.storeId, [{ variantId: v, quantity: 1 }]);
      const second = await handOver(owner.agent, delivered.id, [{ orderItemId: delivered.lineIds[0], quantity: 1 }]);
      await shipmentStatusRequest(owner.agent, second.shipmentId, 'Delivered').expect(200);
      const refused = await act(moderator.agent, delivered.id, '/cancel', { reason: 'late' });
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('order_delivered');
    });

    it('cancels one unshipped line, and the last one settles the order after a shipment', async () => {
      const v = await variant(10);
      const o = await packedOrder(t, owner.agent, owner.storeId, [
        { variantId: v, quantity: 2 },
        { variantId: v, quantity: 1 },
      ], [0]);
      expect((await detailOf(moderator.agent, o.id)).lines.map((line) => line.cancellable)).toEqual([true, true]);
      await handOver(owner.agent, o.id, [{ orderItemId: o.lineIds[0], quantity: 2 }], { customerAgreementNote: 'موافق' });
      expect(await stock(v)).toEqual({ physical: 8, reserved: 1 });

      const response = await cancelLine(moderator.agent, o.id, o.lineIds[1], { reason: 'نفد' });
      expect(response.status).toBe(200);
      const result = response.body as OrderActionResult;
      expect(result.outcome).toBe('line_cancelled');
      expect(result.order.orderStatus).toBe('OutForDelivery');
      expect(result.order.lines.map((line) => [line.lineStatus, line.cancellable])).toEqual([
        ['Shipped', false],
        ['Cancelled', false],
      ]);
      expect(await stock(v)).toEqual({ physical: 8, reserved: 0 });

      const again = await cancelLine(moderator.agent, o.id, o.lineIds[1], { reason: 'x' });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('line_cancel_not_allowed');
    });

    it('answers 400 without a reason, 404 for a line of another order, and 403 without the boxes', async () => {
      const v = await variant(5);
      const id = await order([
        { variantId: v, quantity: 1 },
        { variantId: v, quantity: 1 },
      ]);
      await ok(moderator.agent, id, '/contact-attempts', {
        result: 'Confirmed',
        deposit: { amount: '100', channel: 'Cash' },
      });
      await ok(moderator.agent, id, '/deposit/receive');
      const [first] = (await detailOf(moderator.agent, id)).lines.map((line) => line.id);

      const blank = await cancelLine(moderator.agent, id, first, { reason: '  ' });
      expect(blank.status).toBe(400);
      expect(blank.body.code).toBe('invalid_input');

      const otherId = await order([{ variantId: v, quantity: 1 }]);
      const foreign = await cancelLine(moderator.agent, otherId, first, { reason: 'x' });
      expect(foreign.status).toBe(404);
      expect(foreign.body.code).toBe('line_not_found');

      const clerk = await employeeOf(t, owner, ['orders.confirm']);
      expect((await cancelLine(clerk.agent, id, first, { reason: 'x' })).status).toBe(403);
      expect(await denials(clerk.userId, 'orders.cancel')).toBe(1);

      const canceller = await employeeOf(t, owner, ['orders.cancel']);
      const denied = await cancelLine(canceller.agent, id, first, { reason: 'x', disposition: 'Kept' });
      expect(denied.status).toBe(403);
      expect(await denials(canceller.userId, 'orders.deposit')).toBe(1);

      const done = await cancelLine(canceller.agent, id, first, { reason: 'x' });
      expect(done.status).toBe(200);
      expect((done.body as OrderActionResult).order.orderStatus).toBe('Ready');
      expect(await stock(v)).toEqual({ physical: 5, reserved: 1 });
    });
  });
});
