import { closePool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';
import { confirmOrder, markDepositReceived } from './support/operations';
import { orderRow, reservationsOf } from './support/reads';

/** plan.md §17 scenario 3. Pending until deposits exist (week 7). */
describe.skip('Scenario 03: deposit (due week 7)', () => {
  afterAll(closePool);

  it('waits for the deposit before reserving, then reserves and sets the balance due', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const moderator = await createUser(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 4,
        price: '500.00',
      });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 2 }],
        shippingFee: '60.00',
      });

      await confirmOrder(client, moderator, order.orderId, {
        amount: '200.00',
        channel: 'Vodafone Cash',
      });

      expect(await orderRow(client, order.orderId)).toMatchObject({
        order_status: 'AwaitingConfirmation',
        deposit_status: 'AwaitingTransfer',
      });
      expect(await reservationsOf(client, order.itemIds[0])).toEqual([]);
      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 4,
        reserved: 0,
        available: 4,
      });

      await markDepositReceived(client, moderator, order.orderId);

      expect(await orderRow(client, order.orderId)).toMatchObject({
        order_status: 'Ready',
        deposit_status: 'Received',
        total: '1060.00',
        deposit_amount: '200.00',
        balance_due: '860.00',
      });
      expect(await reservationsOf(client, order.itemIds[0])).toEqual([
        expect.objectContaining({ status: 'Active', quantity: 2 }),
      ]);
      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 4,
        reserved: 2,
        available: 2,
      });
    });
  });
});
