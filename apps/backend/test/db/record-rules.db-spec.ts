import type { PoolClient } from 'pg';
import { attempt, closePool, expectPgError, inTransaction } from './support/db';
import {
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';

/**
 * Money, quantity, and shape rules shared by every story (FR-025, FR-026,
 * data-model.md). Each rule is shown rejecting one write and accepting one.
 */

interface Fixture {
  storeId: string;
  userId: string;
  productId: string;
  variantId: string;
  orderId: string;
  itemId: string;
  shipmentId: string;
  shipmentItemId: string;
  pickingId: string;
  discrepancyId: string;
}

async function fixture(client: PoolClient): Promise<Fixture> {
  const store = await createStore(client);
  const userId = await createUser(client);
  const variant = await createVariantWithStock(client, store, { physical: 5 });
  const order = await createOrder(client, store, {
    lines: [{ variantId: variant.variantId, quantity: 2 }],
    shippingFee: '50.00',
  });
  const [itemId] = order.itemIds;

  const shipment = await client.query<{ id: string }>(
    `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by)
     VALUES ($1, $2, 'Bosta', $3) RETURNING id`,
    [store.id, order.orderId, userId],
  );
  const shipmentItem = await client.query<{ id: string }>(
    `INSERT INTO shipment_items (store_id, shipment_id, order_item_id, quantity)
     VALUES ($1, $2, $3, 1) RETURNING id`,
    [store.id, shipment.rows[0].id, itemId],
  );
  const picking = await client.query<{ id: string }>(
    `INSERT INTO picking_records (store_id, order_item_id, expected_quantity, picked_quantity, status, picked_by)
     VALUES ($1, $2, 2, 2, 'Picked', $3) RETURNING id`,
    [store.id, itemId, userId],
  );
  const discrepancy = await client.query<{ id: string }>(
    `INSERT INTO stock_discrepancies (store_id, order_item_id, variant_id, expected_quantity, actual_quantity, reason, reported_by)
     VALUES ($1, $2, $3, 2, 1, 'shelf short', $4) RETURNING id`,
    [store.id, itemId, variant.variantId, userId],
  );

  return {
    storeId: store.id,
    userId,
    productId: variant.productId,
    variantId: variant.variantId,
    orderId: order.orderId,
    itemId,
    shipmentId: shipment.rows[0].id,
    shipmentItemId: shipmentItem.rows[0].id,
    pickingId: picking.rows[0].id,
    discrepancyId: discrepancy.rows[0].id,
  };
}

type Case = [name: string, sql: (f: Fixture) => [string, unknown[]]];

const rejected: Case[] = [
  [
    'store name is empty',
    (f) => [`UPDATE stores SET name = '' WHERE id = $1`, [f.storeId]],
  ],
  [
    'store shipping fee is negative',
    (f) => [`UPDATE stores SET shipping_fee = -1 WHERE id = $1`, [f.storeId]],
  ],
  [
    'store low-stock threshold is negative',
    (f) => [
      `UPDATE stores SET low_stock_threshold = -1 WHERE id = $1`,
      [f.storeId],
    ],
  ],
  [
    'store language is not ar or en',
    (f) => [
      `UPDATE stores SET default_language = 'fr' WHERE id = $1`,
      [f.storeId],
    ],
  ],
  [
    'product base price is negative',
    (f) => [`UPDATE products SET base_price = -1 WHERE id = $1`, [f.productId]],
  ],
  [
    'variant price override is negative',
    (f) => [
      `UPDATE product_variants SET price_override = -1 WHERE id = $1`,
      [f.variantId],
    ],
  ],
  [
    'stock movement quantity is zero',
    (f) => [
      `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
       VALUES ($1, $2, 'Adjustment', 0, 'count', $3)`,
      [f.storeId, f.variantId, f.userId],
    ],
  ],
  [
    'order subtotal is negative',
    (f) => [
      `UPDATE orders SET subtotal = -50, shipping_fee = 50, total = 0, balance_due = 0 WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'order balance due is negative',
    (f) => [`UPDATE orders SET balance_due = -1 WHERE id = $1`, [f.orderId]],
  ],
  [
    'order total is not subtotal plus shipping fee',
    (f) => [`UPDATE orders SET total = total + 1 WHERE id = $1`, [f.orderId]],
  ],
  [
    'requested deposit is zero',
    (f) => [
      `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'AwaitingTransfer', deposit_amount = 0 WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'requested deposit is above the total',
    (f) => [
      `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'AwaitingTransfer', deposit_amount = total + 1 WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'payment method says Cod while a deposit is requested',
    (f) => [
      `UPDATE orders SET deposit_status = 'AwaitingTransfer', deposit_amount = 10 WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'payment method says CodWithDeposit with no deposit',
    (f) => [
      `UPDATE orders SET payment_method = 'CodWithDeposit' WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'non-draft order has no street',
    (f) => [`UPDATE orders SET street = NULL WHERE id = $1`, [f.orderId]],
  ],
  [
    'non-draft order has no customer',
    (f) => [`UPDATE orders SET customer_id = NULL WHERE id = $1`, [f.orderId]],
  ],
  [
    'line catalog price is negative',
    (f) => [
      `UPDATE order_items SET catalog_unit_price = -1 WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'line price differs from catalog without a reason',
    (f) => [
      `UPDATE order_items SET unit_price = 90, line_total = 180 WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'line quantity is zero',
    (f) => [
      `UPDATE order_items SET quantity = 0, line_total = 0 WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'line total is not unit price times quantity',
    (f) => [
      `UPDATE order_items SET line_total = line_total + 1 WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'line is packed before it is reviewed',
    (f) => [
      `UPDATE order_items SET packed_by = $2, packed_at = now() WHERE id = $1`,
      [f.itemId, f.userId],
    ],
  ],
  [
    'picking expects no units',
    (f) => [
      `UPDATE picking_records SET expected_quantity = 0 WHERE id = $1`,
      [f.pickingId],
    ],
  ],
  [
    'picking picked a negative count',
    (f) => [
      `UPDATE picking_records SET picked_quantity = -1 WHERE id = $1`,
      [f.pickingId],
    ],
  ],
  [
    'discrepancy expected quantity is negative',
    (f) => [
      `UPDATE stock_discrepancies SET expected_quantity = -1 WHERE id = $1`,
      [f.discrepancyId],
    ],
  ],
  [
    'discrepancy actual quantity is negative',
    (f) => [
      `UPDATE stock_discrepancies SET actual_quantity = -1 WHERE id = $1`,
      [f.discrepancyId],
    ],
  ],
  [
    'discrepancy is resolved with no resolution',
    (f) => [
      `UPDATE stock_discrepancies SET status = 'Resolved' WHERE id = $1`,
      [f.discrepancyId],
    ],
  ],
  [
    'discrepancy has a resolution while still open',
    (f) => [
      `UPDATE stock_discrepancies SET resolution = 'Adjusted' WHERE id = $1`,
      [f.discrepancyId],
    ],
  ],
  [
    'shipment agreement is half recorded',
    (f) => [
      `UPDATE shipments SET customer_agreed_by = $2 WHERE id = $1`,
      [f.shipmentId, f.userId],
    ],
  ],
  [
    'shipment item quantity is zero',
    (f) => [
      `UPDATE shipment_items SET quantity = 0 WHERE id = $1`,
      [f.shipmentItemId],
    ],
  ],
];

const accepted: Case[] = [
  [
    'a free shipping fee',
    (f) => [`UPDATE stores SET shipping_fee = 0 WHERE id = $1`, [f.storeId]],
  ],
  [
    'English as the store language',
    (f) => [
      `UPDATE stores SET default_language = 'en' WHERE id = $1`,
      [f.storeId],
    ],
  ],
  [
    'a negative stock movement',
    (f) => [
      `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
       VALUES ($1, $2, 'Adjustment', -1, 'count', $3)`,
      [f.storeId, f.variantId, f.userId],
    ],
  ],
  [
    'a deposit equal to the total',
    (f) => [
      `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'AwaitingTransfer', deposit_amount = total WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'a draft with no street and no customer',
    (f) => [
      `UPDATE orders SET order_status = 'Draft', street = NULL, customer_id = NULL WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'a manual price with a reason',
    (f) => [
      `UPDATE order_items SET unit_price = 90, line_total = 180, price_override_reason = 'loyal customer' WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'packing after review',
    (f) => [
      `UPDATE order_items SET reviewed_by = $2, reviewed_at = now(), packed_by = $2, packed_at = now() WHERE id = $1`,
      [f.itemId, f.userId],
    ],
  ],
  [
    'a resolved discrepancy with its resolution',
    (f) => [
      `UPDATE stock_discrepancies SET status = 'Resolved', resolution = 'Adjusted', resolved_by = $2, resolved_at = now() WHERE id = $1`,
      [f.discrepancyId, f.userId],
    ],
  ],
  [
    'a fully recorded shipment agreement',
    (f) => [
      `UPDATE shipments SET customer_agreed_by = $2, customer_agreed_at = now(), customer_agreement_note = 'ok by phone' WHERE id = $1`,
      [f.shipmentId, f.userId],
    ],
  ],
];

describe('record rules', () => {
  afterAll(closePool);

  it.each(rejected)('rejects: %s', async (_name, build) => {
    await inTransaction(async (client) => {
      const [sql, params] = build(await fixture(client));
      await expectPgError(attempt(client, sql, params), '23514');
    });
  });

  it.each(accepted)('accepts: %s', async (_name, build) => {
    await inTransaction(async (client) => {
      const [sql, params] = build(await fixture(client));
      await attempt(client, sql, params);
    });
  });
});
