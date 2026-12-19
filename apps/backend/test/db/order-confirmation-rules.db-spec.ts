import type { PoolClient } from 'pg';
import { asApp, attempt, closePool, committed, expectPgError, getPool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
  type TestStore,
} from './support/factories';
import { cancelOrder, confirmOrder } from './support/operations';
import { lineStatuses, orderRow, reservationsOf } from './support/reads';

/**
 * specs/007-order-confirmation contracts/database.md and data-model.md
 * § Migration: each function's refusals and each new CHECK, straight against
 * the database (constitution V).
 */

type Json = { outcome: string; lines: { orderItemId: string; wanted: number; available: number }[] };

async function run(client: PoolClient, sql: string, params: unknown[]): Promise<Json> {
  await client.query('SAVEPOINT fn');
  try {
    const { rows } = await client.query<{ result: Json }>(`SELECT ${sql} AS result`, params);
    await client.query('RELEASE SAVEPOINT fn');
    return rows[0].result;
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT fn');
    throw error;
  }
}

const attemptCall = (
  client: PoolClient,
  orderId: string,
  actor: string,
  result: string,
  extra: { amount?: string; channel?: string; disposition?: string } = {},
) =>
  run(client, 'record_contact_attempt($1, $2, $3, NULL, $4, $5, NULL, $6, NULL, NULL)', [
    orderId,
    actor,
    result,
    extra.amount ?? null,
    extra.channel ?? null,
    extra.disposition ?? null,
  ]);

const reserve = (client: PoolClient, orderId: string, actor: string, at: Date | null = null) =>
  run(client, 'reserve_order($1, $2, $3)', [orderId, actor, at]);

const setDeposit = (client: PoolClient, orderId: string, actor: string, amount: string) =>
  run(client, `set_deposit($1, $2, $3, 'InstaPay', NULL, NULL)`, [orderId, actor, amount]);

const receive = (client: PoolClient, orderId: string, actor: string) =>
  run(client, 'receive_deposit($1, $2, NULL)', [orderId, actor]);

const withdraw = (client: PoolClient, orderId: string, actor: string) =>
  run(client, 'withdraw_deposit($1, $2, NULL)', [orderId, actor]);

const cancel = (client: PoolClient, orderId: string, actor: string, disposition: string | null = null) =>
  run(client, `cancel_order($1, $2, 'reason', $3, 'note', NULL)`, [orderId, actor, disposition]);

