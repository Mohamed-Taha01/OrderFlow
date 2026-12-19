import type { Page, PreparationActionResult, PreparationView, ReadyOrderRow } from '@orderflow/shared';
import type TestAgent from 'supertest/lib/agent';
import { employeeOf, ownerWithStore } from './support/accounts';
import { detailOf, insertOrder } from './support/admin-orders';
import { bootApp, type TestApp } from './support/app';
import { createProduct } from './support/storefront';

/**
 * specs/008-ready-list-picking contracts/http-api.md: the ready list, start,
 * takeover, and picking per line, against the real database as orderflow_api.
 */

type Owner = Awaited<ReturnType<typeof ownerWithStore>>;
type Employee = Awaited<ReturnType<typeof employeeOf>>;

describe('Ready list and picking (e2e)', () => {
  let t: TestApp;
  let owner: Owner;
  let preparer: Employee;
  let colleague: Employee;

  beforeAll(async () => {
    t = await bootApp();
    owner = await ownerWithStore(t);
    preparer = await employeeOf(t, owner, ['fulfillment.pick']);
    colleague = await employeeOf(t, owner, ['fulfillment.pick']);
  });

  afterAll(async () => {
    await t.close();
  });

  async function variant(physical = 20): Promise<string> {
    const product = await createProduct(t.db, owner.storeId, {
      basePrice: '300.00',
      variants: [{ size: 'M', color: 'أسود', physical }],
    });
    return product.variantIds[0];
  }

  /** An order the owner confirmed through the API, so it is Ready and reserved. */
  async function readyOrder(lines: { variantId: string; quantity: number }[]): Promise<{ id: string; lineIds: string[] }> {
    const { id } = await insertOrder(t.db, owner.storeId, { lines });
    const { updatedAt } = await detailOf(owner.agent, id);
    const confirmed = await owner.agent
      .post(`/api/admin/orders/${id}/contact-attempts`)
      .send({ expectedUpdatedAt: updatedAt, result: 'Confirmed' });
    expect(confirmed.body.outcome).toBe('ready');
    const detail = await detailOf(owner.agent, id);
    return { id, lineIds: detail.lines.map((line) => line.id) };
  }

  async function denials(userId: string): Promise<number> {
    const { rows } = await t.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM permission_denials WHERE user_id = $1 AND permission_key = 'fulfillment.pick'`,
      [userId],
    );
    return rows[0].n;
  }

  const start = (agent: TestAgent, id: string) => agent.post(`/api/admin/fulfillment/orders/${id}/start`).send({});
  const takeOver = (agent: TestAgent, id: string) => agent.post(`/api/admin/fulfillment/orders/${id}/takeover`).send({});
  const pick = (agent: TestAgent, id: string, lineId: string, body: Record<string, unknown>) =>
    agent.post(`/api/admin/fulfillment/orders/${id}/lines/${lineId}/pick`).send(body);

  describe('ready list and start (US1)', () => {
    it('lists only Ready orders, oldest first, and a start moves the order off it', async () => {
      const v = await variant();
      const first = await readyOrder([{ variantId: v, quantity: 2 }]);
      const second = await readyOrder([{ variantId: v, quantity: 1 }]);
      const waiting = await insertOrder(t.db, owner.storeId, { lines: [{ variantId: v, quantity: 1 }] });

      const list = await preparer.agent.get('/api/admin/fulfillment/ready');
      expect(list.status).toBe(200);
      expect(list.headers['cache-control']).toBe('no-store');
      const ids = (list.body as Page<ReadyOrderRow>).items.map((row) => row.id);
      expect(ids.indexOf(first.id)).toBeLessThan(ids.indexOf(second.id));
      expect(ids).not.toContain(waiting.id);
      expect((list.body as Page<ReadyOrderRow>).items.find((row) => row.id === first.id)).toMatchObject({
        activeLineCount: 1,
        pieceCount: 2,
        depositStatus: 'NotRequested',
      });

      const started = await start(preparer.agent, first.id);
      expect(started.status).toBe(200);
      const result = started.body as PreparationActionResult;
      expect(result.outcome).toBe('started');
      expect(result.preparation.order).toMatchObject({
        orderStatus: 'InFulfillment',
        badge: 'in_fulfillment',
        preparation: { by: { id: preparer.userId, email: preparer.email } },
      });
      expect(result.preparation.order.timeline.at(-1)).toMatchObject({
        event: 'status_changed',
        from: 'Ready',
        to: 'InFulfillment',
        actor: { kind: 'member', email: preparer.email },
      });

      const after = await preparer.agent.get('/api/admin/fulfillment/ready');
      expect((after.body as Page<ReadyOrderRow>).items.map((row) => row.id)).not.toContain(first.id);
    });

    it('refuses a second start with the current preparer, and a start on a waiting order', async () => {
      const v = await variant();
      const order = await readyOrder([{ variantId: v, quantity: 1 }]);
      await start(preparer.agent, order.id);

      const again = await start(colleague.agent, order.id);
      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({
        code: 'preparation_already_started',
        preparation: { by: { email: preparer.email } },
      });

      const waiting = await insertOrder(t.db, owner.storeId, { lines: [{ variantId: v, quantity: 1 }] });
      const early = await start(preparer.agent, waiting.id);
      expect(early.status).toBe(409);
      expect(early.body.code).toBe('order_not_ready');
    });

    it('refuses a member without fulfillment.pick with 403 and a denial row', async () => {
      const clerk = await employeeOf(t, owner, ['orders.confirm']);
      const order = await readyOrder([{ variantId: await variant(), quantity: 1 }]);
      expect((await clerk.agent.get('/api/admin/fulfillment/ready')).status).toBe(403);
      expect((await start(clerk.agent, order.id)).status).toBe(403);
      expect(await denials(clerk.userId)).toBe(2);
    });
  });

  describe('picking (US2, US3)', () => {
    it('records a full pick, then a short pick that holds the line, with no stock change', async () => {
      const v = await variant(10);
      const order = await readyOrder([
        { variantId: v, quantity: 2 },
        { variantId: v, quantity: 3 },
      ]);
      await start(preparer.agent, order.id);
      const [full, short] = order.lineIds;

      const picked = await pick(preparer.agent, order.id, full, { pickedQuantity: 2 });
      expect(picked.status).toBe(200);
      const view = (picked.body as PreparationActionResult).preparation;
      expect(view.lines.find((line) => line.orderItemId === full)).toMatchObject({
        picked: true,
        latestPick: { status: 'Picked', pickedQuantity: 2, expectedQuantity: 2, by: { email: preparer.email } },
      });

      const noReason = await pick(preparer.agent, order.id, short, { pickedQuantity: 1 });
      expect(noReason.status).toBe(400);
      expect(noReason.body).toMatchObject({ code: 'invalid_input', fields: { reason: 'required' } });

      const held = await pick(preparer.agent, order.id, short, { pickedQuantity: 1, reason: 'قطعة واحدة على الرف' });
      expect(held.status).toBe(200);
      const after = held.body as PreparationActionResult;
      expect(after.outcome).toBe('held');
      expect(after.preparation.order.badge).toBe('on_hold');
      expect(after.preparation.order.orderStatus).toBe('InFulfillment');
      expect(after.preparation.lines.find((line) => line.orderItemId === short)).toMatchObject({
        picked: false,
        openDiscrepancy: { expectedQuantity: 3, actualQuantity: 1, reason: 'قطعة واحدة على الرف' },
      });
      expect(after.preparation.order.timeline.map((entry) => entry.event)).toEqual(
        expect.arrayContaining(['line_picked', 'line_short', 'line_held']),
      );

      const { rows } = await t.db.query<{ physical: number; reserved: number }>(
        'SELECT physical_quantity AS physical, reserved_quantity AS reserved FROM inventory WHERE variant_id = $1',
        [v],
      );
      expect(rows[0]).toEqual({ physical: 10, reserved: 5 });
    });

    it('answers the pick refusals', async () => {
      const v = await variant();
      const order = await readyOrder([{ variantId: v, quantity: 2 }]);
      const other = await readyOrder([{ variantId: v, quantity: 1 }]);
      const [line] = order.lineIds;

      expect((await pick(preparer.agent, order.id, line, { pickedQuantity: 2 })).body.code).toBe(
        'order_not_in_fulfillment',
      );
      await start(preparer.agent, order.id);
      expect((await pick(colleague.agent, order.id, line, { pickedQuantity: 2 })).body.code).toBe(
        'not_current_preparer',
      );
      const above = await pick(preparer.agent, order.id, line, { pickedQuantity: 3 });
      expect(above.status).toBe(400);
      expect(above.body.fields).toEqual({ pickedQuantity: 'above_quantity' });
      const shape = await pick(preparer.agent, order.id, line, { pickedQuantity: 1.5 });
      expect(shape.body.fields).toEqual({ pickedQuantity: 'invalid' });

      const wrongOrder = await pick(preparer.agent, order.id, other.lineIds[0], { pickedQuantity: 1 });
      expect(wrongOrder.status).toBe(404);
      expect(wrongOrder.body.code).toBe('line_not_found');

      await pick(preparer.agent, order.id, line, { pickedQuantity: 2 });
      const again = await pick(preparer.agent, order.id, line, { pickedQuantity: 2 });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('line_already_picked');
    });
  });

  describe('takeover (US4)', () => {
    it('moves the order to the colleague and keeps what was picked', async () => {
      const v = await variant();
      const order = await readyOrder([
        { variantId: v, quantity: 1 },
        { variantId: v, quantity: 1 },
      ]);
      await start(preparer.agent, order.id);
      await pick(preparer.agent, order.id, order.lineIds[0], { pickedQuantity: 1 });

      const own = await takeOver(preparer.agent, order.id);
      expect(own.status).toBe(409);
      expect(own.body.code).toBe('already_current_preparer');

      const taken = await takeOver(colleague.agent, order.id);
      expect(taken.status).toBe(200);
      const view = (taken.body as PreparationActionResult).preparation;
      expect(view.order.preparation?.by.email).toBe(colleague.email);
      expect(view.lines.find((line) => line.orderItemId === order.lineIds[0])?.latestPick?.by.email).toBe(
        preparer.email,
      );
      const event = view.order.timeline.find((entry) => entry.event === 'preparation_taken_over');
      expect(event).toMatchObject({ from: preparer.email, to: colleague.email });

      const read = await preparer.agent.get(`/api/admin/fulfillment/orders/${order.id}`);
      expect((read.body as PreparationView).order.preparation?.by.id).toBe(colleague.userId);
    });

    it('refuses a takeover of an order not being prepared', async () => {
      const order = await readyOrder([{ variantId: await variant(), quantity: 1 }]);
      const response = await takeOver(colleague.agent, order.id);
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('order_not_in_fulfillment');
    });
  });

  it('answers another store’s order and line, or a malformed id, as not found', async () => {
    const other = await ownerWithStore(t);
    const product = await createProduct(t.db, other.storeId, { variants: [{ physical: 2 }] });
    const foreign = await insertOrder(t.db, other.storeId, {
      lines: [{ variantId: product.variantIds[0], quantity: 1 }],
    });
    for (const response of [
      await preparer.agent.get(`/api/admin/fulfillment/orders/${foreign.id}`),
      await start(preparer.agent, foreign.id),
      await takeOver(preparer.agent, foreign.id),
      await start(preparer.agent, 'not-a-uuid'),
    ]) {
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('order_not_found');
    }
  });
});
