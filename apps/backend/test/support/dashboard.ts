import type { Pool } from 'pg';
import type { OrderQueue } from '@orderflow/shared';
import { insertOrder, setStatus } from './admin-orders';
import { createProduct } from './storefront';

/**
 * specs/011-daily-dashboard: a store with an order in every state the
 * dashboard reads, written directly as the owner role (the actions that
 * reach these states are tested in their own weeks). Returns the counts
 * plan.md §13.2 expects at threshold 3.
 */
export async function seedDashboardStore(
  db: Pool,
  storeId: string,
  userId: string,
): Promise<{ queues: Record<OrderQueue, number>; lowStock: number }> {
  // Low stock at threshold 3: 0, 2, and 3 available are low; 4 is not; a
  // variant with no stock row counts as 0; an archived one never counts.
  const stocked = await createProduct(db, storeId, {
    variants: [
      { size: 'S', physical: 0 },
      { size: 'M', physical: 5, reserved: 3 },
      { size: 'L', physical: 3 },
      { size: 'XL', physical: 4 },
      { size: 'XXL', physical: 20 },
    ],
  });
  const bare = await createProduct(db, storeId, { variants: [{ size: 'M', physical: 0 }] });
  await db.query('DELETE FROM inventory WHERE variant_id = $1', [bare.variantIds[0]]);
  await createProduct(db, storeId, { variants: [{ size: 'M', status: 'Archived', physical: 0 }] });
  await createProduct(db, storeId, { status: 'Archived', variants: [{ size: 'M', physical: 1 }] });

  const plenty = stocked.variantIds[4];
  const order = (lines = 1) =>
    insertOrder(db, storeId, {
      lines: Array.from({ length: lines }, () => ({ variantId: plenty, quantity: 1 })),
    });

  // Awaiting confirmation: 2. A draft is never counted.
  await order();
  await order();
  await insertOrder(db, storeId, { status: 'Draft', lines: [{ variantId: plenty, quantity: 1 }] });

  // Awaiting deposit: 1.
  const deposit = await order();
  await db.query(
    `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'AwaitingTransfer',
                       deposit_amount = 10, deposit_channel = 'InstaPay' WHERE id = $1`,
    [deposit.id],
  );

  // Ready: 3.
  for (let i = 0; i < 3; i += 1) await setStatus(db, (await order()).id, 'Ready');

  // In fulfillment: 3. One holds two lines (on hold once); one has shipped
  // a line and still has one open (partially shipped stays here).
  const held = await order(3);
  await setStatus(db, held.id, 'InFulfillment');
  await db.query(
    `UPDATE order_items SET line_status = 'Held'
      WHERE id IN (SELECT id FROM order_items WHERE order_id = $1 ORDER BY created_at LIMIT 2)`,
    [held.id],
  );
  await setStatus(db, (await order()).id, 'InFulfillment');
  const partial = await order(2);
  await setStatus(db, partial.id, 'InFulfillment');
  const shippedLine = await firstLine(db, partial.id);
  await db.query(`UPDATE order_items SET line_status = 'Shipped' WHERE id = $1`, [shippedLine]);
  await shipment(db, storeId, partial.id, shippedLine, userId, 'HandedOver');

  // Out for delivery: 1, with a failed shipment.
  const failed = await order();
  await setStatus(db, failed.id, 'OutForDelivery');
  const failedLine = await firstLine(db, failed.id);
  await db.query(`UPDATE order_items SET line_status = 'Shipped' WHERE id = $1`, [failedLine]);
  await shipment(db, storeId, failed.id, failedLine, userId, 'Failed');

  // Closed: never counted.
  await setStatus(db, (await order()).id, 'Delivered');
  await setStatus(db, (await order()).id, 'Cancelled');

  return {
    queues: {
      awaiting_confirmation: 2,
      awaiting_deposit: 1,
      ready: 3,
      in_fulfillment: 3,
      on_hold: 1,
      out_for_delivery: 1,
    },
    lowStock: 4,
  };
}

async function firstLine(db: Pool, orderId: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM order_items WHERE order_id = $1 ORDER BY created_at, id LIMIT 1',
    [orderId],
  );
  return rows[0].id;
}

async function shipment(
  db: Pool,
  storeId: string,
  orderId: string,
  orderItemId: string,
  userId: string,
  status: 'HandedOver' | 'Failed',
): Promise<void> {
  const failed = status === 'Failed';
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO shipments (store_id, order_id, shipping_company, status, handed_over_by,
                            status_updated_by, status_updated_at)
     VALUES ($1, $2, 'بوسطة', $3, $4, $5, $6) RETURNING id`,
    [storeId, orderId, status, userId, failed ? userId : null, failed ? new Date() : null],
  );
  await db.query(
    `INSERT INTO shipment_items (store_id, shipment_id, order_item_id, quantity)
     SELECT $1, $2, i.id, i.quantity FROM order_items i WHERE i.id = $3`,
    [storeId, rows[0].id, orderItemId],
  );
}
