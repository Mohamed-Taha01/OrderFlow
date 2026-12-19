import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function randomCode(): string {
  return Array.from({ length: 4 }, () => LETTERS[randomInt(26)]).join('');
}

function randomDigits(length: number): string {
  return Array.from({ length }, () => randomInt(10)).join('');
}

export function randomPhone(): string {
  return `+2010${randomDigits(8)}`;
}

async function one<T>(
  client: PoolClient,
  sql: string,
  params: unknown[],
): Promise<T> {
  const { rows } = await client.query(sql, params);
  return rows[0] as T;
}

export async function createUser(client: PoolClient): Promise<string> {
  const { id } = await one<{ id: string }>(
    client,
    'INSERT INTO users (email) VALUES ($1) RETURNING id',
    [`user-${randomDigits(10)}@example.test`],
  );
  return id;
}

export interface TestStore {
  id: string;
  code: string;
  slug: string;
  warehouseId: string;
}

export async function createStore(
  client: PoolClient,
  options: { code?: string; slug?: string } = {},
): Promise<TestStore> {
  for (let tries = 0; ; tries += 1) {
    const code = options.code ?? randomCode();
    const slug =
      options.slug ?? `store-${code.toLowerCase()}-${randomDigits(6)}`;
    try {
      await client.query('SAVEPOINT create_store');
      const { id } = await one<{ id: string }>(
        client,
        'INSERT INTO stores (name, slug, store_code) VALUES ($1, $2, $3) RETURNING id',
        [`Store ${code}`, slug, code],
      );
      await client.query('RELEASE SAVEPOINT create_store');
      // The stores_default_warehouse trigger creates it with the store.
      const warehouse = await one<{ id: string }>(
        client,
        'SELECT id FROM warehouses WHERE store_id = $1 AND is_default',
        [id],
      );
      return { id, code, slug, warehouseId: warehouse.id };
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT create_store');
      const retryable =
        (error as { code?: string }).code === '23505' &&
        !options.code &&
        tries < 5;
      if (!retryable) throw error;
    }
  }
}

export interface TestVariant {
  productId: string;
  variantId: string;
  inventoryId: string;
  sku: string;
}

export async function createVariantWithStock(
  client: PoolClient,
  store: TestStore,
  options: { physical?: number; reserved?: number; price?: string } = {},
): Promise<TestVariant> {
  const sku = `SKU-${randomDigits(10)}`;
  const product = await one<{ id: string }>(
    client,
    `INSERT INTO products (store_id, name, base_price)
     VALUES ($1, $2, $3) RETURNING id`,
    [store.id, `Product ${sku}`, options.price ?? '100.00'],
  );
  const variant = await one<{ id: string }>(
    client,
    `INSERT INTO product_variants (store_id, product_id, sku, size, color)
     VALUES ($1, $2, $3, 'M', 'Black') RETURNING id`,
    [store.id, product.id, sku],
  );
  // The variant's inventory row comes from the product_variants_inventory_row
  // trigger (week 3, research.md R4). Set-up writes the balance directly: the
  // owner role may, and later scenarios need exact physical and reserved
  // quantities without a ledger behind them.
  const inventory = await one<{ id: string }>(
    client,
    `UPDATE inventory SET physical_quantity = $3, reserved_quantity = $4
      WHERE variant_id = $1 AND warehouse_id = $2 RETURNING id`,
    [variant.id, store.warehouseId, options.physical ?? 0, options.reserved ?? 0],
  );
  return {
    productId: product.id,
    variantId: variant.id,
    inventoryId: inventory.id,
    sku,
  };
}

export interface TestLine {
  variantId: string;
  quantity: number;
  unitPrice?: string;
}

export interface TestOrder {
  orderId: string;
  orderNumber: string;
  customerId: string;
  itemIds: string[];
  total: string;
}

/**
 * Inserts a complete order with its lines, then moves it to `status`. Totals
 * are computed here so the record rules hold; the shipping fee is zero unless
 * given.
 */
