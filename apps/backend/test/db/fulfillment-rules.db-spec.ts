import type { PoolClient } from 'pg';
import { asApp, attempt, closePool, committed, expectPgError, getPool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
  type TestStore,
  type TestVariant,
} from './support/factories';
import { cancelOrder, confirmOrder } from './support/operations';
import { lineStatus, lineStatuses, orderRow, reservationsOf } from './support/reads';

/**
 * specs/008-ready-list-picking contracts/database.md and data-model.md
 * § Migration: each function's refusals, the two indexes, the CHECK, and the
 * grants, straight against the database (constitution V).
 */

async function run(client: PoolClient, sql: string, params: unknown[]): Promise<{ outcome: string }> {
  await client.query('SAVEPOINT fn');
  try {
    const { rows } = await client.query<{ result: { outcome: string } }>(`SELECT ${sql} AS result`, params);
    await client.query('RELEASE SAVEPOINT fn');
    return rows[0].result;
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT fn');
    throw error;
  }
}

const start = (client: PoolClient, orderId: string, actor: string) =>
  run(client, 'start_preparation($1, $2)', [orderId, actor]);
const takeOver = (client: PoolClient, orderId: string, actor: string) =>
  run(client, 'take_over_preparation($1, $2)', [orderId, actor]);
const pick = (client: PoolClient, itemId: string, actor: string, quantity: number, reason: string | null = null) =>
  run(client, 'record_pick($1, $2, $3, $4)', [itemId, actor, quantity, reason]);

