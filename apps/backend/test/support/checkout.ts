import { randomUUID } from 'node:crypto';
import type { CartQuote, CheckoutInput } from '@orderflow/shared';
import type { Pool } from 'pg';

/**
 * Cart and checkout set-up and inspection (specs/005-storefront-checkout
 * tasks T013). Rows are read as the database owner, so a test sees exactly
 * what was written, whatever RLS would show the API.
 */

export interface Line {
  variantId: string;
  quantity: number;
}

export function quoteBody(lines: Line[]) {
  return { lines };
}

export const CUSTOMER = {
  fullName: 'منى أحمد',
  phone: '01012345678',
  governorate: 'Cairo',
  area: 'مدينة نصر',
  street: '12 شارع مكرم عبيد',
  landmark: 'بجوار البنك',
} as const;

/** A checkout body priced from `quote`, as the browser sends it, with a fresh key. */
export function checkoutBody(
  quote: CartQuote,
  { customer = {}, ...overrides }: Partial<Omit<CheckoutInput, 'customer'>> & { customer?: Partial<CheckoutInput['customer']> } = {},
): CheckoutInput {
  return {
    checkoutKey: randomUUID(),
    lines: quote.lines.map((line) => ({
      variantId: line.variantId,
      quantity: line.quantity,
      unitPrice: line.unitPrice ?? '0.00',
    })),
    shippingFee: quote.shippingFee,
    notes: 'الاتصال بعد الخامسة',
    ...overrides,
    customer: { ...CUSTOMER, ...customer },
  };
}

export interface Counts {
  customers: number;
  orders: number;
  items: number;
  history: number;
  counter: number;
}

/** Everything a storefront order writes in a store, counted (FR-014). */
export async function countRows(db: Pool, storeId: string): Promise<Counts> {
  const { rows } = await db.query<Counts>(
    `SELECT
       (SELECT count(*)::int FROM customers WHERE store_id = $1) AS customers,
       (SELECT count(*)::int FROM orders WHERE store_id = $1) AS orders,
       (SELECT count(*)::int FROM order_items WHERE store_id = $1) AS items,
       (SELECT count(*)::int FROM order_status_history WHERE store_id = $1) AS history,
       (SELECT coalesce(sum(last_value), 0)::int FROM order_counters WHERE store_id = $1) AS counter`,
    [storeId],
  );
  return rows[0];
}

/** Every stock figure and reservation of a store, for "the checkout changed no stock" (FR-007). */
export async function stockSnapshot(db: Pool, storeId: string): Promise<unknown> {
  const { rows } = await db.query(
    `SELECT
       (SELECT json_agg(json_build_array(variant_id, physical_quantity, reserved_quantity) ORDER BY variant_id)
          FROM inventory WHERE store_id = $1) AS inventory,
       (SELECT count(*)::int FROM inventory_reservations WHERE store_id = $1) AS reservations,
       (SELECT count(*)::int FROM stock_movements WHERE store_id = $1) AS movements`,
    [storeId],
  );
  return rows[0];
}

/** data-model.md `orders.shipping_fee` comes from the store's fee; set it directly until week 11. */
export async function setShippingFee(db: Pool, storeId: string, fee: string): Promise<void> {
  await db.query('UPDATE stores SET shipping_fee = $2 WHERE id = $1', [storeId, fee]);
}

/** data-model.md `products.base_price`, changed as the admin would, between a quote and a send. */
export async function setBasePrice(db: Pool, productId: string, price: string): Promise<void> {
  await db.query('UPDATE products SET base_price = $2 WHERE id = $1', [productId, price]);
}
