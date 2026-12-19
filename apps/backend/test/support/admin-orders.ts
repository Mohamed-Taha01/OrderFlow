import { randomUUID } from 'node:crypto';
import type {
  CartQuote,
  CreateManualOrderInput,
  EditOrderInput,
  OrderDetail,
  OrderQuoteRequestInput,
} from '@orderflow/shared';
import type { Pool } from 'pg';
import type TestAgent from 'supertest/lib/agent';
import type { TestApp } from './app';
import { newAgent } from './app';
import { checkoutBody, quoteBody } from './checkout';

/**
 * Admin order set-up and inspection (specs/006-admin-orders tasks T013).
 * Rows are read as the database owner, so a test sees exactly what was
 * written, whatever RLS would show the API.
 */

export const STAFF_CUSTOMER = {
  fullName: 'منى أحمد',
  phone: '01012345678',
  governorate: 'Cairo',
  area: 'مدينة نصر',
  street: '12 شارع مكرم عبيد',
  landmark: null,
} as const;

type CustomerOverrides = Partial<
  Record<keyof typeof STAFF_CUSTOMER, string | null>
>;

/** A complete WhatsApp order body with a fresh creation key. */
export function createBody(
  lines: CreateManualOrderInput['lines'],
  {
    customer = {},
    ...overrides
  }: Partial<Omit<CreateManualOrderInput, 'customer'>> & {
    customer?: CustomerOverrides;
  } = {},
): CreateManualOrderInput {
  return {
    creationKey: randomUUID(),
    source: 'WhatsApp',
    notes: null,
    lines,
    ...overrides,
    customer: { ...STAFF_CUSTOMER, ...customer },
  };
}

export function quoteRequest(
  lines: OrderQuoteRequestInput['lines'],
): OrderQuoteRequestInput {
  return { lines };
}

/** An edit body that sends `order` back as it is, with `changes` applied. */
export function editBody(
  order: OrderDetail,
  changes: Partial<Omit<EditOrderInput, 'customer'>> & {
    customer?: CustomerOverrides;
  } = {},
): EditOrderInput {
  const { customer = {}, ...rest } = changes;
  return {
    expectedUpdatedAt: order.updatedAt,
    notes: order.notes,
    lines: order.lines
      .filter((line) => line.lineStatus === 'Open')
      .map((line) => ({
        id: line.id,
        variantId: line.variantId,
        quantity: line.quantity,
        unitPrice: line.priceReason === null ? null : line.unitPrice,
        priceReason: line.priceReason,
      })),
    ...rest,
    customer: { ...order.customer, ...customer },
  };
}

/** Places a storefront order through the public API, as week 5 does. */
export async function storefrontOrder(
  t: TestApp,
  slug: string,
  lines: { variantId: string; quantity: number }[],
  customer: CustomerOverrides = {},
): Promise<string> {
  const quote = (
    await newAgent(t)
      .post(`/api/public/stores/${slug}/cart`)
      .send(quoteBody(lines))
      .expect(200)
  ).body as CartQuote;
  const response = await newAgent(t)
    .post(`/api/public/stores/${slug}/orders`)
    .send(checkoutBody(quote, { customer: customer as never }))
    .expect(201);
  return response.body.orderNumber as string;
}

/** The order's id from its public number, read as the owner. */
export async function orderIdOf(
  db: Pool,
  storeId: string,
  orderNumber: string,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM orders WHERE store_id = $1 AND order_number = $2',
    [storeId, orderNumber],
  );
  return rows[0].id;
}

/** Fetches an order's detail as `agent`. */
export async function detailOf(
  agent: TestAgent,
  id: string,
): Promise<OrderDetail> {
  return (await agent.get(`/api/admin/orders/${id}`).expect(200))
    .body as OrderDetail;
}

/** Moves an order to `status` as the owner, the way week 7 will (for the freeze checks). */
export async function setStatus(
  db: Pool,
  orderId: string,
  status: string,
): Promise<void> {
  await db.query(
    'UPDATE orders SET order_status = $2::order_status WHERE id = $1',
    [orderId, status],
  );
}

export interface OrderCounts {
  orders: number;
  items: number;
  customers: number;
  history: number;
  denials: number;
  reservations: number;
}

/** What an admin order operation can write in a store, counted. */
export async function countAll(
  db: Pool,
  storeId: string,
): Promise<OrderCounts> {
  const { rows } = await db.query<OrderCounts>(
    `SELECT
       (SELECT count(*)::int FROM orders WHERE store_id = $1) AS orders,
       (SELECT count(*)::int FROM order_items WHERE store_id = $1) AS items,
       (SELECT count(*)::int FROM customers WHERE store_id = $1) AS customers,
       (SELECT count(*)::int FROM order_status_history WHERE store_id = $1) AS history,
       (SELECT count(*)::int FROM permission_denials WHERE store_id = $1) AS denials,
       (SELECT count(*)::int FROM inventory_reservations WHERE store_id = $1) AS reservations`,
    [storeId],
  );
  return rows[0];
}

