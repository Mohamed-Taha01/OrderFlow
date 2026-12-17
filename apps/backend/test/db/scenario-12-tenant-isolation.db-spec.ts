import type { PoolClient } from 'pg';
import {
  asApp,
  attempt,
  closePool,
  committed,
  expectPgError,
  getPool,
  inTransaction,
} from './support/db';
import { createStore, createUser, randomPhone, type TestStore } from './support/factories';

interface Records {
  categoryId: string;
  customerId: string;
  membershipId: string;
  denialId: string;
  userId: string;
}

/** One record of each kind in `store`, written as the owner (which bypasses RLS). */
async function records(client: PoolClient, store: TestStore): Promise<Records> {
  const userId = await createUser(client);
  const q = async (sql: string, params: unknown[]) =>
    (await client.query<{ id: string }>(sql, params)).rows[0].id;
  return {
    userId,
    // Unique per call: a store's category names are unique (week 3, categories_name_uq).
    categoryId: await q(`INSERT INTO categories (store_id, name) VALUES ($1, $2) RETURNING id`, [
      store.id,
      `Shoes ${userId}`,
    ]),
    customerId: await q(
      `INSERT INTO customers (store_id, full_name, phone_e164) VALUES ($1, 'Customer', $2) RETURNING id`,
      [store.id, randomPhone()],
    ),
    membershipId: await q(
      `INSERT INTO store_memberships (store_id, user_id) VALUES ($1, $2) RETURNING id`,
      [store.id, userId],
    ),
    denialId: await q(
      `INSERT INTO permission_denials (store_id, user_id, permission_key)
       VALUES ($1, $2, 'orders.confirm') RETURNING id`,
      [store.id, userId],
    ),
  };
}

const TABLES = [
  ['categories', 'categoryId'],
  ['customers', 'customerId'],
  ['store_memberships', 'membershipId'],
  ['permission_denials', 'denialId'],
] as const;

/**
 * plan.md §17 scenario 12, database half: with store A set, the application
 * role cannot read, change, or create store B's rows. The API half is in
 * test/scenario-12-tenant-isolation.e2e-spec.ts.
 */
describe('Scenario 12: tenant isolation in the database', () => {
  afterAll(closePool);

  it.each(TABLES)('with A set, B’s %s row is invisible and unchangeable', async (table, key) => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      const own = await records(client, a);
      const other = await records(client, b);
      await asApp(client, a.id);

      const read = await client.query(`SELECT id FROM ${table} WHERE id = ANY($1)`, [
        [own[key], other[key]],
      ]);
      expect(read.rows.map((r) => r.id)).toEqual([own[key]]);

      // Append-only tables refuse UPDATE and DELETE by grant; the rest find nothing.
      if (table !== 'permission_denials') {
        const column = table === 'customers' ? 'full_name' : table === 'categories' ? 'name' : 'status';
        const value = table === 'store_memberships' ? 'Disabled' : 'Changed';
        const updated = await client.query(
          `UPDATE ${table} SET ${column} = $2 WHERE id = $1`,
          [other[key], value],
        );
        expect(updated.rowCount).toBe(0);
      }
      // Of these, only categories may be deleted at all (week-1 grants).
      if (table === 'categories') {
        const deleted = await client.query(`DELETE FROM ${table} WHERE id = $1`, [other[key]]);
        expect(deleted.rowCount).toBe(0);
      }
    });
  });

  it('with A set, inserting a row for B fails', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      const userId = await createUser(client);
      await asApp(client, a.id);

      for (const [sql, params] of [
        [`INSERT INTO categories (store_id, name) VALUES ($1, 'X')`, [b.id]],
        [`INSERT INTO customers (store_id, full_name, phone_e164) VALUES ($1, 'X', $2)`, [b.id, randomPhone()]],
        [`INSERT INTO store_memberships (store_id, user_id) VALUES ($1, $2)`, [b.id, userId]],
        [`INSERT INTO permission_denials (store_id, user_id, permission_key) VALUES ($1, $2, 'orders.confirm')`, [b.id, userId]],
      ] as const) {
        await expectPgError(attempt(client, sql, [...params]), '42501');
      }
    });
  });

  it('with no store set, nothing is visible', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      await records(client, a);
      await asApp(client);
      for (const [table] of TABLES) {
        const { rowCount } = await client.query(`SELECT 1 FROM ${table} WHERE store_id = $1`, [a.id]);
        expect(rowCount).toBe(0);
      }
    });
  });

  it('a member reads their own membership by user, not the store’s other members', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const mine = await records(client, a);
      const theirs = await records(client, a);
      await client.query('SET LOCAL ROLE orderflow_app');
      await client.query(`SELECT set_config('app.user_id', $1, true)`, [mine.userId]);

      const { rows } = await client.query('SELECT id FROM store_memberships WHERE store_id = $1', [a.id]);
      expect(rows.map((r) => r.id)).toEqual([mine.membershipId]);
      expect(theirs.membershipId).not.toBe(mine.membershipId);
    });
  });

  it('two committed transactions on one connection do not carry the store over (FR-023)', async () => {
    const pool = getPool();
    const store = await committed((client) => createStore(client));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await asApp(client, store.id);
      await client.query('COMMIT');

      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE orderflow_app');
      const { rows } = await client.query(
        `SELECT app_store_id() AS store, (SELECT count(*)::int FROM warehouses WHERE store_id = $1) AS seen`,
        [store.id],
      );
      await client.query('COMMIT');
      expect(rows[0]).toEqual({ store: null, seen: 0 });
    } finally {
      client.release();
    }
  });
});

