import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { asApp, attempt, closePool, expectPgError, inTransaction } from './support/db';
import { createOrder, createStore, createVariantWithStock, type TestStore } from './support/factories';

/**
 * data-model.md `orders.checkout_key` (specs/005-storefront-checkout research.md
 * R6, plan.md E-15): one order per checkout key per store, nulls allowed, and
 * the key never changed by the application role.
 */

async function orderIn(client: PoolClient, store: TestStore) {
  const variant = await createVariantWithStock(client, store, { physical: 5 });
  return createOrder(client, store, { lines: [{ variantId: variant.variantId, quantity: 1 }] });
}

const setKey = (client: PoolClient, orderId: string, key: string | null) =>
  attempt(client, 'UPDATE orders SET checkout_key = $2 WHERE id = $1', [orderId, key]);

describe('orders.checkout_key', () => {
  afterAll(closePool);

  it('refuses the same key twice in one store', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const first = await orderIn(client, store);
      const second = await orderIn(client, store);
      const key = randomUUID();
      await setKey(client, first.orderId, key);
      await expectPgError(setKey(client, second.orderId, key), '23505', 'orders_store_id_checkout_key_key');
    });
  });

  it('allows the same key in two stores, and any number of orders without a key', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      const key = randomUUID();
      await setKey(client, (await orderIn(client, a)).orderId, key);
      await setKey(client, (await orderIn(client, b)).orderId, key);
      await orderIn(client, a);
      await orderIn(client, a);
      const { rows } = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM orders WHERE store_id = $1 AND checkout_key IS NULL',
        [a.id],
      );
      expect(rows[0].n).toBe(2);
    });
  });

  it('lets orderflow_app insert a key but never change it', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store);
      await asApp(client, store.id);
      await expectPgError(setKey(client, order.orderId, randomUUID()), '42501');
    });
  });
});
