import type { InProgressOrderRow, Page, PreparationActionResult, PreparationView, ReadyOrderRow } from '@orderflow/shared';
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
        case: { status: 'Open', expectedQuantity: 3, actualQuantity: 1, reason: 'قطعة واحدة على الرف' },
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

  describe('resolving a held line (week 9 US1)', () => {
    let resolver: Employee;
    let narrow: Employee;

    beforeAll(async () => {
      resolver = await employeeOf(t, owner, [
        'inventory.resolve_discrepancy',
        'inventory.adjust',
        'orders.cancel',
      ]);
      narrow = await employeeOf(t, owner, ['inventory.resolve_discrepancy']);
    });

    /** A started order whose first line was short-picked, so it is Held with an Open case. */
    async function heldOrder(
      physical: number,
      lines: number[],
    ): Promise<{ id: string; lineIds: string[]; variantId: string }> {
      const variantId = await variant(physical);
      const order = await readyOrder(lines.map((quantity) => ({ variantId, quantity })));
      await start(preparer.agent, order.id);
      const held = await pick(preparer.agent, order.id, order.lineIds[0], {
        pickedQuantity: lines[0] - 1,
        reason: 'ناقص على الرف',
      });
      expect(held.body.outcome).toBe('held');
      return { ...order, variantId };
    }

    const resolve = (agent: TestAgent, id: string, lineId: string, action: string, body: Record<string, unknown> = {}) =>
      agent.post(`/api/admin/fulfillment/orders/${id}/lines/${lineId}/${action}`).send(body);

    async function deniedKeys(userId: string): Promise<string[]> {
      const { rows } = await t.db.query<{ key: string }>(
        'SELECT permission_key AS key FROM permission_denials WHERE user_id = $1 ORDER BY created_at',
        [userId],
      );
      return rows.map((row) => row.key);
    }

    async function stock(variantId: string): Promise<{ physical: number; reserved: number }> {
      const { rows } = await t.db.query<{ physical: number; reserved: number }>(
        'SELECT physical_quantity AS physical, reserved_quantity AS reserved FROM inventory WHERE variant_id = $1',
        [variantId],
      );
      return rows[0];
    }

    it('returns the line to Open with no stock change', async () => {
      const order = await heldOrder(10, [2]);
      const response = await resolve(narrow.agent, order.id, order.lineIds[0], 'return');
      expect(response.status).toBe(200);
      const result = response.body as PreparationActionResult;
      expect(result.outcome).toBe('returned');
      expect(result.preparation.order.badge).toBe('in_fulfillment');
      expect(result.preparation.order.lines[0].lineStatus).toBe('Open');
      expect(result.preparation.lines[0]).toMatchObject({
        case: { status: 'Resolved', resolution: 'ReturnedToOpen', resolvedBy: { email: narrow.email } },
      });
      expect(await stock(order.variantId)).toEqual({ physical: 10, reserved: 2 });

      const again = await resolve(narrow.agent, order.id, order.lineIds[0], 'return');
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('line_not_held');
    });

    it('adjusts stock and returns the line, and refuses an adjustment below reserved with the stock', async () => {
      const order = await heldOrder(10, [3]);
      const adjusted = await resolve(resolver.agent, order.id, order.lineIds[0], 'adjust', {
        quantity: -2,
        reason: 'جرد',
      });
      expect(adjusted.status).toBe(200);
      expect(adjusted.body.outcome).toBe('adjusted');
      expect(adjusted.body.preparation.order.lines[0].lineStatus).toBe('Open');
      expect(adjusted.body.preparation.lines[0]).toMatchObject({
        case: { status: 'Resolved', resolution: 'Adjusted' },
      });
      expect(await stock(order.variantId)).toEqual({ physical: 8, reserved: 3 });

      const tight = await heldOrder(3, [3]);
      const below = await resolve(resolver.agent, tight.id, tight.lineIds[0], 'adjust', { quantity: -1, reason: 'جرد' });
      expect(below.status).toBe(409);
      expect(below.body).toMatchObject({
        code: 'adjustment_below_reserved',
        stock: { physical: 3, reserved: 3 },
      });
      expect(await stock(tight.variantId)).toEqual({ physical: 3, reserved: 3 });

      const shape = await resolve(resolver.agent, tight.id, tight.lineIds[0], 'adjust', { quantity: 0 });
      expect(shape.status).toBe(400);
      expect(shape.body.fields).toMatchObject({ quantity: 'invalid', reason: 'required' });
    });

    it('records a partial shipment and keeps the line held and reserved', async () => {
      const order = await heldOrder(10, [2, 1]);
      const missing = await resolve(narrow.agent, order.id, order.lineIds[0], 'partial-shipment', {});
      expect(missing.status).toBe(400);
      expect(missing.body.fields).toMatchObject({ note: 'required' });

      const agreed = await resolve(narrow.agent, order.id, order.lineIds[0], 'partial-shipment', {
        note: 'العميل وافق',
      });
      expect(agreed.status).toBe(200);
      expect(agreed.body.outcome).toBe('partial_agreed');
      expect(agreed.body.preparation.order.lines[0].lineStatus).toBe('Held');
      expect(agreed.body.preparation.lines[0]).toMatchObject({
        case: { status: 'Resolved', resolution: 'PartialShipment', note: 'العميل وافق' },
      });
      expect(await stock(order.variantId)).toEqual({ physical: 10, reserved: 3 });

      const only = await heldOrder(10, [2]);
      const refused = await resolve(narrow.agent, only.id, only.lineIds[0], 'partial-shipment', { note: 'x' });
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('nothing_else_to_ship');
    });

    it('cancels one line and releases it, and the last line cancels the order', async () => {
      const order = await heldOrder(10, [2, 1]);
      const cancelled = await resolve(resolver.agent, order.id, order.lineIds[0], 'cancel', { reason: 'نفد' });
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.outcome).toBe('line_cancelled');
      expect(cancelled.body.preparation.order.lines[0].lineStatus).toBe('Cancelled');
      expect(cancelled.body.preparation.lines[0]).toMatchObject({
        case: { status: 'Resolved', resolution: 'LineCancelled' },
      });
      expect(await stock(order.variantId)).toEqual({ physical: 10, reserved: 1 });

      const last = await heldOrder(10, [2]);
      const whole = await resolve(resolver.agent, last.id, last.lineIds[0], 'cancel', { reason: 'نفد' });
      expect(whole.status).toBe(200);
      expect(whole.body.outcome).toBe('order_cancelled');
      expect(whole.body.preparation.order.orderStatus).toBe('Cancelled');
      expect(await stock(last.variantId)).toEqual({ physical: 10, reserved: 0 });

      const noReason = await resolve(resolver.agent, order.id, order.lineIds[0], 'cancel', {});
      expect(noReason.status).toBe(400);
      expect(noReason.body.fields).toMatchObject({ reason: 'required' });
    });

    it('refuses a missing second key with 403 and one denial row for that key', async () => {
      const order = await heldOrder(10, [2, 1]);
      const line = order.lineIds[0];
      expect((await resolve(narrow.agent, order.id, line, 'adjust', { quantity: 1, reason: 'x' })).status).toBe(403);
      expect((await resolve(narrow.agent, order.id, line, 'cancel', { reason: 'x' })).status).toBe(403);
      expect(await deniedKeys(narrow.userId)).toEqual(['inventory.adjust', 'orders.cancel']);

      const outsider = await employeeOf(t, owner, ['fulfillment.pick']);
      expect((await resolve(outsider.agent, order.id, line, 'return')).status).toBe(403);
      expect(await deniedKeys(outsider.userId)).toEqual(['inventory.resolve_discrepancy']);
    });

    it('refuses a deposit disposition without orders.deposit', async () => {
      const order = await heldOrder(10, [2]);
      const response = await resolve(resolver.agent, order.id, order.lineIds[0], 'cancel', {
        reason: 'نفد',
        disposition: 'Kept',
      });
      expect(response.status).toBe(403);
      expect(await deniedKeys(resolver.userId)).toContain('orders.deposit');
      expect(await stock(order.variantId)).toEqual({ physical: 10, reserved: 2 });
    });

    it('lists adjustment, resolution, review, packing, and cancellation on the order timeline (US5)', async () => {
      const order = await heldOrder(10, [3, 1]);
      const [first, second] = order.lineIds;
      await resolve(resolver.agent, order.id, first, 'adjust', { quantity: -1, reason: 'جرد' });
      await pick(preparer.agent, order.id, first, { pickedQuantity: 3 });
      await owner.agent.post(`/api/admin/fulfillment/orders/${order.id}/lines/${first}/review`).send({});
      await owner.agent.post(`/api/admin/fulfillment/orders/${order.id}/lines/${first}/pack`).send({});
      await pick(preparer.agent, order.id, second, { pickedQuantity: 0, reason: 'غير موجود' });
      await resolve(resolver.agent, order.id, second, 'cancel', { reason: 'نفد' });

      const detail = await detailOf(owner.agent, order.id);
      expect(detail.lines.find((line) => line.id === first)).toMatchObject({ reviewed: true, packed: true });
      expect(detail.lines.find((line) => line.id === second)).toMatchObject({
        lineStatus: 'Cancelled',
        reviewed: false,
        packed: false,
      });

      const ofLine = (lineId: string) =>
        detail.timeline
          .filter((entry) => entry.lineId === lineId && entry.event !== 'reserved')
          .map(({ event, from, to }) => ({ event, from, to }));
      expect(ofLine(first)).toEqual([
        { event: 'line_short', from: '3', to: 'Short' },
        { event: 'line_held', from: 'Open', to: 'Held' },
        { event: 'stock_adjusted', from: null, to: '-1' },
        { event: 'discrepancy_resolved', from: 'Open', to: 'Adjusted' },
        { event: 'status_changed', from: 'Held', to: 'Open' },
        { event: 'line_picked', from: '3', to: 'Picked' },
        { event: 'line_reviewed', from: null, to: 'Passed' },
        { event: 'line_packed', from: null, to: 'Packed' },
      ]);
      expect(ofLine(second).slice(-3)).toEqual([
        { event: 'released', from: 'Active', to: 'Released' },
        { event: 'discrepancy_resolved', from: 'Open', to: 'LineCancelled' },
        { event: 'status_changed', from: 'Held', to: 'Cancelled' },
      ]);
    });

    it('lists orders in preparation with their waiting steps, and cancelled ones with an open case (FR-032)', async () => {
      const reviewer = await employeeOf(t, owner, ['fulfillment.review']);
      const order = await heldOrder(10, [2, 1]);
      await pick(preparer.agent, order.id, order.lineIds[1], { pickedQuantity: 1 });
      const cancelled = await heldOrder(10, [2]);
      const { updatedAt } = await detailOf(owner.agent, cancelled.id);
      await owner.agent
        .post(`/api/admin/orders/${cancelled.id}/cancel`)
        .send({ expectedUpdatedAt: updatedAt, reason: 'العميل اعتذر' })
        .expect(200);
      const ready = await readyOrder([{ variantId: order.variantId, quantity: 1 }]);

      const all: InProgressOrderRow[] = [];
      for (let page = 1; ; page += 1) {
        const response = await reviewer.agent.get(`/api/admin/fulfillment/in-progress?page=${page}`).expect(200);
        expect(response.headers['cache-control']).toBe('no-store');
        const body = response.body as Page<InProgressOrderRow>;
        all.push(...body.items);
        if (page * body.pageSize >= body.total) break;
      }
      expect(all.find((row) => row.id === order.id)).toMatchObject({
        orderStatus: 'InFulfillment',
        badge: 'on_hold',
        preparer: { email: preparer.email },
        toPick: 0,
        toReview: 1,
        toPack: 0,
        openCases: 1,
      });
      expect(all.find((row) => row.id === cancelled.id)).toMatchObject({
        orderStatus: 'Cancelled',
        badge: 'cancelled',
        openCases: 1,
      });
      expect(all.map((row) => row.id)).not.toContain(ready.id);

      const clerk = await employeeOf(t, owner, ['orders.confirm']);
      await clerk.agent.get('/api/admin/fulfillment/in-progress').expect(403);
      expect(await deniedKeys(clerk.userId)).toEqual(['fulfillment.pick']);
    });

    it('answers a line of another order as line_not_found', async () => {
      const order = await heldOrder(10, [2]);
      const other = await heldOrder(10, [2]);
      const response = await resolve(narrow.agent, order.id, other.lineIds[0], 'return');
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('line_not_found');
    });
  });

  describe('Scenario 10: review', () => {
    const review = (agent: TestAgent, id: string, lineId: string) =>
      agent.post(`/api/admin/fulfillment/orders/${id}/lines/${lineId}/review`).send({});
    const pack = (agent: TestAgent, id: string, lineId: string) =>
      agent.post(`/api/admin/fulfillment/orders/${id}/lines/${lineId}/pack`).send({});

    async function deniedFor(userId: string, key: string): Promise<number> {
      const { rows } = await t.db.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM permission_denials WHERE user_id = $1 AND permission_key = $2',
        [userId, key],
      );
      return rows[0].n;
    }

    /** A started order with its single line picked in full. */
    async function pickedOrder(): Promise<{ id: string; line: string }> {
      const order = await readyOrder([{ variantId: await variant(), quantity: 2 }]);
      await start(preparer.agent, order.id);
      await pick(preparer.agent, order.id, order.lineIds[0], { pickedQuantity: 2 });
      return { id: order.id, line: order.lineIds[0] };
    }

    it('refuses review without fulfillment.review with 403 and a denial row', async () => {
      const order = await pickedOrder();
      const response = await review(preparer.agent, order.id, order.line);
      expect(response.status).toBe(403);
      expect(await deniedFor(preparer.userId, 'fulfillment.review')).toBe(1);
    });

    it('lets a member with only fulfillment.review open the view and review, then refuses a second review', async () => {
      const reviewer = await employeeOf(t, owner, ['fulfillment.review']);
      const order = await pickedOrder();
      expect((await reviewer.agent.get(`/api/admin/fulfillment/orders/${order.id}`)).status).toBe(200);

      const done = await review(reviewer.agent, order.id, order.line);
      expect(done.status).toBe(200);
      const result = done.body as PreparationActionResult;
      expect(result.outcome).toBe('reviewed');
      expect(result.preparation.lines[0].review).toMatchObject({ by: { email: reviewer.email } });
      expect(result.preparation.order.lines[0].reviewed).toBe(true);

      const again = await review(reviewer.agent, order.id, order.line);
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('line_already_reviewed');
    });

    it('refuses a review before the pick', async () => {
      const reviewer = await employeeOf(t, owner, ['fulfillment.review']);
      const order = await readyOrder([{ variantId: await variant(), quantity: 1 }]);
      await start(preparer.agent, order.id);
      const response = await review(reviewer.agent, order.id, order.lineIds[0]);
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('line_not_picked');
    });

    it('packs a reviewed line, and refuses packing before review or without fulfillment.pack', async () => {
      const reviewer = await employeeOf(t, owner, ['fulfillment.review']);
      const packer = await employeeOf(t, owner, ['fulfillment.pack']);
      const order = await pickedOrder();

      const early = await pack(packer.agent, order.id, order.line);
      expect(early.status).toBe(409);
      expect(early.body.code).toBe('line_not_reviewed');

      await review(reviewer.agent, order.id, order.line);
      expect((await pack(reviewer.agent, order.id, order.line)).status).toBe(403);
      expect(await deniedFor(reviewer.userId, 'fulfillment.pack')).toBe(1);

      const packed = await pack(packer.agent, order.id, order.line);
      expect(packed.status).toBe(200);
      expect(packed.body.outcome).toBe('packed');
      expect(packed.body.preparation.lines[0].packing).toMatchObject({ by: { email: packer.email } });
      expect(packed.body.preparation.order.lines[0].packed).toBe(true);

      const again = await pack(packer.agent, order.id, order.line);
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('line_already_packed');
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
