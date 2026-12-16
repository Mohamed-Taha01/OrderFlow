import { closePool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';
import { confirmOrder } from './support/operations';
import { historyOf, orderRow, reservationsOf } from './support/reads';

/** plan.md §17 scenario 2. Pending until confirmation exists (week 7). */
describe.skip('Scenario 02: confirmation and reservation (due week 7)', () => {
  afterAll(closePool);

  it('reserves once, makes the order Ready, and ignores a second confirmation', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const moderator = await createUser(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 10,
      });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 3 }],
      });

      await confirmOrder(client, moderator, order.orderId);

      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 10,
        reserved: 3,
        available: 7,
      });
      expect((await orderRow(client, order.orderId)).order_status).toBe(
        'Ready',
      );
      const reservations = await reservationsOf(client, order.itemIds[0]);
      expect(reservations).toHaveLength(1);
      expect(reservations[0]).toMatchObject({ status: 'Active', quantity: 3 });

      const history = await historyOf(client, order.orderId);
      expect(history).toContainEqual(
        expect.objectContaining({
          subject: 'Order',
          old_status: 'AwaitingConfirmation',
          new_status: 'Ready',
        }),
      );
      expect(history).toContainEqual(
        expect.objectContaining({
          subject: 'Reservation',
          subject_id: reservations[0].id,
          new_status: 'Active',
        }),
      );

      await confirmOrder(client, moderator, order.orderId).catch(
        () => undefined,
      );

      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 10,
        reserved: 3,
        available: 7,
      });
      expect(await reservationsOf(client, order.itemIds[0])).toHaveLength(1);
    });
  });
});