async function history(client: PoolClient, orderId: string) {
  const { rows } = await client.query<{
    subject: string;
    subject_id: string;
    field: string;
    old_status: string | null;
    new_status: string;
    changed_by: string | null;
    reason: string | null;
  }>(
    `SELECT subject, subject_id, field, old_status, new_status, changed_by, reason
       FROM order_status_history WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  );
  return rows;
}

async function picks(client: PoolClient, itemId: string) {
  const { rows } = await client.query<{
    expected_quantity: number;
    picked_quantity: number;
    status: string;
    picked_by: string;
  }>(
    `SELECT expected_quantity, picked_quantity, status, picked_by FROM picking_records
      WHERE order_item_id = $1 ORDER BY created_at, id`,
    [itemId],
  );
  return rows;
}

async function cases(client: PoolClient, itemId: string) {
  const { rows } = await client.query<{
    id: string;
    variant_id: string;
    expected_quantity: number;
    actual_quantity: number;
    reason: string;
    status: string;
    reported_by: string;
    reported_at: Date;
  }>('SELECT * FROM stock_discrepancies WHERE order_item_id = $1', [itemId]);
  return rows;
}

/** What stock looks like for a variant: inventory, reservations, and movements. */
async function stockOf(client: PoolClient, variant: TestVariant) {
  const { rows } = await client.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM stock_movements WHERE variant_id = $1',
    [variant.variantId],
  );
  const reservations = await client.query<{ status: string; quantity: number }>(
    'SELECT status, quantity FROM inventory_reservations WHERE variant_id = $1 ORDER BY id',
    [variant.variantId],
  );
  return {
    balance: await balance(client, variant.inventoryId),
    movements: rows[0].n,
    reservations: reservations.rows,
  };
}

/** A Ready order through the real week-7 confirmation, so its lines are reserved. */
async function readyOrder(
  client: PoolClient,
  store: TestStore,
  actor: string,
  lines: { variant: TestVariant; quantity: number }[],
) {
  const order = await createOrder(client, store, {
    lines: lines.map(({ variant, quantity }) => ({ variantId: variant.variantId, quantity })),
  });
  await confirmOrder(client, actor, order.orderId);
  return order;
}

async function world(client: PoolClient) {
  const store = await createStore(client);
  const preparer = await createUser(client);
  const colleague = await createUser(client);
  const variant = await createVariantWithStock(client, store, { physical: 20 });
  const order = await readyOrder(client, store, preparer, [
    { variant, quantity: 2 },
    { variant, quantity: 3 },
  ]);
  return { store, preparer, colleague, variant, order };
}

describe('preparation rules (week 8)', () => {
  afterAll(closePool);

  describe('start (US1)', () => {
    it('moves a Ready order to InFulfillment with the preparer, the time, and a history row', async () => {
      await inTransaction(async (client) => {
        const { preparer, variant, order } = await world(client);
        const before = await stockOf(client, variant);

        expect(await start(client, order.orderId, preparer)).toEqual({ outcome: 'started' });

        const { rows } = await client.query<{
          order_status: string;
          preparation_started_by: string;
          preparation_started_at: Date | null;
        }>('SELECT order_status, preparation_started_by, preparation_started_at FROM orders WHERE id = $1', [
          order.orderId,
        ]);
        expect(rows[0]).toMatchObject({ order_status: 'InFulfillment', preparation_started_by: preparer });
        expect(rows[0].preparation_started_at).toBeInstanceOf(Date);
        expect(await history(client, order.orderId)).toContainEqual(
          expect.objectContaining({
            subject: 'Order',
            field: 'status',
            old_status: 'Ready',
            new_status: 'InFulfillment',
            changed_by: preparer,
          }),
        );
        expect(await stockOf(client, variant)).toEqual(before);
      });
    });

    it('refuses a second start by anyone and writes nothing', async () => {
      await inTransaction(async (client) => {
        const { preparer, colleague, order } = await world(client);
        await start(client, order.orderId, preparer);
        const rows = (await history(client, order.orderId)).length;

        await expectPgError(start(client, order.orderId, preparer), '23514', 'preparation_already_started');
        await expectPgError(start(client, order.orderId, colleague), '23514', 'preparation_already_started');
        expect(await history(client, order.orderId)).toHaveLength(rows);
      });
    });

    it.each(['Draft', 'AwaitingConfirmation', 'Cancelled'])('refuses to start a %s order', async (status) => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const actor = await createUser(client);
        const variant = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, {
          lines: [{ variantId: variant.variantId, quantity: 1 }],
          status,
        });
        await expectPgError(start(client, order.orderId, actor), '23514', 'order_not_ready');
      });
    });

    it('lets exactly one of two concurrent starts win', async () => {
      const setup = await committed(async (client) => {
        const store = await createStore(client);
        const a = await createUser(client);
        const b = await createUser(client);
        const variant = await createVariantWithStock(client, store, { physical: 5 });
        const order = await readyOrder(client, store, a, [{ variant, quantity: 1 }]);
        return { a, b, order };
      });

      const results = await Promise.allSettled(
        [setup.a, setup.b].map((actor) => committed((client) => start(client, setup.order.orderId, actor))),
      );

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const client = await getPool().connect();
      try {
        const starts = (await history(client, setup.order.orderId)).filter(
          (row) => row.new_status === 'InFulfillment',
        );
        expect(starts).toHaveLength(1);
      } finally {
        client.release();
      }
    });

    it("cannot see another store's order", async () => {
      await inTransaction(async (client) => {
        const { preparer, order } = await world(client);
        const other = await createStore(client);
        await asApp(client, other.id);
        await expectPgError(start(client, order.orderId, preparer), '23514', 'order_not_found');
      });
    });

    it('keeps customer, address, and lines frozen while in fulfillment (FR-022)', async () => {
      await inTransaction(async (client) => {
        const { store, preparer, order } = await world(client);
        await start(client, order.orderId, preparer);
        await asApp(client, store.id);
        await expectPgError(
          attempt(client, `UPDATE orders SET street = 'elsewhere' WHERE id = $1`, [order.orderId]),
          '23514',
          'order_locked',
        );
        await expectPgError(
          attempt(client, 'UPDATE order_items SET quantity = 9 WHERE id = $1', [order.itemIds[0]]),
          '23514',
          'order_locked',
        );
      });
    });
  });

  describe('pick in full (US2)', () => {
    it('records a final picked record and leaves stock and reservations alone', async () => {
      await inTransaction(async (client) => {
        const { preparer, variant, order } = await world(client);
        await start(client, order.orderId, preparer);
        const before = await stockOf(client, variant);

        expect(await pick(client, order.itemIds[0], preparer, 2)).toEqual({ outcome: 'picked' });

        expect(await picks(client, order.itemIds[0])).toEqual([
          { expected_quantity: 2, picked_quantity: 2, status: 'Picked', picked_by: preparer },
        ]);
        expect(await lineStatuses(client, order.orderId)).toEqual(['Open', 'Open']);
        expect(await history(client, order.orderId)).toContainEqual(
          expect.objectContaining({ subject: 'Line', field: 'picking', old_status: '2', new_status: 'Picked', reason: '2' }),
        );
        expect(await stockOf(client, variant)).toEqual(before);

        await expectPgError(pick(client, order.itemIds[0], preparer, 2), '23514', 'line_already_picked');
      });
    });

    it('refuses a quantity above the line or below zero', async () => {
      await inTransaction(async (client) => {
        const { preparer, order } = await world(client);
        await start(client, order.orderId, preparer);
        await expectPgError(pick(client, order.itemIds[0], preparer, 3), '23514', 'picked_above_quantity');
        await expectPgError(pick(client, order.itemIds[0], preparer, -1), '23514', 'picked_above_quantity');
        expect(await picks(client, order.itemIds[0])).toEqual([]);
      });
    });

    it('refuses anyone but the current preparer', async () => {
      await inTransaction(async (client) => {
        const { preparer, colleague, order } = await world(client);
        await start(client, order.orderId, preparer);
        await expectPgError(pick(client, order.itemIds[0], colleague, 2), '23514', 'not_current_preparer');
      });
    });

    it('refuses picking on an order not yet started or cancelled', async () => {
      await inTransaction(async (client) => {
        const { preparer, order } = await world(client);
        await expectPgError(pick(client, order.itemIds[0], preparer, 2), '23514', 'order_not_in_fulfillment');
        await start(client, order.orderId, preparer);
        await cancelOrder(client, preparer, order.orderId);
        await expectPgError(pick(client, order.itemIds[0], preparer, 2), '23514', 'order_not_in_fulfillment');
      });
    });

    it('refuses a cancelled line', async () => {
      await inTransaction(async (client) => {
        const { preparer, order } = await world(client);
        await start(client, order.orderId, preparer);
        // Set up as the owner: a line closed without leaving (week 9 brings the operation).
        await client.query(`UPDATE order_items SET line_status = 'Cancelled' WHERE id = $1`, [order.itemIds[1]]);
        await expectPgError(pick(client, order.itemIds[1], preparer, 3), '23514', 'line_not_open');
      });
    });

    it("cannot see another store's line", async () => {
      await inTransaction(async (client) => {
        const { preparer, order } = await world(client);
        const other = await createStore(client);
        await asApp(client, other.id);
        await expectPgError(pick(client, order.itemIds[0], preparer, 2), '23514', 'line_not_found');
      });
    });

    it('keeps two orders on one variant apart', async () => {
      await inTransaction(async (client) => {
        const { store, preparer, variant, order } = await world(client);
        const second = await readyOrder(client, store, preparer, [{ variant, quantity: 1 }]);
        await start(client, order.orderId, preparer);
        await start(client, second.orderId, preparer);

        await pick(client, order.itemIds[0], preparer, 0, 'empty shelf');
        await pick(client, second.itemIds[0], preparer, 1);

        expect(await picks(client, order.itemIds[0])).toEqual([expect.objectContaining({ status: 'Short' })]);
        expect(await picks(client, second.itemIds[0])).toEqual([expect.objectContaining({ status: 'Picked' })]);
        expect(await lineStatuses(client, second.orderId)).toEqual(['Open']);
      });
    });

    it('enforces one picked record per line in the database', async () => {
      await inTransaction(async (client) => {
        const { store, preparer, order } = await world(client);
        await start(client, order.orderId, preparer);
        await pick(client, order.itemIds[0], preparer, 2);
        await asApp(client, store.id);
        await expectPgError(
          attempt(
            client,
            `INSERT INTO picking_records (store_id, order_item_id, expected_quantity, picked_quantity, status, picked_by)
             VALUES ($1, $2, 2, 2, 'Picked', $3)`,
            [store.id, order.itemIds[0], preparer],
          ),
          '23505',
          'picking_records_one_picked',
        );
      });
    });
  });

  describe('short pick (US3)', () => {
    it('holds the line, opens a case, keeps the reservation, and moves no stock', async () => {
      await inTransaction(async (client) => {
        const { preparer, variant, order } = await world(client);
        await start(client, order.orderId, preparer);
        const before = await stockOf(client, variant);

        expect(await pick(client, order.itemIds[1], preparer, 1, '  only one on the shelf ')).toEqual({
          outcome: 'held',
        });

        expect(await picks(client, order.itemIds[1])).toEqual([
          { expected_quantity: 3, picked_quantity: 1, status: 'Short', picked_by: preparer },
        ]);
        expect(await cases(client, order.itemIds[1])).toEqual([
          expect.objectContaining({
            variant_id: variant.variantId,
            expected_quantity: 3,
            actual_quantity: 1,
            reason: 'only one on the shelf',
            status: 'Open',
            reported_by: preparer,
          }),
        ]);
        expect(await lineStatus(client, order.itemIds[0])).toBe('Open');
        expect(await lineStatus(client, order.itemIds[1])).toBe('Held');
        expect((await orderRow(client, order.orderId)).order_status).toBe('InFulfillment');
        expect(await reservationsOf(client, order.itemIds[1])).toEqual([
          expect.objectContaining({ status: 'Active', quantity: 3 }),
        ]);
        expect(await stockOf(client, variant)).toEqual(before);
        const rows = await history(client, order.orderId);
        expect(rows).toContainEqual(
          expect.objectContaining({ subject: 'Line', field: 'picking', new_status: 'Short', reason: '1' }),
        );
        expect(rows).toContainEqual(
          expect.objectContaining({
            subject: 'Line',
            subject_id: order.itemIds[1],
            field: 'status',
            old_status: 'Open',
            new_status: 'Held',
            reason: 'short_pick',
          }),
        );

        // The other line goes on; the held one cannot be picked again.
        expect(await pick(client, order.itemIds[0], preparer, 2)).toEqual({ outcome: 'picked' });
        await expectPgError(pick(client, order.itemIds[1], preparer, 3), '23514', 'line_not_open');
      });
    });

    it('treats zero as short and needs a reason', async () => {
      await inTransaction(async (client) => {
        const { preparer, order } = await world(client);
        await start(client, order.orderId, preparer);
        await expectPgError(pick(client, order.itemIds[0], preparer, 0), '23514', 'reason_required');
        await expectPgError(pick(client, order.itemIds[0], preparer, 1, '   '), '23514', 'reason_required');
        expect(await pick(client, order.itemIds[0], preparer, 0, 'nothing there')).toEqual({ outcome: 'held' });
      });
    });

    it('guards the case: a reason, one open case per line, and only its resolution may change', async () => {
      await inTransaction(async (client) => {
        const { store, preparer, variant, order } = await world(client);
        await start(client, order.orderId, preparer);
        await pick(client, order.itemIds[0], preparer, 1, 'short');
        const [open] = await cases(client, order.itemIds[0]);

        await expectPgError(
          attempt(client, `UPDATE stock_discrepancies SET reason = '  ' WHERE id = $1`, [open.id]),
          '23514',
          'stock_discrepancies_reason_check',
        );
        await asApp(client, store.id);
        await expectPgError(
          attempt(
            client,
            `INSERT INTO stock_discrepancies (store_id, order_item_id, variant_id, expected_quantity, actual_quantity, reason, reported_by)
             VALUES ($1, $2, $3, 2, 0, 'again', $4)`,
            [store.id, order.itemIds[0], variant.variantId, preparer],
          ),
          '23505',
          'stock_discrepancies_one_open',
        );
        for (const column of ['expected_quantity', 'actual_quantity', 'reported_by', 'reason']) {
          const value = column === 'reported_by' ? 'reported_by' : column === 'reason' ? `'changed'` : '0';
          await expectPgError(
            attempt(client, `UPDATE stock_discrepancies SET ${column} = ${value} WHERE id = $1`, [open.id]),
            '42501',
          );
        }
        await attempt(
          client,
          `UPDATE stock_discrepancies SET status = 'Resolved', resolution = 'ReturnedToOpen',
                  resolved_by = $2, resolved_at = now() WHERE id = $1`,
          [open.id, preparer],
        );
      });
    });

    it('releases the held line on cancellation while its case stays open (R10)', async () => {
      await inTransaction(async (client) => {
        const { preparer, variant, order } = await world(client);
        await start(client, order.orderId, preparer);
        await pick(client, order.itemIds[1], preparer, 1, 'short');

        await cancelOrder(client, preparer, order.orderId);

        expect(await reservationsOf(client, order.itemIds[1])).toEqual([
          expect.objectContaining({ status: 'Released' }),
        ]);
        expect(await balance(client, variant.inventoryId)).toEqual({ physical: 20, reserved: 0, available: 20 });
        expect((await cases(client, order.itemIds[1]))[0].status).toBe('Open');
      });
    });
  });

  describe('takeover (US4)', () => {
    it('replaces the preparer, records who from whom, and keeps every pick', async () => {
      await inTransaction(async (client) => {
        const { preparer, colleague, order } = await world(client);
        await start(client, order.orderId, preparer);
        await pick(client, order.itemIds[0], preparer, 2);

        expect(await takeOver(client, order.orderId, colleague)).toEqual({ outcome: 'taken_over' });

        const { rows } = await client.query<{ preparation_started_by: string }>(
          'SELECT preparation_started_by FROM orders WHERE id = $1',
          [order.orderId],
        );
        expect(rows[0].preparation_started_by).toBe(colleague);
        expect(await picks(client, order.itemIds[0])).toEqual([
          expect.objectContaining({ status: 'Picked', picked_by: preparer }),
        ]);
        expect(await history(client, order.orderId)).toContainEqual(
          expect.objectContaining({
            subject: 'Order',
            field: 'preparer',
            old_status: preparer,
            new_status: colleague,
            changed_by: colleague,
          }),
        );

        await expectPgError(pick(client, order.itemIds[1], preparer, 3), '23514', 'not_current_preparer');
        expect(await pick(client, order.itemIds[1], colleague, 3)).toEqual({ outcome: 'picked' });
      });
    });

    it('applies two takeovers one after the other', async () => {
      await inTransaction(async (client) => {
        const { preparer, colleague, order } = await world(client);
        const third = await createUser(client);
        await start(client, order.orderId, preparer);
        await takeOver(client, order.orderId, colleague);
        await takeOver(client, order.orderId, third);
        const takeovers = (await history(client, order.orderId)).filter((row) => row.field === 'preparer');
        // One test transaction gives both rows the same time: compare without order.
        expect(takeovers.map((row) => [row.old_status, row.new_status])).toHaveLength(2);
        expect(takeovers.map((row) => [row.old_status, row.new_status])).toEqual(
          expect.arrayContaining([
            [preparer, colleague],
            [colleague, third],
          ]),
        );
      });
    });

    it('refuses the current preparer and an order not in fulfillment', async () => {
      await inTransaction(async (client) => {
        const { preparer, colleague, order } = await world(client);
        await expectPgError(takeOver(client, order.orderId, colleague), '23514', 'order_not_in_fulfillment');
        await start(client, order.orderId, preparer);
        await expectPgError(takeOver(client, order.orderId, preparer), '23514', 'already_current_preparer');
      });
    });
  });
});
