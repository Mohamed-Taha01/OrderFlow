import type { PoolClient } from 'pg';
import { asApp, attempt, closePool, committed, expectPgError, getPool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
  type TestOrder,
  type TestStore,
  type TestVariant,
} from './support/factories';
import {
  cancelOrder,
  confirmOrder,
  markDepositReceived,
  packLine,
  recordPick,
  resolveHeldLine,
  reviewLine,
  startPreparation,
  takeOverPreparation,
} from './support/operations';
import { lineStatus, orderRow, reservationsOf } from './support/reads';

/**
 * specs/009-fulfillment-close contracts/database.md and data-model.md
 * § Migrations: every resolution of research.md R3, review and packing (R5),
 * each refusal, the CHECKs and write-once triggers, straight against the
 * database as the application role (constitution V).
 */

interface World {
  store: TestStore;
  owner: string;
  preparer: string;
  colleague: string;
  variant: TestVariant;
  order: TestOrder;
}

/** An order in fulfillment with `quantities` lines of one variant, as the app role. */
async function world(client: PoolClient, quantities: number[] = [3, 1], physical = 10): Promise<World> {
  // Set-up writes as the owner role; a previous world may have switched to the app role.
  await client.query('RESET ROLE');
  const store = await createStore(client);
  const owner = await createUser(client);
  const preparer = await createUser(client);
  const colleague = await createUser(client);
  const variant = await createVariantWithStock(client, store, { physical });
  const order = await createOrder(client, store, {
    lines: quantities.map((quantity) => ({ variantId: variant.variantId, quantity })),
  });
  await confirmOrder(client, owner, order.orderId);
  await asApp(client, store.id);
  await startPreparation(client, preparer, order.orderId);
  return { store, owner, preparer, colleague, variant, order };
}

/** The first line picked short at 1, so it is Held with an open case. */
async function held(client: PoolClient, quantities?: number[], physical?: number): Promise<World & { line: string }> {
  const w = await world(client, quantities, physical);
  await recordPick(client, w.preparer, w.order.itemIds[0], 1, 'one on the shelf');
  return { ...w, line: w.order.itemIds[0] };
}

async function caseOf(client: PoolClient, orderItemId: string) {
  const { rows } = await client.query<{
    id: string;
    status: string;
    resolution: string | null;
    resolved_by: string | null;
    resolved_at: Date | null;
    resolution_note: string | null;
  }>(
    `SELECT id, status, resolution, resolved_by, resolved_at, resolution_note
       FROM stock_discrepancies WHERE order_item_id = $1 ORDER BY reported_at DESC, id DESC LIMIT 1`,
    [orderItemId],
  );
  return rows[0];
}

async function lineHistory(client: PoolClient, orderItemId: string) {
  const { rows } = await client.query<{
    field: string;
    old_status: string | null;
    new_status: string;
    changed_by: string;
  }>(
    `SELECT field, old_status, new_status, changed_by FROM order_status_history
      WHERE subject = 'Line' AND subject_id = $1 ORDER BY created_at, id`,
    [orderItemId],
  );
  return rows;
}

async function movementCount(client: PoolClient, variantId: string): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM stock_movements WHERE variant_id = $1',
    [variantId],
  );
  return rows[0].n;
}

async function progress(client: PoolClient, orderItemId: string) {
  const { rows } = await client.query<{
    review_result: string | null;
    reviewed_by: string | null;
    reviewed_at: Date | null;
    packed_by: string | null;
    packed_at: Date | null;
  }>('SELECT review_result, reviewed_by, reviewed_at, packed_by, packed_at FROM order_items WHERE id = $1', [
    orderItemId,
  ]);
  return rows[0];
}

const refused = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ constraint: code });