/** History rows of an order, oldest first, as the owner reads them. */
export async function historyOf(
  db: Pool,
  orderId: string,
): Promise<
  {
    subject: string;
    field: string;
    old_status: string | null;
    new_status: string;
    changed_by: string | null;
    reason: string | null;
  }[]
> {
  const { rows } = await db.query(
    `SELECT subject, field, old_status, new_status, changed_by, reason
       FROM order_status_history WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  );
  return rows;
}

export interface InsertedOrder {
  id: string;
  orderNumber: string;
}

/**
 * An order written directly as the owner, numbered by the store's counter,
 * for list tests that must not depend on the create route. Complete orders
 * get a customer; a draft gets `missing`.
 */
export async function insertOrder(
  db: Pool,
  storeId: string,
  {
    source = 'WhatsApp',
    status = 'AwaitingConfirmation',
    phone = '+201012345678',
    name = 'منى أحمد',
    createdAt = new Date(),
    lines,
    missing = [],
  }: {
    source?: string;
    status?: 'Draft' | 'AwaitingConfirmation';
    phone?: string | null;
    name?: string | null;
    createdAt?: Date;
    lines: { variantId: string; quantity: number }[];
    missing?: string[];
  },
): Promise<InsertedOrder> {
  let customerId: string | null = null;
  if (phone && name) {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO customers (store_id, full_name, phone_e164) VALUES ($1, $2, $3)
       ON CONFLICT (store_id, phone_e164) DO UPDATE SET phone_e164 = EXCLUDED.phone_e164 RETURNING id`,
      [storeId, name, phone],
    );
    customerId = rows[0].id;
  }
  const priced = [];
  for (const line of lines) {
    const { rows } = await db.query<{
      sku: string;
      size: string | null;
      color: string | null;
      name: string;
      price: string;
    }>(
      `SELECT v.sku, v.size, v.color, p.name, COALESCE(v.price_override, p.base_price)::text AS price
         FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1`,
      [line.variantId],
    );
    const cents = Math.round(Number(rows[0].price) * 100) * line.quantity;
    priced.push({ ...line, ...rows[0], cents });
  }
  const subtotal = (
    priced.reduce((sum, line) => sum + line.cents, 0) / 100
  ).toFixed(2);
  const complete = status === 'AwaitingConfirmation';
  const { rows } = await db.query<{ id: string; order_number: string }>(
    `INSERT INTO orders (store_id, order_number, customer_id, source, order_status, missing_fields,
                         subtotal, shipping_fee, total, balance_due,
                         customer_name, customer_phone, governorate, area, street, created_at)
     VALUES ($1, allocate_order_number($1, $13), $2, $3, $4, $5, $6, 0, $6, $6,
             $7, $8, $9, $10, $11, $12)
     RETURNING id, order_number`,
    [
      storeId,
      customerId,
      source,
      status,
      complete ? [] : missing.length > 0 ? missing : ['street'],
      subtotal,
      name,
      phone,
      complete ? 'Cairo' : null,
      complete ? 'مدينة نصر' : null,
      complete ? '1 شارع' : null,
      createdAt,
      createdAt,
    ],
  );
  const order = rows[0];
  // Lines read back by (created_at, id). Separate inserts can share a
  // millisecond on a fast machine, and then the random id would decide;
  // one millisecond apart, the lines keep the order they were given.
  for (const [index, line] of priced.entries()) {
    await db.query(
      `INSERT INTO order_items (store_id, order_id, variant_id, product_name, sku, size, color,
                                catalog_unit_price, unit_price, quantity, line_total, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11)`,
      [
        storeId,
        order.id,
        line.variantId,
        line.name,
        line.sku,
        line.size,
        line.color,
        line.price,
        line.quantity,
        (line.cents / 100).toFixed(2),
        new Date(createdAt.getTime() + index),
      ],
    );
  }
  await db.query(
    `INSERT INTO order_status_history (store_id, order_id, subject, subject_id, field, old_status, new_status)
     VALUES ($1, $2, 'Order', $2, 'status', NULL, $3)`,
    [storeId, order.id, status],
  );
  return { id: order.id, orderNumber: order.order_number };
}

/** A variant's SKU, read as the owner. */
export async function skuOf(db: Pool, variantId: string): Promise<string> {
  const { rows } = await db.query<{ sku: string }>(
    'SELECT sku FROM product_variants WHERE id = $1',
    [variantId],
  );
  return rows[0].sku;
}
