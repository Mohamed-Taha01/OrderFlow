import { closePool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';
import {
  cancelOrder,
  confirmOrder,
  createShipment,
  handOver,
  reviewAndPackLine,
  setShipmentStatus,
  startPreparation,
} from './support/operations';
import { orderRow } from './support/reads';

/** plan.md §17 scenario 9. Pending until shipments exist (week 10). */
describe.skip('Scenario 09: handover, then cancellation before receipt (due week 10)', () => {
  afterAll(closePool);

  async function handedOverOrder(
    client: Parameters<Parameters<typeof inTransaction>[0]>[0],
  ) {
    const store = await createStore(client);
    const staff = await createUser(client);
    const variant = await createVariantWithStock(client, store, {
      physical: 3,
    });
    const order = await createOrder(client, store, {
      lines: [{ variantId: variant.variantId, quantity: 1 }],
    });
    await confirmOrder(client, staff, order.orderId);
    await startPreparation(client, staff, order.orderId);
    await reviewAndPackLine(client, staff, order.itemIds[0]);
    const shipmentId = await createShipment(client, staff, order.orderId, {
      lines: [{ orderItemId: order.itemIds[0], quantity: 1 }],
    });
    await handOver(client, staff, shipmentId);
    return { staff, variant, order, shipmentId };
  }

  it('cancels after handover without restocking and flags the shipment', async () => {
    await inTransaction(async (client) => {
      const { staff, variant, order, shipmentId } =
        await handedOverOrder(client);
      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 2,
        reserved: 0,
        available: 2,
      });

      await cancelOrder(client, staff, order.orderId);

      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 2,
        reserved: 0,
        available: 2,
      });
      const { rows } = await client.query(
        'SELECT cancellation_requested FROM shipments WHERE id = $1',
        [shipmentId],
      );
      expect(rows[0].cancellation_requested).toBe(true);
      expect((await orderRow(client, order.orderId)).order_status).toBe(
        'Cancelled',
      );
    });
  });

  it('moves no stock when a shipment fails and is later delivered', async () => {
    await inTransaction(async (client) => {
      const { staff, variant, order, shipmentId } =
        await handedOverOrder(client);

      await setShipmentStatus(client, staff, shipmentId, 'Failed');
      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 2,
        reserved: 0,
        available: 2,
      });

      await setShipmentStatus(client, staff, shipmentId, 'Delivered');
      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 2,
        reserved: 0,
        available: 2,
      });
      expect((await orderRow(client, order.orderId)).order_status).toBe(
        'Delivered',
      );

      await expect(cancelOrder(client, staff, order.orderId)).rejects.toThrow();
      expect((await orderRow(client, order.orderId)).order_status).toBe(
        'Delivered',
      );
    });
  });
});
