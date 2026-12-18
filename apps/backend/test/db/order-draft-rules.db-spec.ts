import type { PoolClient } from 'pg';
import {
  asApp,
  attempt,
  closePool,
  expectPgError,
  inTransaction,
} from './support/db';
import {
  createOrder,
  createStore,
  createVariantWithStock,
  type TestStore,
} from './support/factories';

/**
 * specs/006-admin-orders data-model.md § Migration (research.md R3): a draft
 * lists what it lacks, an order awaiting confirmation lacks nothing, and only
 * the six known items can be listed. Checked as the application role.
 */

async function orderIn(
  client: PoolClient,
  store: TestStore,
  status = 'AwaitingConfirmation',
) {
  const variant = await createVariantWithStock(client, store, { physical: 5 });
  return createOrder(client, store, {
    lines: [{ variantId: variant.variantId, quantity: 1 }],
    status,
  });
}

const setDraft = (client: PoolClient, orderId: string, missing: string[]) =>
  attempt(
    client,
    `UPDATE orders SET order_status = 'Draft', missing_fields = $2 WHERE id = $1`,
    [orderId, missing],
  );

describe('orders.missing_fields', () => {
  afterAll(closePool);

  it('refuses a draft that lists nothing missing', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store);
      await asApp(client, store.id);
      await expectPgError(
        setDraft(client, order.orderId, []),
        '23514',
        'orders_draft_has_missing_check',
      );
    });
  });

  it('accepts a draft that lists what it lacks', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store);
      await asApp(client, store.id);
      await setDraft(client, order.orderId, ['governorate', 'area', 'street']);
    });
  });

  it('refuses an order awaiting confirmation that lists something missing', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store);
      await asApp(client, store.id);
      await expectPgError(
        attempt(
          client,
          `UPDATE orders SET missing_fields = ARRAY['street'] WHERE id = $1`,
          [order.orderId],
        ),
        '23514',
        'orders_complete_has_none_missing_check',
      );
    });
  });

  it('refuses an unknown missing item', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store);
      await asApp(client, store.id);
      await expectPgError(
        setDraft(client, order.orderId, ['landmark']),
        '23514',
        'orders_missing_fields_values_check',
      );
    });
  });

  it('keeps later statuses free of the rule: a cancelled draft may keep its list', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store, 'Draft');
      await asApp(client, store.id);
      await attempt(
        client,
        `UPDATE orders SET order_status = 'Cancelled' WHERE id = $1`,
        [order.orderId],
      );
    });
  });

  it('still accepts a complete storefront-shaped order (week 5)', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store);
      const { rows } = await client.query<{ missing_fields: string[] }>(
        'SELECT missing_fields FROM orders WHERE id = $1',
        [order.orderId],
      );
      expect(rows[0].missing_fields).toEqual([]);
    });
  });
});
