import { customerLabel } from '@orderflow/shared';
import { closePool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';
import {
  confirmOrder,
  createShipment,
  handOver,
  reviewAndPackLine,
  startPreparation,
} from './support/operations';
import {
  historyOf,
  lineStatuses,
  orderRow,
  reservationsOf,
} from './support/reads';

/** plan.md §17 scenario 8. Pending until shipments exist (week 10). */
describe.skip('Scenario 08: partial shipment (due week 10)', () => {
  afterAll(closePool);

  it('ships one line with agreement and leaves the other open and reserved', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const staff = await createUser(client);
      const shipped = await createVariantWithStock(client, store, {
        physical: 5,
      });
      const waiting = await createVariantWithStock(client, store, {
        physical: 5,
      });
      const order = await createOrder(client, store, {
        lines: [
          { variantId: shipped.variantId, quantity: 2 },
          { variantId: waiting.variantId, quantity: 1 },
        ],
      });
      const [shippedItem, waitingItem] = order.itemIds;

      await confirmOrder(client, staff, order.orderId);
      await startPreparation(client, staff, order.orderId);
      await reviewAndPackLine(client, staff, shippedItem);

      const shipmentId = await createShipment(client, staff, order.orderId, {
        lines: [{ orderItemId: shippedItem, quantity: 2 }],
        customerAgreementNote:
          'Customer agreed by phone to receive the rest later',
      });
      await handOver(client, staff, shipmentId);

      expect(await balance(client, shipped.inventoryId)).toEqual({
        physical: 3,
        reserved: 0,
        available: 3,
      });
      expect(await balance(client, waiting.inventoryId)).toEqual({
        physical: 5,
        reserved: 1,
        available: 4,
      });

      const [consumed] = await reservationsOf(client, shippedItem);
      expect(consumed.status).toBe('Consumed');
      expect(await historyOf(client, order.orderId)).toContainEqual(
        expect.objectContaining({
          subject: 'Reservation',
          subject_id: consumed.id,
          new_status: 'Consumed',
        }),
      );
      expect(await reservationsOf(client, waitingItem)).toEqual([
        expect.objectContaining({ status: 'Active' }),
      ]);

      const { rows: movements } = await client.query(
        `SELECT movement_type, quantity FROM stock_movements WHERE variant_id = $1`,
        [shipped.variantId],
      );
      expect(movements).toContainEqual({
        movement_type: 'ShipmentIssue',
        quantity: -2,
      });

      const lines = await lineStatuses(client, order.orderId);
      expect(lines).toEqual(['Shipped', 'Open']);
      const row = await orderRow(client, order.orderId);
      expect(row.order_status).toBe('InFulfillment');
      expect(
        customerLabel({
          orderStatus: 'InFulfillment',
          depositStatus: 'NotRequested',
          lineStatuses: ['Shipped', 'Open'],
          shipmentStatuses: ['HandedOver'],
        }),
      ).toBe('partially_shipped');
    });
  });
});
