import type { Pool } from 'pg';

/**
 * Storefront set-up as the database owner (specs/004-storefront tasks T009).
 * Rows are written directly so a test controls exact statuses, prices,
 * creation times, and stock, including a reserved quantity, which nothing in
 * the API writes before week 7 (research.md R5). The variant's stock row
 * comes from the week-3 `product_variants_inventory_row` trigger; this only
 * sets its quantities.
 */

let seq = 0;
const next = () => {
  seq += 1;
  return `${Date.now().toString(36)}${seq}`.toUpperCase();
};

export interface VariantSpec {
  size?: string | null;
  color?: string | null;
  price?: string | null;
  status?: 'Published' | 'Archived';
  physical?: number;
  reserved?: number;
}

export interface ProductSpec {
  name?: string;
  description?: string | null;
  basePrice?: string;
  status?: 'Published' | 'Archived';
  categoryId?: string | null;
  /** Creation time, for the newest-first order. */
  createdAt?: Date;
  variants?: VariantSpec[];
}

export interface CreatedProduct {
  id: string;
  variantIds: string[];
}

export async function createCategory(
  db: Pool,
  storeId: string,
  { name = `Category ${next()}`, status = 'Active', sortOrder = 0 }: { name?: string; status?: 'Active' | 'Hidden'; sortOrder?: number } = {},
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO categories (store_id, name, status, sort_order) VALUES ($1, $2, $3, $4) RETURNING id`,
    [storeId, name, status, sortOrder],
  );
  return rows[0].id;
}

export async function createProduct(db: Pool, storeId: string, spec: ProductSpec = {}): Promise<CreatedProduct> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO products (store_id, category_id, name, description, base_price, status, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      storeId,
      spec.categoryId ?? null,
      spec.name ?? `Product ${next()}`,
      spec.description ?? null,
      spec.basePrice ?? '250.00',
      spec.status ?? 'Published',
      spec.createdAt ?? new Date(),
    ],
  );
  const id = rows[0].id;
  const variantIds: string[] = [];
  for (const [index, variant] of (spec.variants ?? [{}]).entries()) {
    variantIds.push(await addVariant(db, storeId, id, variant, index));
  }
  return { id, variantIds };
}

export async function addVariant(
  db: Pool,
  storeId: string,
  productId: string,
  spec: VariantSpec = {},
  index = 0,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO product_variants (store_id, product_id, sku, size, color, price_override, status, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8)) RETURNING id`,
    [
      storeId,
      productId,
      `SF-${next()}`,
      spec.size === undefined ? 'M' : spec.size,
      spec.color === undefined ? 'Black' : spec.color,
      spec.price ?? null,
      spec.status ?? 'Published',
      index,
    ],
  );
  await setStock(db, rows[0].id, spec.physical ?? 10, spec.reserved ?? 0);
  return rows[0].id;
}

/** data-model.md `inventory.physical_quantity` and `inventory.reserved_quantity`, written directly. */
export async function setStock(db: Pool, variantId: string, physical: number, reserved = 0): Promise<void> {
  const result = await db.query(
    `UPDATE inventory SET physical_quantity = $2, reserved_quantity = $3 WHERE variant_id = $1`,
    [variantId, physical, reserved],
  );
  if (result.rowCount !== 1) throw new Error(`No stock row for variant ${variantId}.`);
}

/** A photo row; its key carries the store's prefix, as the week-3 CHECK requires. */
export async function addImage(
  db: Pool,
  storeId: string,
  productId: string,
  { color = null, sortOrder = 0 }: { color?: string | null; sortOrder?: number } = {},
): Promise<{ id: string; url: string }> {
  const key = `stores/${storeId}/photos/${next().toLowerCase()}.webp`;
  const url = `http://photos.test/${key}`;
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO product_images (store_id, product_id, color, url, storage_key, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [storeId, productId, color, url, key, sortOrder],
  );
  return { id: rows[0].id, url };
}

/** Every key anywhere in a JSON body, for "never exposed" checks (FR-024). */
export function allKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) allKeys(item, keys);
  } else if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      keys.add(key);
      allKeys(inner, keys);
    }
  }
  return keys;
}

export const NEVER_EXPOSED = ['physical', 'reserved', 'physicalQuantity', 'reservedQuantity', 'sku', 'status', 'storageKey', 'storeId', 'lowStockThreshold', 'available'];