interface CatalogRecords {
  categories: string;
  products: string;
  product_variants: string;
  product_images: string;
  inventory: string;
  stock_movements: string;
}

/** A week-3 catalog in `store`: category, product, variant, its balance row, a photo, and an opening. */
async function catalog(client: PoolClient, store: TestStore): Promise<CatalogRecords> {
  const userId = await createUser(client);
  const q = async (sql: string, params: unknown[]) => (await client.query<{ id: string }>(sql, params)).rows[0].id;
  const categories = await q(`INSERT INTO categories (store_id, name) VALUES ($1, $2) RETURNING id`, [
    store.id,
    `Catalog ${userId}`,
  ]);
  const products = await q(
    `INSERT INTO products (store_id, category_id, name, base_price) VALUES ($1, $2, 'Tee', 100) RETURNING id`,
    [store.id, categories],
  );
  const product_variants = await q(
    `INSERT INTO product_variants (store_id, product_id, sku) VALUES ($1, $2, $3) RETURNING id`,
    [store.id, products, `S12-${userId.slice(0, 8).toUpperCase()}`],
  );
  const key = `stores/${store.id}/photos/${userId}.png`;
  const product_images = await q(
    `INSERT INTO product_images (store_id, product_id, url, storage_key) VALUES ($1, $2, $3, $3) RETURNING id`,
    [store.id, products, key],
  );
  const stock_movements = await q(
    `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
     VALUES ($1, $2, 'Opening', 5, 'Opening balance', $3) RETURNING id`,
    [store.id, product_variants, userId],
  );
  const inventory = await q(`SELECT id FROM inventory WHERE variant_id = $1`, [product_variants]);
  return { categories, products, product_variants, product_images, inventory, stock_movements };
}

/** A harmless change per table, refused or matching nothing on another store's row. */
const CATALOG_UPDATES: Record<keyof CatalogRecords, string> = {
  categories: `UPDATE categories SET description = 'x' WHERE id = $1`,
  products: `UPDATE products SET name = 'Changed' WHERE id = $1`,
  product_variants: `UPDATE product_variants SET status = 'Archived' WHERE id = $1`,
  product_images: `UPDATE product_images SET sort_order = 9 WHERE id = $1`,
  inventory: `UPDATE inventory SET reserved_quantity = 1 WHERE id = $1`,
  stock_movements: `UPDATE stock_movements SET reason = 'x' WHERE id = $1`,
};

describe('Scenario 12: the week-3 catalog and stock tables (FR-033, SC-006)', () => {
  afterAll(closePool);

  it.each(Object.keys(CATALOG_UPDATES) as (keyof CatalogRecords)[])(
    'with A set, B’s %s row is invisible and unchangeable',
    async (table) => {
      await inTransaction(async (client) => {
        const a = await createStore(client);
        const b = await createStore(client);
        const own = await catalog(client, a);
        const other = await catalog(client, b);
        await asApp(client, a.id);

        const read = await client.query(`SELECT id FROM ${table} WHERE id = ANY($1)`, [[own[table], other[table]]]);
        expect(read.rows.map((r) => r.id)).toEqual([own[table]]);

        await client.query('SAVEPOINT change');
        try {
          const updated = await client.query(CATALOG_UPDATES[table], [other[table]]);
          expect(updated.rowCount).toBe(0);
        } catch (error) {
          // Append-only stock_movements refuses UPDATE by grant.
          expect((error as { code?: string }).code).toBe('42501');
        }
        await client.query('ROLLBACK TO SAVEPOINT change');
      });
    },
  );

  it('with A set, writing a row for B, or a movement on B’s variant, fails', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      const other = await catalog(client, b);
      const userId = await createUser(client);
      await asApp(client, a.id);

      await expectPgError(
        attempt(client, `INSERT INTO categories (store_id, name) VALUES ($1, 'X')`, [b.id]),
        '42501',
      );
      await expectPgError(
        attempt(client, `INSERT INTO products (store_id, name, base_price) VALUES ($1, 'X', 1)`, [b.id]),
        '42501',
      );
      await expectPgError(
        attempt(client, `INSERT INTO product_variants (store_id, product_id, sku) VALUES ($1, $2, 'S12-X')`, [
          b.id,
          other.products,
        ]),
        '42501',
      );
      await expectPgError(
        attempt(
          client,
          `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
           VALUES ($1, $2, 'Receipt', 1, 'x', $3)`,
          [b.id, other.product_variants, userId],
        ),
        '42501',
      );
      // Under A's own store id, the (store_id, variant_id) key finds no such variant in A.
      await expectPgError(
        attempt(
          client,
          `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
           VALUES ($1, $2, 'Receipt', 1, 'x', $3)`,
          [a.id, other.product_variants, userId],
        ),
        '23503',
      );
    });
  });
});