async function history(client: PoolClient, orderId: string) {
  const { rows } = await client.query<{
    subject: string;
    subject_id: string;
    field: string;
    old_status: string | null;
    new_status: string;
    reason: string | null;
  }>(
    `SELECT subject, subject_id, field, old_status, new_status, reason
       FROM order_status_history WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  );
  return rows;
}

async function world(client: PoolClient, physical = 5, quantity = 1) {
  const store: TestStore = await createStore(client);
  const actor = await createUser(client);
  const variant = await createVariantWithStock(client, store, { physical, price: '500.00' });
  const order = await createOrder(client, store, {
    lines: [{ variantId: variant.variantId, quantity }],
  });
  return { store, actor, variant, order };
}

describe('order confirmation rules (week 7)', () => {
  afterAll(closePool);

  describe('confirmation (US1)', () => {
    it.each(['Draft', 'Ready', 'Cancelled'])('refuses to reserve a %s order', async (status) => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const actor = await createUser(client);
        const variant = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, {
          lines: [{ variantId: variant.variantId, quantity: 1 }],
          status,
        });
        await expectPgError(reserve(client, order.orderId, actor), '23514', 'order_not_awaiting_confirmation');
        await expectPgError(
          attemptCall(client, order.orderId, actor, 'Confirmed'),
          '23514',
          'order_not_awaiting_confirmation',
        );
      });
    });

    it('refuses to reserve before a confirmed call', async () => {
      await inTransaction(async (client) => {
        const { actor, order } = await world(client);
        await expectPgError(reserve(client, order.orderId, actor), '23514', 'order_not_confirmed');
      });
    });

    it('reserves nothing when a variant or its product is no longer published', async () => {
      await inTransaction(async (client) => {
        const { actor, variant, order } = await world(client);
        await client.query(`UPDATE products SET status = 'Archived' WHERE id = $1`, [variant.productId]);
        const result = await attemptCall(client, order.orderId, actor, 'Confirmed');
        expect(result).toEqual({
          outcome: 'not_for_sale',
          lines: [{ orderItemId: order.itemIds[0], wanted: 1, available: 0 }],
        });
        expect(await reservationsOf(client, order.itemIds[0])).toEqual([]);
        expect((await orderRow(client, order.orderId)).order_status).toBe('AwaitingConfirmation');
        expect(await history(client, order.orderId)).toContainEqual(
          expect.objectContaining({ subject: 'Line', field: 'reservation', new_status: 'NotForSale' }),
        );
      });
    });

    it('refuses Ready while a deposit awaits its transfer (BR-01)', async () => {
      await inTransaction(async (client) => {
        const { order } = await world(client);
        await expectPgError(
          attempt(
            client,
            `UPDATE orders SET order_status = 'Ready', payment_method = 'CodWithDeposit',
                    deposit_status = 'AwaitingTransfer', deposit_amount = 10, deposit_channel = 'Cash'
              WHERE id = $1`,
            [order.orderId],
          ),
          '23514',
          'orders_ready_no_pending_deposit_check',
        );
      });
    });

    it('refuses a stale view and accepts the current one', async () => {
      await inTransaction(async (client) => {
        const { actor, order } = await world(client);
        await attemptCall(client, order.orderId, actor, 'NoAnswer');
        const {
          rows: [{ updated_at: current }],
        } = await client.query<{ updated_at: Date }>('SELECT updated_at FROM orders WHERE id = $1', [order.orderId]);
        await expectPgError(
          run(client, `record_contact_attempt($1, $2, 'NoAnswer', NULL, NULL, NULL, NULL, NULL, NULL, $3)`, [
            order.orderId,
            actor,
            new Date(current.getTime() - 1000),
          ]),
          '23514',
          'order_stale',
        );
        await run(client, `record_contact_attempt($1, $2, 'NoAnswer', NULL, NULL, NULL, NULL, NULL, NULL, $3)`, [
          order.orderId,
          actor,
          current,
        ]);
      });
    });
  });

  describe('shortage (US2)', () => {
    it('reserves no line when one of two is short, names it, and keeps the call', async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const actor = await createUser(client);
        const plenty = await createVariantWithStock(client, store, { physical: 5 });
        const short = await createVariantWithStock(client, store, { physical: 1 });
        const order = await createOrder(client, store, {
          lines: [
            { variantId: plenty.variantId, quantity: 1 },
            { variantId: short.variantId, quantity: 2 },
          ],
        });

        const result = await attemptCall(client, order.orderId, actor, 'Confirmed');
        expect(result).toEqual({
          outcome: 'shortage',
          lines: [{ orderItemId: order.itemIds[1], wanted: 2, available: 1 }],
        });
        expect(await balance(client, plenty.inventoryId)).toEqual({ physical: 5, reserved: 0, available: 5 });
        expect(await reservationsOf(client, order.itemIds[0])).toEqual([]);
        expect(await history(client, order.orderId)).toContainEqual(
          expect.objectContaining({
            subject: 'Line',
            subject_id: order.itemIds[1],
            field: 'reservation',
            old_status: '2',
            new_status: 'Shortage',
            reason: '1',
          }),
        );
        const { rows } = await client.query('SELECT result FROM contact_attempts WHERE order_id = $1', [
          order.orderId,
        ]);
        expect(rows).toEqual([{ result: 'Confirmed' }]);

        // The moderator lowers the short line (week 6's edit), then retries.
        await client.query(`UPDATE order_items SET quantity = 1, line_total = unit_price WHERE id = $1`, [
          order.itemIds[1],
        ]);
        await client.query(
          `UPDATE orders SET subtotal = (SELECT sum(line_total) FROM order_items WHERE order_id = $1),
                  total = (SELECT sum(line_total) FROM order_items WHERE order_id = $1),
                  balance_due = (SELECT sum(line_total) FROM order_items WHERE order_id = $1)
            WHERE id = $1`,
          [order.orderId],
        );
        expect((await reserve(client, order.orderId, actor)).outcome).toBe('ready');
        expect(await balance(client, short.inventoryId)).toEqual({ physical: 1, reserved: 1, available: 0 });
      });
    });

    it('sums one variant over two lines against its stock', async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const actor = await createUser(client);
        const variant = await createVariantWithStock(client, store, { physical: 3, price: '100.00' });
        const order = await createOrder(client, store, {
          lines: [
            { variantId: variant.variantId, quantity: 2 },
            { variantId: variant.variantId, quantity: 2, unitPrice: '90.00' },
          ],
        });
        await client.query(`UPDATE order_items SET price_override_reason = 'loyal' WHERE id = $1`, [
          order.itemIds[1],
        ]);
        const result = await attemptCall(client, order.orderId, actor, 'Confirmed');
        expect(result.outcome).toBe('shortage');
        expect(result.lines.map((line) => line.orderItemId).sort()).toEqual([...order.itemIds].sort());
        expect(await balance(client, variant.inventoryId)).toEqual({ physical: 3, reserved: 0, available: 3 });
      });
    });
  });

  describe('deposit (US3)', () => {
    it('refuses a deposit above the total, and accepts one equal to it with a balance of 0', async () => {
      await inTransaction(async (client) => {
        const { actor, order } = await world(client);
        await expectPgError(
          attemptCall(client, order.orderId, actor, 'Confirmed', { amount: '500.01', channel: 'Cash' }),
          '23514',
          'deposit_above_total',
        );
        expect(
          (await attemptCall(client, order.orderId, actor, 'Confirmed', { amount: '500', channel: 'Cash' })).outcome,
        ).toBe('awaiting_deposit');
        expect((await receive(client, order.orderId, actor)).outcome).toBe('ready');
        expect(await orderRow(client, order.orderId)).toMatchObject({ balance_due: '0.00', deposit_status: 'Received' });
      });
    });

    it('refuses set_deposit before a confirmed call and after receipt', async () => {
      await inTransaction(async (client) => {
        const { actor, order, variant } = await world(client, 1, 1);
        await expectPgError(setDeposit(client, order.orderId, actor, '100'), '23514', 'order_not_confirmed');

        await attemptCall(client, order.orderId, actor, 'Confirmed', { amount: '100', channel: 'Cash' });
        expect((await setDeposit(client, order.orderId, actor, '150')).outcome).toBe('updated');
        expect(await history(client, order.orderId)).toContainEqual(
          expect.objectContaining({ field: 'deposit', old_status: 'AwaitingTransfer', new_status: 'AwaitingTransfer', reason: '150.00' }),
        );

        // A shortage at receipt keeps the receipt and the waiting order.
        await client.query('UPDATE inventory SET reserved_quantity = 1 WHERE id = $1', [variant.inventoryId]);
        expect((await receive(client, order.orderId, actor)).outcome).toBe('shortage');
        expect(await orderRow(client, order.orderId)).toMatchObject({
          order_status: 'AwaitingConfirmation',
          deposit_status: 'Received',
          balance_due: '350.00',
        });
        await expectPgError(setDeposit(client, order.orderId, actor, '100'), '23514', 'deposit_already_received');
        await expectPgError(receive(client, order.orderId, actor), '23514', 'deposit_not_awaiting_transfer');
      });
    });

    it('withdraws a request: clears the fields, sets Cod, and reserves', async () => {
      await inTransaction(async (client) => {
        const { actor, order, variant } = await world(client);
        await attemptCall(client, order.orderId, actor, 'Confirmed', { amount: '100', channel: 'Cash' });
        expect((await withdraw(client, order.orderId, actor)).outcome).toBe('ready');
        const { rows } = await client.query(
          `SELECT deposit_status, deposit_amount, deposit_channel, deposit_reference, payment_method
             FROM orders WHERE id = $1`,
          [order.orderId],
        );
        expect(rows[0]).toEqual({
          deposit_status: 'NotRequested',
          deposit_amount: null,
          deposit_channel: null,
          deposit_reference: null,
          payment_method: 'Cod',
        });
        expect(await balance(client, variant.inventoryId)).toMatchObject({ reserved: 1 });
      });
    });

    it.each([
      [
        'orders_deposit_fields_check',
        `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'AwaitingTransfer', deposit_amount = 10 WHERE id = $1`,
      ],
      ['orders_deposit_fields_check', `UPDATE orders SET deposit_channel = 'Cash' WHERE id = $1`],
      [
        'orders_deposit_received_check',
        `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'Received', deposit_amount = 10,
                deposit_channel = 'Cash', balance_due = total - 10 WHERE id = $1`,
      ],
      ['orders_balance_due_check', `UPDATE orders SET balance_due = total - 1 WHERE id = $1`],
    ])('%s refuses a bad direct update', async (constraint, sql) => {
      await inTransaction(async (client) => {
        const { order } = await world(client);
        await expectPgError(attempt(client, sql, [order.orderId]), '23514', constraint);
      });
    });
  });

  describe('calls (US4)', () => {
    it.each(['Draft', 'Ready', 'Cancelled'])('refuses a call on a %s order', async (status) => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const actor = await createUser(client);
        const variant = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, {
          lines: [{ variantId: variant.variantId, quantity: 1 }],
          status,
        });
        await expectPgError(
          attemptCall(client, order.orderId, actor, 'NoAnswer'),
          '23514',
          'order_not_awaiting_confirmation',
        );
      });
    });

    it('keeps calls append-only for orderflow_app', async () => {
      await inTransaction(async (client) => {
        const { store, actor, order } = await world(client);
        await attemptCall(client, order.orderId, actor, 'NoAnswer');
        await asApp(client, store.id);
        await expectPgError(
          attempt(client, `UPDATE contact_attempts SET result = 'Confirmed' WHERE order_id = $1`, [order.orderId]),
          '42501',
        );
        await expectPgError(
          attempt(client, 'DELETE FROM contact_attempts WHERE order_id = $1', [order.orderId]),
          '42501',
        );
      });
    });
  });

  describe('cancellation (US5)', () => {
    it('cancels an incomplete draft and keeps what it lacked', async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const actor = await createUser(client);
        const variant = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, {
          lines: [{ variantId: variant.variantId, quantity: 1 }],
          status: 'Draft',
        });
        await client.query(`UPDATE orders SET street = NULL WHERE id = $1`, [order.orderId]);
        expect((await cancel(client, order.orderId, actor)).outcome).toBe('cancelled');
        const { rows } = await client.query('SELECT order_status, missing_fields, street FROM orders WHERE id = $1', [
          order.orderId,
        ]);
        expect(rows[0]).toEqual({ order_status: 'Cancelled', missing_fields: ['street'], street: null });
      });
    });

    it('cancels an order awaiting confirmation with nothing to release', async () => {
      await inTransaction(async (client) => {
        const { actor, order, variant } = await world(client);
        await cancelOrder(client, actor, order.orderId);
        expect(await lineStatuses(client, order.orderId)).toEqual(['Cancelled']);
        expect(await balance(client, variant.inventoryId)).toEqual({ physical: 5, reserved: 0, available: 5 });
      });
    });

    it('requires a disposition for a received deposit, and refuses one otherwise', async () => {
      await inTransaction(async (client) => {
        const { actor, order } = await world(client);
        await expectPgError(cancel(client, order.orderId, actor, 'Kept'), '23514', 'disposition_not_allowed');

        await attemptCall(client, order.orderId, actor, 'Confirmed', { amount: '100', channel: 'Cash' });
        await receive(client, order.orderId, actor);
        await expectPgError(cancel(client, order.orderId, actor), '23514', 'disposition_required');
        await cancel(client, order.orderId, actor, 'MovedToNewOrder');

        const { rows } = await client.query('SELECT deposit_disposition FROM orders WHERE id = $1', [order.orderId]);
        expect(rows[0].deposit_disposition).toBe('MovedToNewOrder');
        expect(await history(client, order.orderId)).toContainEqual(
          expect.objectContaining({ field: 'deposit_disposition', new_status: 'MovedToNewOrder', reason: 'note' }),
        );
      });
    });

    it('refuses once a shipment is delivered (week 10 allows it after handover, E-21)', async () => {
      await inTransaction(async (client) => {
        const { store, actor, order } = await world(client);
        await confirmOrder(client, actor, order.orderId);
        await client.query(
          `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by, status, status_updated_by, status_updated_at)
           VALUES ($1, $2, 'Bosta', $3, 'Delivered', $3, now())`,
          [store.id, order.orderId, actor],
        );
        await expectPgError(cancel(client, order.orderId, actor), '23514', 'order_delivered');
      });
    });

    it('leaves a line removed before confirmation as it was', async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const actor = await createUser(client);
        const variant = await createVariantWithStock(client, store, { physical: 5, price: '100.00' });
        const order = await createOrder(client, store, {
          lines: [
            { variantId: variant.variantId, quantity: 1 },
            { variantId: variant.variantId, quantity: 1, unitPrice: '80.00' },
          ],
        });
        await client.query(`UPDATE order_items SET price_override_reason = 'gift' WHERE id = $1`, [order.itemIds[1]]);
        await client.query(`UPDATE order_items SET line_status = 'Cancelled' WHERE id = $1`, [order.itemIds[1]]);
        await cancelOrder(client, actor, order.orderId);
        const lineRows = (await history(client, order.orderId)).filter((row) => row.subject === 'Line');
        expect(lineRows.map((row) => row.subject_id)).toEqual([order.itemIds[0]]);
      });
    });

    it('locks stock in variant order before releasing, so it never deadlocks with a confirmation', async () => {
      // The cancellation must wait on the first variant's row while holding
      // none of the others, as reserve_order_steps does (code review fix).
      const setup = await committed(async (client) => {
        const store = await createStore(client);
        const actor = await createUser(client);
        const one = await createVariantWithStock(client, store, { physical: 5 });
        const two = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, {
          lines: [
            { variantId: one.variantId, quantity: 1 },
            { variantId: two.variantId, quantity: 1 },
          ],
        });
        await confirmOrder(client, actor, order.orderId);
        const [first, second] = [one, two].sort((a, b) => a.variantId.localeCompare(b.variantId));
        return { actor, order, first, second };
      });

      const other = await getPool().connect();
      const canceller = await getPool().connect();
      try {
        await other.query('BEGIN');
        await other.query('SELECT 1 FROM inventory WHERE id = $1 FOR UPDATE', [setup.first.inventoryId]);

        const {
          rows: [{ pid }],
        } = await canceller.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
        await canceller.query('BEGIN');
        const cancelling = canceller.query(`SELECT cancel_order($1, $2, 'reason', NULL, NULL, NULL)`, [
          setup.order.orderId,
          setup.actor,
        ]);
        for (let waited = 0; ; waited += 20) {
          const { rows } = await other.query<{ waiting: boolean }>(
            `SELECT wait_event_type = 'Lock' AS waiting FROM pg_stat_activity WHERE pid = $1`,
            [pid],
          );
          if (rows[0]?.waiting) break;
          if (waited > 5000) throw new Error('the cancellation never waited on the first stock row');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }

        // Without the ordered lock, the release could already hold this row.
        await other.query('SELECT 1 FROM inventory WHERE id = $1 FOR UPDATE NOWAIT', [setup.second.inventoryId]);
        await other.query('COMMIT');

        await cancelling;
        await canceller.query('COMMIT');
      } finally {
        await other.query('ROLLBACK').catch(() => undefined);
        await canceller.query('ROLLBACK').catch(() => undefined);
        other.release();
        canceller.release();
      }

      await inTransaction(async (client) => {
        expect((await orderRow(client, setup.order.orderId)).order_status).toBe('Cancelled');
        for (const variant of [setup.first, setup.second])
          expect(await balance(client, variant.inventoryId)).toEqual({ physical: 5, reserved: 0, available: 5 });
      });
    });

    it('cancels on a refused call with no reservation (E-18)', async () => {
      await inTransaction(async (client) => {
        const { actor, order, variant } = await world(client);
        expect((await attemptCall(client, order.orderId, actor, 'Refused')).outcome).toBe('cancelled');
        expect((await orderRow(client, order.orderId)).order_status).toBe('Cancelled');
        expect(await reservationsOf(client, order.itemIds[0])).toEqual([]);
        expect(await balance(client, variant.inventoryId)).toEqual({ physical: 5, reserved: 0, available: 5 });
        expect(await history(client, order.orderId)).toContainEqual(
          expect.objectContaining({ subject: 'Order', new_status: 'Cancelled', reason: 'customer_refused' }),
        );
      });
    });

    it.each([
      ['a disposition on an order not cancelled', `UPDATE orders SET deposit_disposition = 'Kept' WHERE id = $1`],
    ])('orders_disposition_check refuses %s', async (_name, sql) => {
      await inTransaction(async (client) => {
        const { order } = await world(client);
        await expectPgError(attempt(client, sql, [order.orderId]), '23514', 'orders_disposition_check');
      });
    });
  });
});