export async function createOrder(
  client: PoolClient,
  store: TestStore,
  options: {
    lines: TestLine[];
    status?: string;
    shippingFee?: string;
    orderNumber?: string;
  },
): Promise<TestOrder> {
  const phone = randomPhone();
  const customer = await one<{ id: string }>(
    client,
    'INSERT INTO customers (store_id, full_name, phone_e164) VALUES ($1, $2, $3) RETURNING id',
    [store.id, 'Test Customer', phone],
  );

  const priced = await Promise.all(
    options.lines.map(async (line) => {
      const variant = await one<{
        sku: string;
        size: string | null;
        color: string | null;
        name: string;
        price: string;
      }>(
        client,
        `SELECT v.sku, v.size, v.color, p.name,
                COALESCE(v.price_override, p.base_price)::text AS price
           FROM product_variants v JOIN products p ON p.id = v.product_id
          WHERE v.id = $1`,
        [line.variantId],
      );
      const unitPrice = line.unitPrice ?? variant.price;
      const cents = Math.round(Number(unitPrice) * 100) * line.quantity;
      return {
        ...line,
        ...variant,
        unitPrice,
        lineTotal: (cents / 100).toFixed(2),
        cents,
      };
    }),
  );

  const subtotalCents = priced.reduce((sum, line) => sum + line.cents, 0);
  const shippingCents = Math.round(Number(options.shippingFee ?? '0') * 100);
  const subtotal = (subtotalCents / 100).toFixed(2);
  const shippingFee = (shippingCents / 100).toFixed(2);
  const total = ((subtotalCents + shippingCents) / 100).toFixed(2);
  const orderNumber =
    options.orderNumber ?? `${store.code}-TEST-${randomDigits(8)}`;

  const order = await one<{ id: string }>(
    client,
    `INSERT INTO orders (
       store_id, order_number, customer_id, source, order_status,
       subtotal, shipping_fee, total, balance_due,
       customer_name, customer_phone, governorate, area, street)
     VALUES ($1, $2, $3, 'WhatsApp', $4, $5, $6, $7, $7,
             'Test Customer', $8, 'Cairo', 'Nasr City', '1 Test Street')
     RETURNING id`,
    [
      store.id,
      orderNumber,
      customer.id,
      'AwaitingConfirmation',
      subtotal,
      shippingFee,
      total,
      phone,
    ],
  );

  // Lines are read back by (created_at, id). Inside one test transaction now()
  // does not move, so each line is a millisecond after the one before: they
  // come back in the order given.
  const itemIds: string[] = [];
  for (const [position, line] of priced.entries()) {
    const item = await one<{ id: string }>(
      client,
      `INSERT INTO order_items (
         store_id, order_id, variant_id, product_name, sku, size, color,
         catalog_unit_price, unit_price, quantity, line_total, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10,
               now() + make_interval(secs => $11::int / 1000.0))
       RETURNING id`,
      [
        store.id,
        order.id,
        line.variantId,
        line.name,
        line.sku,
        line.size,
        line.color,
        line.unitPrice,
        line.quantity,
        line.lineTotal,
        position,
      ],
    );
    itemIds.push(item.id);
  }

  // Lines go in while the order awaits confirmation, as in the real flow:
  // order_items_frozen refuses a line on a later order (specs/006-admin-orders R5).
  // A draft must list something missing (orders_draft_has_missing_check).
  const status = options.status ?? 'AwaitingConfirmation';
  if (status !== 'AwaitingConfirmation') {
    await client.query(
      `UPDATE orders
          SET order_status = $2::order_status,
              missing_fields = CASE WHEN $2 = 'Draft' THEN ARRAY['street'] ELSE missing_fields END
        WHERE id = $1`,
      [order.id, status],
    );
  }

  return {
    orderId: order.id,
    orderNumber,
    customerId: customer.id,
    itemIds,
    total,
  };
}

/** Reads one inventory balance. */
export async function balance(
  client: PoolClient,
  inventoryId: string,
): Promise<{ physical: number; reserved: number; available: number }> {
  return one(
    client,
    `SELECT physical_quantity AS physical, reserved_quantity AS reserved,
            physical_quantity - reserved_quantity AS available
       FROM inventory WHERE id = $1`,
    [inventoryId],
  );
}
