import type { PoolClient } from 'pg';
import { attempt, closePool, expectPgError, inTransaction } from './support/db';
import {
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
  randomPhone,
} from './support/factories';

/**
 * User Story 5: every record belongs to exactly one store (FR-002 to FR-008,
 * constitution II). Links cannot cross stores; uniqueness is per store.
 */

async function twoStores(client: PoolClient) {
  const a = await createStore(client);
  const b = await createStore(client);
  const userId = await createUser(client);
  const variantA = await createVariantWithStock(client, a, { physical: 3 });
  const variantB = await createVariantWithStock(client, b, { physical: 3 });
  const orderA = await createOrder(client, a, {
    lines: [{ variantId: variantA.variantId, quantity: 1 }],
  });
  const orderB = await createOrder(client, b, {
    lines: [{ variantId: variantB.variantId, quantity: 1 }],
  });
  return { a, b, userId, variantA, variantB, orderA, orderB };
}

describe('User Story 5: tenant links', () => {
  afterAll(closePool);

  describe('uniqueness is per store', () => {
    it('accepts the same SKU, phone, and order number in two stores', async () => {
      await inTransaction(async (client) => {
        const a = await createStore(client);
        const b = await createStore(client);
        const phone = randomPhone();
        for (const store of [a, b]) {
          const product = await client.query<{ id: string }>(
            `INSERT INTO products (store_id, name, base_price) VALUES ($1, 'Tee', 100) RETURNING id`,
            [store.id],
          );
          await client.query(
            `INSERT INTO product_variants (store_id, product_id, sku) VALUES ($1, $2, 'TEE-M-BLK')`,
            [store.id, product.rows[0].id],
          );
          await client.query(
            `INSERT INTO customers (store_id, full_name, phone_e164) VALUES ($1, 'Mona', $2)`,
            [store.id, phone],
          );
          await client.query(
            `INSERT INTO orders (store_id, order_number, source, missing_fields, subtotal, shipping_fee, total, balance_due)
             VALUES ($1, 'SAME-2612-0001', 'Phone', ARRAY['lines'], 0, 0, 0, 0)`,
            [store.id],
          );
        }
      });
    });

    it.each([
      [
        'SKU',
        `INSERT INTO product_variants (store_id, product_id, sku) SELECT store_id, product_id, sku FROM product_variants WHERE id = $1`,
        'variant',
      ],
      [
        'phone',
        `INSERT INTO customers (store_id, full_name, phone_e164) SELECT store_id, 'Other', phone_e164 FROM customers WHERE id = $1`,
        'customer',
      ],
      [
        'order number',
        `INSERT INTO orders (store_id, order_number, source, missing_fields, subtotal, shipping_fee, total, balance_due)
         SELECT store_id, order_number, 'Phone', ARRAY['lines'], 0, 0, 0, 0 FROM orders WHERE id = $1`,
        'order',
      ],
    ])('rejects a duplicate %s inside one store', async (_name, sql, kind) => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const variant = await createVariantWithStock(client, store, {
          physical: 1,
        });
        const order = await createOrder(client, store, {
          lines: [{ variantId: variant.variantId, quantity: 1 }],
        });
        const id =
          kind === 'variant'
            ? variant.variantId
            : kind === 'customer'
              ? order.customerId
              : order.orderId;
        await expectPgError(attempt(client, sql, [id]), '23505');
      });
    });
  });

  describe('links cannot cross stores', () => {
    type World = Awaited<ReturnType<typeof twoStores>>;
    it.each<[string, (w: World) => [string, unknown[]]]>([
      [
        'a line of store B on an order of store A',
        (w) => [
          `INSERT INTO order_items (store_id, order_id, variant_id, product_name, sku, catalog_unit_price, unit_price, quantity, line_total)
           VALUES ($1, $2, $3, 'x', 'x', 10, 10, 1, 10)`,
          [w.b.id, w.orderA.orderId, w.variantB.variantId],
        ],
      ],
      [
        'a reservation of store B on a line of store A',
        (w) => [
          `INSERT INTO inventory_reservations (store_id, order_item_id, variant_id, quantity) VALUES ($1, $2, $3, 1)`,
          [w.b.id, w.orderA.itemIds[0], w.variantB.variantId],
        ],
      ],
      [
        'a shipment of store B for an order of store A',
        (w) => [
          `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by) VALUES ($1, $2, 'Bosta', $3)`,
          [w.b.id, w.orderA.orderId, w.userId],
        ],
      ],
      [
        'a history row of store B on an order of store A',
        (w) => [
          `INSERT INTO order_status_history (store_id, order_id, subject, subject_id, new_status) VALUES ($1, $2, 'Order', $2, 'Ready')`,
          [w.b.id, w.orderA.orderId],
        ],
      ],
      [
        'a variant of store B under a product of store A',
        (w) => [
          `INSERT INTO product_variants (store_id, product_id, sku) VALUES ($1, $2, 'CROSS-1')`,
          [w.b.id, w.variantA.productId],
        ],
      ],
      [
        'an inventory row of store B in a warehouse of store A',
        (w) => [
          `INSERT INTO inventory (store_id, variant_id, warehouse_id) VALUES ($1, $2, $3)`,
          [w.b.id, w.variantB.variantId, w.a.warehouseId],
        ],
      ],
      [
        'moving an order of store A to a customer of store B',
        (w) => [
          `UPDATE orders SET customer_id = $2 WHERE id = $1`,
          [w.orderA.orderId, w.orderB.customerId],
        ],
      ],
    ])('rejects %s', async (_name, build) => {
      await inTransaction(async (client) => {
        const [sql, params] = build(await twoStores(client));
        await expectPgError(attempt(client, sql, params), '23503');
      });
    });
  });

  describe('stores', () => {
    it('gives a new store exactly one default warehouse', async () => {
      await inTransaction(async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO stores (name, slug, store_code) VALUES ('Run X', 'runx-wh', 'RUNW') RETURNING id`,
        );
        const warehouses = await client.query(
          'SELECT name, is_default FROM warehouses WHERE store_id = $1',
          [rows[0].id],
        );
        expect(warehouses.rows).toEqual([{ name: 'Main', is_default: true }]);

        await expectPgError(
          attempt(
            client,
            'INSERT INTO warehouses (store_id, is_default) VALUES ($1, true)',
            [rows[0].id],
          ),
          '23505',
          'warehouses_one_default_uq',
        );
        await attempt(
          client,
          `INSERT INTO warehouses (store_id, name) VALUES ($1, 'Overflow')`,
          [rows[0].id],
        );
      });
    });

    it('allows one owner, who cannot be disabled', async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const owner = await createUser(client);
        const other = await createUser(client);
        await client.query(
          'INSERT INTO store_memberships (store_id, user_id, is_owner) VALUES ($1, $2, true)',
          [store.id, owner],
        );

        await expectPgError(
          attempt(
            client,
            'INSERT INTO store_memberships (store_id, user_id, is_owner) VALUES ($1, $2, true)',
            [store.id, other],
          ),
          '23505',
          'store_memberships_one_owner_uq',
        );
        await expectPgError(
          attempt(
            client,
            `UPDATE store_memberships SET status = 'Disabled' WHERE store_id = $1 AND user_id = $2`,
            [store.id, owner],
          ),
          '23514',
          'store_memberships_owner_active_check',
        );
        await attempt(
          client,
          'INSERT INTO store_memberships (store_id, user_id) VALUES ($1, $2)',
          [store.id, other],
        );
        await attempt(
          client,
          `UPDATE store_memberships SET status = 'Disabled' WHERE store_id = $1 AND user_id = $2`,
          [store.id, other],
        );
      });
    });

    it.each([
      [
        'a slug with a space',
        `INSERT INTO stores (name, slug, store_code) VALUES ('x', 'Run X', 'ABCD')`,
        '23514',
      ],
      [
        'a slug with uppercase letters',
        `INSERT INTO stores (name, slug, store_code) VALUES ('x', 'RunX', 'ABCD')`,
        '23514',
      ],
      [
        'a lowercase store code',
        `INSERT INTO stores (name, slug, store_code) VALUES ('x', 'run-x', 'runx')`,
        '23514',
      ],
      [
        'a store code with a digit',
        `INSERT INTO stores (name, slug, store_code) VALUES ('x', 'run-x', 'RUN1')`,
        '23514',
      ],
      [
        'a five-letter store code',
        `INSERT INTO stores (name, slug, store_code) VALUES ('x', 'run-x', 'RUNXX')`,
        '22001',
      ],
      [
        'an uppercase email',
        `INSERT INTO users (email) VALUES ('Mona@Example.test')`,
        '23514',
      ],
    ])('rejects %s', async (_name, sql, code) => {
      await inTransaction(async (client) => {
        await expectPgError(attempt(client, sql), code);
      });
    });

    it.each(['0101234', '01012345678', '+20 10 1234 5678'])(
      'rejects the phone %s',
      async (phone) => {
        await inTransaction(async (client) => {
          const store = await createStore(client);
          await expectPgError(
            attempt(
              client,
              `INSERT INTO customers (store_id, full_name, phone_e164) VALUES ($1, 'x', $2)`,
              [store.id, phone],
            ),
            '23514',
            'customers_phone_e164_check',
          );
        });
      },
    );

    it('keeps the store code and order numbers when the slug changes', async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const variant = await createVariantWithStock(client, store, {
          physical: 1,
        });
        const order = await createOrder(client, store, {
          lines: [{ variantId: variant.variantId, quantity: 1 }],
        });

        await client.query(
          `UPDATE stores SET slug = 'brand-new-name' WHERE id = $1`,
          [store.id],
        );

        const { rows } = await client.query(
          `SELECT s.store_code, o.order_number FROM stores s JOIN orders o ON o.store_id = s.id WHERE o.id = $1`,
          [order.orderId],
        );
        expect(rows[0]).toEqual({
          store_code: store.code,
          order_number: order.orderNumber,
        });
      });
    });
  });

  it('gives every store-scoped table a foreign key to stores and an index on store_id', async () => {
    await inTransaction(async (client) => {
      const { rows } = await client.query<{
        table_name: string;
        has_fk: boolean;
        has_index: boolean;
      }>(`
        SELECT c.relname AS table_name,
               EXISTS (
                 SELECT 1 FROM pg_constraint k
                  WHERE k.conrelid = c.oid AND k.contype = 'f'
                    AND k.confrelid = 'public.stores'::regclass
                    AND k.conkey = ARRAY[a.attnum]
               ) AS has_fk,
               EXISTS (
                 SELECT 1 FROM pg_index i
                  WHERE i.indrelid = c.oid AND i.indkey[0] = a.attnum
               ) AS has_index
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
          JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'store_id'
         WHERE c.relkind = 'r'
         ORDER BY c.relname`);

      // 20 tables from week 1, plus member_invitations (week 2).
      expect(rows.length).toBe(21);
      expect(rows.filter((r) => !r.has_fk || !r.has_index)).toEqual([]);
    });
  });
});
