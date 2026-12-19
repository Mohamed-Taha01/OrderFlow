import type { PoolClient } from 'pg';
import {
  asApp,
  attempt,
  closePool,
  expectPgError,
  inTransaction,
} from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
  type TestStore,
  type TestVariant,
} from './support/factories';

/**
 * specs/007-order-confirmation research.md R2, R4: reserved quantity always
 * equals the sum of active reservations, whoever writes them, and the
 * week-7 functions run as orderflow_app under the store's RLS.
 */

const FUNCTIONS = [
  'order_for_action(uuid, timestamptz)',
  'reserve_order_steps(uuid, uuid)',
  'cancel_order_steps(uuid, uuid, text, deposit_disposition, text)',
  'reserve_order(uuid, uuid, timestamptz)',
  'cancel_order(uuid, uuid, text, deposit_disposition, text, timestamptz)',
  'record_contact_attempt(uuid, uuid, contact_result, text, numeric, text, text, deposit_disposition, text, timestamptz)',
  'set_deposit(uuid, uuid, numeric, text, text, timestamptz)',
  'withdraw_deposit(uuid, uuid, timestamptz)',
  'receive_deposit(uuid, uuid, timestamptz)',
];

async function activeSum(client: PoolClient, variant: TestVariant): Promise<number> {
  const { rows } = await client.query<{ total: number }>(
    `SELECT coalesce(sum(quantity), 0)::int AS total FROM inventory_reservations
      WHERE variant_id = $1 AND status = 'Active'`,
    [variant.variantId],
  );
  return rows[0].total;
}

async function reserve(
  client: PoolClient,
  store: TestStore,
  variant: TestVariant,
  itemId: string,
  quantity: number,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO inventory_reservations (store_id, order_item_id, variant_id, quantity)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [store.id, itemId, variant.variantId, quantity],
  );
  return rows[0].id;
}

describe('reservation ledger (week 7)', () => {
  afterAll(closePool);

  it('keeps reserved equal to the active reservations through insert, release, and consume', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, { physical: 10 });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 2 }],
      });
      const other = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 3 }],
      });

      const first = await reserve(client, store, variant, order.itemIds[0], 2);
      const second = await reserve(client, store, variant, other.itemIds[0], 3);
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 10, reserved: 5, available: 5 });
      expect(await activeSum(client, variant)).toBe(5);

      await client.query(
        `UPDATE inventory_reservations SET status = 'Released', released_at = now() WHERE id = $1`,
        [first],
      );
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 10, reserved: 3, available: 7 });

      await client.query(
        `UPDATE inventory_reservations SET status = 'Consumed', released_at = now() WHERE id = $1`,
        [second],
      );
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 10, reserved: 0, available: 10 });
      expect(await activeSum(client, variant)).toBe(0);

      // A second move is refused by the week-1 one-way trigger; reserved stays.
      await expectPgError(
        attempt(
          client,
          `UPDATE inventory_reservations SET status = 'Consumed' WHERE id = $1`,
          [first],
        ),
        '23514',
        'inventory_reservations_one_way',
      );
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 10, reserved: 0, available: 10 });
    });
  });

  it('refuses a reservation that stock does not cover', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, { physical: 1 });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 2 }],
      });
      await expectPgError(
        attempt(
          client,
          `INSERT INTO inventory_reservations (store_id, order_item_id, variant_id, quantity)
           VALUES ($1, $2, $3, 2)`,
          [store.id, order.itemIds[0], variant.variantId],
        ),
        '23514',
        'inventory_physical_gte_reserved_check',
      );
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 1, reserved: 0, available: 1 });
    });
  });

  it('lets orderflow_app run the functions for its store, and not see another store', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const otherStore = await createStore(client);
      const actor = await createUser(client);
      const variant = await createVariantWithStock(client, store, { physical: 3 });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 1 }],
      });
      const otherVariant = await createVariantWithStock(client, otherStore, { physical: 3 });
      const foreign = await createOrder(client, otherStore, {
        lines: [{ variantId: otherVariant.variantId, quantity: 1 }],
      });

      await asApp(client, store.id);
      const { rows } = await client.query<{ result: { outcome: string } }>(
        `SELECT record_contact_attempt($1, $2, 'Confirmed', NULL, NULL, NULL, NULL, NULL, NULL, NULL) AS result`,
        [order.orderId, actor],
      );
      expect(rows[0].result.outcome).toBe('ready');
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 3, reserved: 1, available: 2 });

      await expectPgError(
        attempt(
          client,
          `SELECT record_contact_attempt($1, $2, 'Confirmed', NULL, NULL, NULL, NULL, NULL, NULL, NULL)`,
          [foreign.orderId, actor],
        ),
        '23514',
        'order_not_found',
      );
      await expectPgError(
        attempt(client, `SELECT cancel_order($1, $2, 'x', NULL, NULL, NULL)`, [foreign.orderId, actor]),
        '23514',
        'order_not_found',
      );
    });
  });

  it('grants EXECUTE to orderflow_app and not to PUBLIC', async () => {
    await inTransaction(async (client) => {
      for (const fn of FUNCTIONS) {
        const { rows } = await client.query<{ app: boolean; open: boolean }>(
          `SELECT has_function_privilege('orderflow_app', $1, 'EXECUTE') AS app,
                  EXISTS (SELECT 1 FROM aclexplode((SELECT proacl FROM pg_proc WHERE oid = $1::regprocedure))
                           WHERE grantee = 0 AND privilege_type = 'EXECUTE') AS open`,
          [fn],
        );
        expect({ fn, ...rows[0] }).toEqual({ fn, app: true, open: false });
      }
    });
  });
});
