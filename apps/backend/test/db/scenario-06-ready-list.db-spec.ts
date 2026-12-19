import { closePool, inTransaction } from './support/db';
import { balance, createOrder, createStore, createUser, createVariantWithStock } from './support/factories';
import { confirmOrder, recordPick, startPreparation, takeOverPreparation } from './support/operations';
import { lineStatus, orderRow, reservationsOf } from './support/reads';

/** plan.md §17 scenario 6, closed in week 8 (specs/008-ready-list-picking, E-19). */
describe('Scenario 06: ready list', () => {
  afterAll(closePool);

  it('holds a short line without stopping other orders, refuses a second start, and keeps picks on takeover', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const moderator = await createUser(client);
      const first = await createUser(client);
      const second = await createUser(client);
      const variant = await createVariantWithStock(client, store, { physical: 10 });

      // Several orders are Ready.
      const orders = [];
      for (const quantities of [[1, 2], [1], [1]]) {
        const order = await createOrder(client, store, {
          lines: quantities.map((quantity) => ({ variantId: variant.variantId, quantity })),
        });
        await confirmOrder(client, moderator, order.orderId);
        orders.push(order);
      }
      const [a, b, c] = orders;
      for (const order of orders) {
        expect((await orderRow(client, order.orderId)).order_status).toBe('Ready');
      }

      // The first employee starts order A and picks its first line.
      await startPreparation(client, first, a.orderId);
      await recordPick(client, first, a.itemIds[0], 1);

      // A shortage on A's second line holds that line only.
      await recordPick(client, first, a.itemIds[1], 1, 'one piece on the shelf');
      expect(await lineStatus(client, a.itemIds[0])).toBe('Open');
      expect(await lineStatus(client, a.itemIds[1])).toBe('Held');
      expect((await orderRow(client, a.orderId)).order_status).toBe('InFulfillment');
      expect(await reservationsOf(client, a.itemIds[1])).toEqual([
        expect.objectContaining({ status: 'Active', quantity: 2 }),
      ]);
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 10, reserved: 5, available: 5 });

      // Other orders are not stopped.
      await startPreparation(client, second, b.orderId);
      await recordPick(client, second, b.itemIds[0], 1);
      expect(await lineStatus(client, b.itemIds[0])).toBe('Open');
      expect((await orderRow(client, c.orderId)).order_status).toBe('Ready');

      // A second start without takeover is rejected.
      await expect(startPreparation(client, second, a.orderId)).rejects.toMatchObject({
        constraint: 'preparation_already_started',
      });

      // The second employee takes over order A; the picked line stays.
      await takeOverPreparation(client, second, a.orderId);
      const { rows } = await client.query<{ preparation_started_by: string; picked_by: string; status: string }>(
        `SELECT o.preparation_started_by, p.picked_by, p.status
           FROM orders o JOIN order_items i ON i.order_id = o.id
           JOIN picking_records p ON p.order_item_id = i.id
          WHERE i.id = $1`,
        [a.itemIds[0]],
      );
      expect(rows).toEqual([{ preparation_started_by: second, picked_by: first, status: 'Picked' }]);
      expect(await lineStatus(client, a.itemIds[0])).toBe('Open');
      expect(await lineStatus(client, a.itemIds[1])).toBe('Held');
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 10, reserved: 5, available: 5 });
    });
  });
});
