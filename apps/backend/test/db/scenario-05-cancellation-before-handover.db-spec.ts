import { closePool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';
import { cancelOrder, confirmOrder } from './support/operations';
import { historyOf, orderRow, reservationsOf } from './support/reads';

/** plan.md §17 scenario 5. Pending until cancellation exists (week 7). */
describe.skip('Scenario 05: cancellation before handover (due week 7)', () => {
  afterAll(closePool);

  it('releases each reservation once and keeps the order in history', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const staff = await createUser(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 5,
      });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 2 }],
      });
      await confirmOrder(client, staff, order.orderId);
      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 5,
        reserved: 2,
        available: 3,
      });

      await cancelOrder(client, staff, order.orderId);

      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 5,
        reserved: 0,
        available: 5,
      });
      const [reservation] = await reservationsOf(client, order.itemIds[0]);
      expect(reservation.status).toBe('Released');
      expect(reservation.released_at).not.toBeNull();
      expect(await historyOf(client, order.orderId)).toContainEqual(
        expect.objectContaining({
          subject: 'Reservation',
          subject_id: reservation.id,
          new_status: 'Released',
        }),
      );

      await expect(cancelOrder(client, staff, order.orderId)).rejects.toThrow();
      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 5,
        reserved: 0,
        available: 5,
      });

      expect((await orderRow(client, order.orderId)).order_status).toBe(
        'Cancelled',
      );
    });
  });
});
