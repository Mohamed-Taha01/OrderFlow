import { closePool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';
import { confirmOrder } from './support/operations';
import { orderRow, reservationsOf } from './support/reads';

/**
 * plan.md §17 scenario 15, added in week 7 (specs/007-order-confirmation
 * FR-037): no answer and a wrong number each leave the order awaiting
 * confirmation with an attempt row; a later confirmed call still reserves.
 */
describe('Scenario 15: contact attempts', () => {
  afterAll(closePool);

  it('records unanswered calls without reserving, then reserves on a confirmed one', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const moderator = await createUser(client);
      const variant = await createVariantWithStock(client, store, { physical: 4 });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 2 }],
      });
      const attempts = async () =>
        (
          await client.query<{ result: string; created_by: string }>(
            'SELECT result, created_by FROM contact_attempts WHERE order_id = $1 ORDER BY created_at, id',
            [order.orderId],
          )
        ).rows;

      for (const [index, result] of (['NoAnswer', 'WrongNumber'] as const).entries()) {
        await client.query(
          `SELECT record_contact_attempt($1, $2, $3, 'call note', NULL, NULL, NULL, NULL, NULL, NULL)`,
          [order.orderId, moderator, result],
        );
        expect((await orderRow(client, order.orderId)).order_status).toBe('AwaitingConfirmation');
        expect(await reservationsOf(client, order.itemIds[0])).toEqual([]);
        expect(await attempts()).toHaveLength(index + 1);
      }
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 4, reserved: 0, available: 4 });

      // A wrong number is corrected before confirmation (week 6's edit).
      await client.query(`UPDATE orders SET customer_phone = '+201099999999' WHERE id = $1`, [order.orderId]);

      await confirmOrder(client, moderator, order.orderId);

      expect((await orderRow(client, order.orderId)).order_status).toBe('Ready');
      expect(await reservationsOf(client, order.itemIds[0])).toEqual([
        expect.objectContaining({ status: 'Active', quantity: 2 }),
      ]);
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 4, reserved: 2, available: 2 });
      expect((await attempts()).map((row) => row.result).sort()).toEqual(['Confirmed', 'NoAnswer', 'WrongNumber']);
      expect(new Set((await attempts()).map((row) => row.created_by))).toEqual(new Set([moderator]));
    });
  });
});
