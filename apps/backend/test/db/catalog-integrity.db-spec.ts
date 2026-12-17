import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { asApp, attempt, closePool, expectPgError, inTransaction } from './support/db';
import { createStore, createUser, type TestStore } from './support/factories';

/**
 * Catalog rules the database keeps on its own (specs/003-product-catalog/
 * data-model.md § Changes). Every statement runs as orderflow_app, the role
 * the API uses, with the store set as withTenant sets it.
 */

afterAll(closePool);

async function product(client: PoolClient, store: TestStore, name = 'Tee'): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO products (store_id, name, base_price) VALUES ($1, $2, 100) RETURNING id`,
    [store.id, name],
  );
  return rows[0].id;
}

function variant(
  client: PoolClient,
  store: TestStore,
  productId: string,
  sku: string,
  size: string | null = null,
  color: string | null = null,
) {
  return attempt(
    client,
    `INSERT INTO product_variants (store_id, product_id, sku, size, color) VALUES ($1, $2, $3, $4, $5)`,
    [store.id, productId, sku, size, color],
  );
}

describe('User Story 1: SKUs (Product variant.sku)', () => {
  it.each([
    ['lowercase', 'ts-blk-m'],
    ['padded', ' TS-BLK-M'],
    ['empty', ''],
  ])('refuses a %s SKU', async (_why, sku) => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      const productId = await product(client, store);
      await expectPgError(
        variant(client, store, productId, sku),
        '23514',
        'product_variants_sku_normalized_check',
      );
    });
  });

  it('refuses a SKU already used in the store, archived or not', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      const first = await product(client, store, 'First');
      const second = await product(client, store, 'Second');
      await variant(client, store, first, 'TS-BLK-M');
      await client.query(`UPDATE product_variants SET status = 'Archived' WHERE sku = 'TS-BLK-M'`);
      await expectPgError(
        variant(client, store, second, 'TS-BLK-M'),
        '23505',
        'product_variants_store_id_sku_key',
      );
    });
  });

  it('accepts the same SKU in another store', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      await asApp(client, a.id);
      await variant(client, a, await product(client, a), 'TS-BLK-M');
      await client.query(`SELECT set_config('app.store_id', $1, true)`, [b.id]);
      await expect(variant(client, b, await product(client, b), 'TS-BLK-M')).resolves.toBeUndefined();
    });
  });
});

describe('User Story 1: size and color pairs (Product variant.size, Product variant.color)', () => {
  it('refuses the same pair twice in one product, whatever the case', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      const productId = await product(client, store);
      await variant(client, store, productId, 'A-1', 'M', 'Black');
      await expectPgError(
        variant(client, store, productId, 'A-2', 'm', 'BLACK'),
        '23505',
        'product_variants_pair_uq',
      );
    });
  });

  it('refuses a second variant with no size and no color in one product', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      const productId = await product(client, store);
      await variant(client, store, productId, 'PLAIN-1');
      await expectPgError(variant(client, store, productId, 'PLAIN-2'), '23505', 'product_variants_pair_uq');
    });
  });

  it('accepts the same pair in two products', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      await variant(client, store, await product(client, store, 'One'), 'ONE-M', 'M', 'Black');
      await expect(
        variant(client, store, await product(client, store, 'Two'), 'TWO-M', 'M', 'Black'),
      ).resolves.toBeUndefined();
    });
  });

  it.each([
    ['a padded size', ' M', null],
    ['an empty color', null, ''],
  ])('refuses %s', async (_why, size, color) => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      await expectPgError(
        variant(client, store, await product(client, store), 'X-1', size, color),
        '23514',
        'product_variants_size_color_trimmed_check',
      );
    });
  });
});

describe('User Story 1: every variant gets its stock row (Inventory)', () => {
  it('creates exactly one row, in the default warehouse, at 0 and 0', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      const productId = await product(client, store);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO product_variants (store_id, product_id, sku) VALUES ($1, $2, 'ROW-1') RETURNING id`,
        [store.id, productId],
      );
      const stock = await client.query(
        `SELECT warehouse_id, physical_quantity, reserved_quantity FROM inventory WHERE variant_id = $1`,
        [rows[0].id],
      );
      expect(stock.rows).toEqual([
        { warehouse_id: store.warehouseId, physical_quantity: 0, reserved_quantity: 0 },
      ]);
    });
  });
});

describe('User Story 1: product names (Product.name)', () => {
  it('refuses a blank name', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      await expectPgError(
        attempt(client, `INSERT INTO products (store_id, name, base_price) VALUES ($1, '  ', 1)`, [store.id]),
        '23514',
        'products_name_not_empty_check',
      );
    });
  });
});

describe('User Story 4: photo keys stay under their store (Product photo.storage_key)', () => {
  function photo(client: PoolClient, store: TestStore, productId: string, key: string) {
    return attempt(
      client,
      `INSERT INTO product_images (store_id, product_id, url, storage_key) VALUES ($1, $2, $3, $3)`,
      [store.id, productId, key],
    );
  }

  it('accepts a key under stores/{its store}/', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      const productId = await product(client, store);
      await photo(client, store, productId, `stores/${store.id}/photos/${randomUUID()}.png`);
    });
  });

  it.each([
    ['another store', (other: string) => `stores/${other}/photos/${randomUUID()}.png`],
    ['no store prefix', () => `photos/${randomUUID()}.png`],
  ])('refuses a key under %s', async (_why, key) => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const other = await createStore(client);
      await asApp(client, store.id);
      const productId = await product(client, store);
      await expectPgError(photo(client, store, productId, key(other.id)), '23514', 'product_images_key_in_store_check');
    });
  });
});

describe('User Story 5: category names (Category.name)', () => {
  function category(client: PoolClient, store: TestStore, name: string) {
    return attempt(client, `INSERT INTO categories (store_id, name) VALUES ($1, $2)`, [store.id, name]);
  }

  it('refuses a second category named " shirts " beside "Shirts"', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      await category(client, store, 'Shirts');
      await expectPgError(category(client, store, ' shirts '), '23505', 'categories_name_uq');
    });
  });

  it('refuses an empty name', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      await expectPgError(category(client, store, '   '), '23514', 'categories_name_not_empty_check');
    });
  });
});

describe('User Story 6: a variant with history stays (Product variant)', () => {
  it('refuses deleting a variant that has a stock movement', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const userId = await createUser(client);
      await asApp(client, store.id);
      const productId = await product(client, store);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO product_variants (store_id, product_id, sku) VALUES ($1, $2, 'US6-DB') RETURNING id`,
        [store.id, productId],
      );
      const variantId = rows[0].id;
      await client.query(
        `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
         VALUES ($1, $2, 'Opening', 3, 'Opening balance', $3)`,
        [store.id, variantId, userId],
      );
      // As the API does, the balance row goes first; the movement still holds the variant.
      await client.query('DELETE FROM inventory WHERE variant_id = $1', [variantId]);
      await expectPgError(
        attempt(client, 'DELETE FROM product_variants WHERE id = $1', [variantId]),
        '23503',
      );
    });
  });
});
