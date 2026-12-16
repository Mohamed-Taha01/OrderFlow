import { closePool, committed, getPool } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';
import { confirmOrder } from './support/operations';
import { orderRow, reservationsOf } from './support/reads';

/** plan.md §17 scenario 4. Pending until atomic reservation exists (week 7). */
describe.skip('Scenario 04: race on the last unit (due week 7)', () => {
  afterAll(closePool);

  it('lets exactly one of two concurrent confirmations reserve the last unit', async () => {
    const setup = await committed(async (client) => {
      const store = await createStore(client);
      const moderator = await createUser(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 1,
      });
      const first = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 1 }],
      });
      const second = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 1 }],
      });
      return { moderator, variant, orders: [first, second] };
    });

    await Promise.allSettled(
      setup.orders.map((order) =>
        committed((client) =>
          confirmOrder(client, setup.moderator, order.orderId),
        ),
      ),
    );

    const client = await getPool().connect();
    try {
      const statuses = await Promise.all(
        setup.orders.map((o) => orderRow(client, o.orderId)),
      );
      expect(statuses.map((s) => s.order_status).sort()).toEqual([
        'AwaitingConfirmation',
        'Ready',
      ]);

      expect(await balance(client, setup.variant.inventoryId)).toEqual({
        physical: 1,
        reserved: 1,
        available: 0,
      });

      const loser =
        setup.orders[
          statuses.findIndex((s) => s.order_status === 'AwaitingConfirmation')
        ];
      const loserReservations = await reservationsOf(client, loser.itemIds[0]);
      expect(loserReservations.filter((r) => r.status === 'Active')).toEqual(
        [],
      );
    } finally {
      client.release();
    }
  });
});