describe('Week 9 fulfillment close: database rules', () => {
  afterAll(closePool);

  describe('resolving a held line (US1, research.md R3)', () => {
    it('returns the line to work: case ReturnedToOpen, line Open, stock and reservation unchanged', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        const before = await balance(client, w.variant.inventoryId);
        await resolveHeldLine(client, w.owner, w.line, { kind: 'return' });

        expect(await caseOf(client, w.line)).toMatchObject({
          status: 'Resolved',
          resolution: 'ReturnedToOpen',
          resolved_by: w.owner,
          resolution_note: null,
        });
        expect(await lineStatus(client, w.line)).toBe('Open');
        // One transaction writes both rows with the same time, so their order is not asserted.
        expect(await lineHistory(client, w.line)).toEqual(
          expect.arrayContaining([
            { field: 'discrepancy', old_status: 'Open', new_status: 'ReturnedToOpen', changed_by: w.owner },
            { field: 'status', old_status: 'Held', new_status: 'Open', changed_by: w.owner },
          ]),
        );
        expect(await reservationsOf(client, w.line)).toEqual([expect.objectContaining({ status: 'Active' })]);
        expect(await balance(client, w.variant.inventoryId)).toEqual(before);
        expect(await movementCount(client, w.variant.variantId)).toBe(0);

        // A second return finds nothing held.
        await refused(resolveHeldLine(client, w.owner, w.line, { kind: 'return' }), 'line_not_held');
      });
    });

    it('records the adjustment, resolves Adjusted, and returns the line to work', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        await resolveHeldLine(client, w.owner, w.line, { kind: 'adjust', quantity: -2, reason: 'two damaged' });
        expect(await caseOf(client, w.line)).toMatchObject({ status: 'Resolved', resolution: 'Adjusted' });
        expect(await lineStatus(client, w.line)).toBe('Open');
        expect(await balance(client, w.variant.inventoryId)).toEqual({ physical: 8, reserved: 4, available: 4 });
        expect((await lineHistory(client, w.line)).map((row) => [row.field, row.new_status])).toEqual(
          expect.arrayContaining([
            ['stock_adjustment', '-2'],
            ['discrepancy', 'Adjusted'],
            ['status', 'Open'],
          ]),
        );
      });
    });

    it('refuses an adjustment below reserved and writes nothing', async () => {
      await inTransaction(async (client) => {
        const w = await held(client, [3, 1], 4);
        await refused(
          resolveHeldLine(client, w.owner, w.line, { kind: 'adjust', quantity: -1, reason: 'count' }),
          'adjustment_below_reserved',
        );
        expect(await balance(client, w.variant.inventoryId)).toEqual({ physical: 4, reserved: 4, available: 0 });
        expect(await movementCount(client, w.variant.variantId)).toBe(0);
        expect(await caseOf(client, w.line)).toMatchObject({ status: 'Open' });
        expect(await lineStatus(client, w.line)).toBe('Held');
      });
    });

    it('keeps the line Held and reserved after a partial shipment, then returns it', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        await resolveHeldLine(client, w.owner, w.line, { kind: 'partial', note: 'customer agreed by phone' });
        const resolved = await caseOf(client, w.line);
        expect(resolved).toMatchObject({
          status: 'Resolved',
          resolution: 'PartialShipment',
          resolution_note: 'customer agreed by phone',
        });
        expect(await lineStatus(client, w.line)).toBe('Held');
        expect(await reservationsOf(client, w.line)).toEqual([expect.objectContaining({ status: 'Active' })]);

        // A second partial shipment finds no open case.
        await refused(resolveHeldLine(client, w.owner, w.line, { kind: 'partial', note: 'again' }), 'case_not_open');

        await resolveHeldLine(client, w.owner, w.line, { kind: 'return' });
        expect(await lineStatus(client, w.line)).toBe('Open');
        expect(await caseOf(client, w.line)).toEqual(resolved);
      });
    });

    it('cancels a line held after a partial shipment, releasing its reservation once', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        await resolveHeldLine(client, w.owner, w.line, { kind: 'partial', note: 'agreed' });
        await resolveHeldLine(client, w.owner, w.line, { kind: 'cancel', reason: 'no restock' });
        expect(await lineStatus(client, w.line)).toBe('Cancelled');
        expect(await reservationsOf(client, w.line)).toEqual([expect.objectContaining({ status: 'Released' })]);
        expect(await caseOf(client, w.line)).toMatchObject({ resolution: 'PartialShipment' });
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('InFulfillment');
      });
    });

    it('refuses a partial shipment when nothing else would leave', async () => {
      await inTransaction(async (client) => {
        const w = await held(client, [3]);
        await refused(
          resolveHeldLine(client, w.owner, w.line, { kind: 'partial', note: 'agreed' }),
          'nothing_else_to_ship',
        );
      });
    });

    it('cancels one held line: reservation released once with history, case LineCancelled, order goes on', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        await refused(
          resolveHeldLine(client, w.owner, w.line, { kind: 'cancel', reason: 'x', disposition: 'Kept' }),
          'disposition_not_allowed',
        );
        await resolveHeldLine(client, w.owner, w.line, { kind: 'cancel', reason: 'model sold out' });
        expect(await lineStatus(client, w.line)).toBe('Cancelled');
        expect(await caseOf(client, w.line)).toMatchObject({ resolution: 'LineCancelled' });
        expect(await reservationsOf(client, w.line)).toEqual([expect.objectContaining({ status: 'Released' })]);
        expect(await balance(client, w.variant.inventoryId)).toEqual({ physical: 10, reserved: 1, available: 9 });
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('InFulfillment');
        const { rows } = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM order_status_history
            WHERE subject = 'Reservation' AND new_status = 'Released' AND order_id = $1`,
          [w.order.orderId],
        );
        expect(rows[0].n).toBe(1);
        await refused(resolveHeldLine(client, w.owner, w.line, { kind: 'cancel', reason: 'again' }), 'line_not_held');
      });
    });

    it('cancels the order with its last line, and asks for the disposition of a received deposit', async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const owner = await createUser(client);
        const variant = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, { lines: [{ variantId: variant.variantId, quantity: 2 }] });
        await confirmOrder(client, owner, order.orderId, { amount: '50.00', channel: 'InstaPay' });
        await markDepositReceived(client, owner, order.orderId);
        await asApp(client, store.id);
        await startPreparation(client, owner, order.orderId);
        const line = order.itemIds[0];
        await recordPick(client, owner, line, 0, 'none on the shelf');

        await refused(resolveHeldLine(client, owner, line, { kind: 'cancel', reason: 'gone' }), 'disposition_required');
        await resolveHeldLine(client, owner, line, { kind: 'cancel', reason: 'gone', disposition: 'Kept' });
        expect((await orderRow(client, order.orderId)).order_status).toBe('Cancelled');
        expect(await lineStatus(client, line)).toBe('Cancelled');
        expect(await caseOf(client, line)).toMatchObject({ resolution: 'LineCancelled' });
        expect(await balance(client, variant.inventoryId)).toEqual({ physical: 5, reserved: 0, available: 5 });
      });
    });

    it('closes a case left open by the order cancellation only by adjust or cancel', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        await cancelOrder(client, w.owner, w.order.orderId);
        expect(await caseOf(client, w.line)).toMatchObject({ status: 'Open' });

        await refused(resolveHeldLine(client, w.owner, w.line, { kind: 'return' }), 'resolution_not_allowed');
        await refused(resolveHeldLine(client, w.owner, w.line, { kind: 'partial', note: 'x' }), 'resolution_not_allowed');

        await resolveHeldLine(client, w.owner, w.line, { kind: 'adjust', quantity: -2, reason: 'shelf count' });
        expect(await caseOf(client, w.line)).toMatchObject({ resolution: 'Adjusted' });
        expect(await lineStatus(client, w.line)).toBe('Cancelled');
        expect(await balance(client, w.variant.inventoryId)).toEqual({ physical: 8, reserved: 0, available: 8 });

        const v = await held(client);
        await cancelOrder(client, v.owner, v.order.orderId);
        await resolveHeldLine(client, v.owner, v.line, { kind: 'cancel', reason: 'closed' });
        expect(await caseOf(client, v.line)).toMatchObject({ resolution: 'LineCancelled' });
        expect(await balance(client, v.variant.inventoryId)).toEqual({ physical: 10, reserved: 0, available: 10 });
        await refused(resolveHeldLine(client, v.owner, v.line, { kind: 'cancel', reason: 'again' }), 'case_not_open');
      });
    });

    it("cannot see another store's line", async () => {
      await inTransaction(async (client) => {
        const other = await createStore(client);
        const w = await held(client);
        await client.query(`SELECT set_config('app.store_id', $1, true)`, [other.id]);
        for (const kind of ['return', 'partial'] as const) {
          await refused(
            resolveHeldLine(client, w.owner, w.line, kind === 'return' ? { kind } : { kind, note: 'x' }),
            'line_not_found',
          );
        }
      });
    });

    it('guards the case: a note only with a partial shipment, and a resolved case never changes', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        const open = await caseOf(client, w.line);
        await expectPgError(
          attempt(client, `UPDATE stock_discrepancies SET resolution_note = 'x' WHERE id = $1`, [open.id]),
          '23514',
          'stock_discrepancies_resolution_note_check',
        );
        await resolveHeldLine(client, w.owner, w.line, { kind: 'return' });
        await expectPgError(
          attempt(client, `UPDATE stock_discrepancies SET resolution = 'Adjusted' WHERE id = $1`, [open.id]),
          '23514',
          'case_not_open',
        );
      });
    });

    it('lets exactly one of two concurrent resolutions win', async () => {
      const setup = await committed(async (client) => {
        const w = await held(client);
        return { owner: w.owner, colleague: w.colleague, line: w.line, storeId: w.store.id };
      });

      const results = await Promise.allSettled(
        [
          { kind: 'partial', note: 'agreed' } as const,
          { kind: 'cancel', reason: 'gone' } as const,
        ].map((resolution) =>
          committed(async (client) => {
            await asApp(client, setup.storeId);
            await resolveHeldLine(client, setup.owner, setup.line, resolution);
          }),
        ),
      );

      // Partial then cancel is allowed (R3); cancel then partial is refused. Either way the case resolves once.
      expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(1);
      const client = await getPool().connect();
      try {
        const { rows } = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM order_status_history
            WHERE subject = 'Line' AND subject_id = $1 AND field = 'discrepancy'`,
          [setup.line],
        );
        expect(rows[0].n).toBe(1);
      } finally {
        client.release();
      }
    });

    it('lets exactly one of two concurrent returns win', async () => {
      const setup = await committed(async (client) => {
        const w = await held(client);
        return { owner: w.owner, colleague: w.colleague, line: w.line, storeId: w.store.id };
      });
      const results = await Promise.allSettled(
        [setup.owner, setup.colleague].map((actor) =>
          committed(async (client) => {
            await asApp(client, setup.storeId);
            await resolveHeldLine(client, actor, setup.line, { kind: 'return' });
          }),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
  });

  describe('review (US2, research.md R5)', () => {
    it('records "passed" with the member and time, and writes nothing to stock', async () => {
      await inTransaction(async (client) => {
        const w = await world(client);
        const line = w.order.itemIds[0];
        await recordPick(client, w.preparer, line, 3);
        const before = await balance(client, w.variant.inventoryId);
        await reviewLine(client, w.colleague, line);
        expect(await progress(client, line)).toMatchObject({ review_result: 'Passed', reviewed_by: w.colleague });
        expect(await lineHistory(client, line)).toContainEqual({
          field: 'review',
          old_status: null,
          new_status: 'Passed',
          changed_by: w.colleague,
        });
        expect(await balance(client, w.variant.inventoryId)).toEqual(before);
        expect(await lineStatus(client, line)).toBe('Open');
        await refused(reviewLine(client, w.colleague, line), 'line_already_reviewed');
      });
    });

    it('refuses a line without a complete pick, including one returned to work', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        await refused(reviewLine(client, w.owner, w.order.itemIds[1]), 'line_not_picked');
        await refused(reviewLine(client, w.owner, w.line), 'line_not_open');
        await resolveHeldLine(client, w.owner, w.line, { kind: 'return' });
        await refused(reviewLine(client, w.owner, w.line), 'line_not_picked');
      });
    });

    it('refuses a cancelled line and an order that is not in fulfillment', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        await resolveHeldLine(client, w.owner, w.line, { kind: 'cancel', reason: 'gone' });
        await refused(reviewLine(client, w.owner, w.line), 'line_not_open');
        await recordPick(client, w.preparer, w.order.itemIds[1], 1);
        await cancelOrder(client, w.owner, w.order.orderId);
        await refused(reviewLine(client, w.owner, w.order.itemIds[1]), 'order_not_in_fulfillment');

        await client.query('RESET ROLE');
        const store = await createStore(client);
        const variant = await createVariantWithStock(client, store, { physical: 3 });
        const ready = await createOrder(client, store, { lines: [{ variantId: variant.variantId, quantity: 1 }] });
        await confirmOrder(client, w.owner, ready.orderId);
        await asApp(client, store.id);
        await refused(reviewLine(client, w.owner, ready.itemIds[0]), 'order_not_in_fulfillment');
      });
    });

    it('keeps the review after a takeover', async () => {
      await inTransaction(async (client) => {
        const w = await world(client);
        const line = w.order.itemIds[0];
        await recordPick(client, w.preparer, line, 3);
        await reviewLine(client, w.colleague, line);
        const reviewed = await progress(client, line);
        await takeOverPreparation(client, w.colleague, w.order.orderId);
        expect(await progress(client, line)).toEqual(reviewed);
      });
    });

    it('guards the columns: one result, and a review never changes', async () => {
      await inTransaction(async (client) => {
        const w = await world(client);
        const line = w.order.itemIds[0];
        await expectPgError(
          attempt(
            client,
            `UPDATE order_items SET review_result = 'ok', reviewed_by = $2, reviewed_at = now() WHERE id = $1`,
            [line, w.owner],
          ),
          '23514',
          'order_items_review_fields_check',
        );
        await recordPick(client, w.preparer, line, 3);
        await reviewLine(client, w.colleague, line);
        await expectPgError(
          attempt(client, `UPDATE order_items SET reviewed_by = $2 WHERE id = $1`, [line, w.owner]),
          '23514',
          'order_items_progress_once',
        );
      });
    });
  });

  describe('packing (US3, research.md R5)', () => {
    it('packs a reviewed line with the member and time, and nothing else moves', async () => {
      await inTransaction(async (client) => {
        const w = await world(client);
        const line = w.order.itemIds[0];
        await recordPick(client, w.preparer, line, 3);
        await refused(packLine(client, w.colleague, line), 'line_not_reviewed');
        await reviewLine(client, w.preparer, line);
        const before = await balance(client, w.variant.inventoryId);
        await packLine(client, w.colleague, line);
        expect(await progress(client, line)).toMatchObject({ packed_by: w.colleague });
        expect(await lineHistory(client, line)).toContainEqual({
          field: 'packing',
          old_status: null,
          new_status: 'Packed',
          changed_by: w.colleague,
        });
        expect(await lineStatus(client, line)).toBe('Open');
        expect(await balance(client, w.variant.inventoryId)).toEqual(before);
        expect(await reservationsOf(client, line)).toEqual([expect.objectContaining({ status: 'Active' })]);
        await refused(packLine(client, w.colleague, line), 'line_already_packed');
      });
    });

    it('refuses held and cancelled lines and an order not in fulfillment', async () => {
      await inTransaction(async (client) => {
        const w = await held(client);
        await refused(packLine(client, w.owner, w.line), 'line_not_open');
        await resolveHeldLine(client, w.owner, w.line, { kind: 'cancel', reason: 'gone' });
        await refused(packLine(client, w.owner, w.line), 'line_not_open');
        const other = w.order.itemIds[1];
        await recordPick(client, w.preparer, other, 1);
        await reviewLine(client, w.preparer, other);
        await cancelOrder(client, w.owner, w.order.orderId);
        await refused(packLine(client, w.owner, other), 'order_not_in_fulfillment');
      });
    });

    it('guards the columns: packing pairs its fields, needs a review, and never changes', async () => {
      await inTransaction(async (client) => {
        const w = await world(client);
        const line = w.order.itemIds[0];
        await expectPgError(
          attempt(client, `UPDATE order_items SET packed_by = $2 WHERE id = $1`, [line, w.owner]),
          '23514',
          'order_items_packing_fields_check',
        );
        await expectPgError(
          attempt(client, `UPDATE order_items SET packed_by = $2, packed_at = now() WHERE id = $1`, [line, w.owner]),
          '23514',
          'order_items_packed_after_review_check',
        );
        await recordPick(client, w.preparer, line, 3);
        await reviewLine(client, w.preparer, line);
        await packLine(client, w.preparer, line);
        await expectPgError(
          attempt(client, `UPDATE order_items SET packed_at = now() - interval '1 day' WHERE id = $1`, [line]),
          '23514',
          'order_items_progress_once',
        );
      });
    });
  });
});
