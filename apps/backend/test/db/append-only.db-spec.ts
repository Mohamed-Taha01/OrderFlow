import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  asApp,
  attempt,
  closePool,
  expectPgError,
  inTransaction,
} from './support/db';
import {
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';

/**
 * User Story 4: the audit trail cannot be rewritten by the application role
 * (FR-020 to FR-024a, constitution IV, data-model.md § Application role grants).
 * Rows are created as the owner, then each statement runs as orderflow_app.
 */

interface World {
  storeId: string;
  userId: string;
  productId: string;
  variantId: string;
  orderId: string;
  itemId: string;
  customerId: string;
  shipmentId: string;
  reservationId: string;
  movementId: string;
  historyId: string;
  attemptId: string;
  denialId: string;
  imageId: string;
  pickingId: string;
}

async function world(client: PoolClient): Promise<World> {
  const store = await createStore(client);
  const userId = await createUser(client);
  const variant = await createVariantWithStock(client, store, {
    physical: 5,
    reserved: 1,
  });
  const order = await createOrder(client, store, {
    lines: [{ variantId: variant.variantId, quantity: 1 }],
  });
  const [itemId] = order.itemIds;
  const id = async (sql: string, params: unknown[]) =>
    (await client.query<{ id: string }>(sql, params)).rows[0].id;

  return {
    storeId: store.id,
    userId,
    productId: variant.productId,
    variantId: variant.variantId,
    orderId: order.orderId,
    itemId,
    customerId: order.customerId,
    shipmentId: await id(
      `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by)
       VALUES ($1, $2, 'Bosta', $3) RETURNING id`,
      [store.id, order.orderId, userId],
    ),
    reservationId: await id(
      `INSERT INTO inventory_reservations (store_id, order_item_id, variant_id, quantity)
       VALUES ($1, $2, $3, 1) RETURNING id`,
      [store.id, itemId, variant.variantId],
    ),
    movementId: await id(
      `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
       VALUES ($1, $2, 'Opening', 5, 'opening balance', $3) RETURNING id`,
      [store.id, variant.variantId, userId],
    ),
    historyId: await id(
      `INSERT INTO order_status_history (store_id, order_id, subject, subject_id, old_status, new_status, changed_by)
       VALUES ($1, $2, 'Order', $2, 'Draft', 'AwaitingConfirmation', $3) RETURNING id`,
      [store.id, order.orderId, userId],
    ),
    attemptId: await id(
      `INSERT INTO contact_attempts (store_id, order_id, result, created_by)
       VALUES ($1, $2, 'NoAnswer', $3) RETURNING id`,
      [store.id, order.orderId, userId],
    ),
    denialId: await id(
      `INSERT INTO permission_denials (store_id, user_id, permission_key)
       VALUES ($1, $2, 'orders.cancel') RETURNING id`,
      [store.id, userId],
    ),
    pickingId: await id(
      `INSERT INTO picking_records (store_id, order_item_id, expected_quantity, picked_quantity, status, picked_by)
       VALUES ($1, $2, 1, 1, 'Picked', $3) RETURNING id`,
      [store.id, itemId, userId],
    ),
    imageId: await id(
      `INSERT INTO product_images (store_id, product_id, url, storage_key)
       VALUES ($1, $2, 'https://img.test/1.jpg', $3) RETURNING id`,
      [store.id, variant.productId, `stores/${store.id}/photos/${randomUUID()}.jpg`],
    ),
  };
}

type Statement = [name: string, sql: (w: World) => [string, unknown[]]];

const APPEND_ONLY: [table: string, idKey: keyof World, column: string][] = [
  ['stock_movements', 'movementId', 'reason'],
  ['order_status_history', 'historyId', 'reason'],
  ['contact_attempts', 'attemptId', 'notes'],
  ['permission_denials', 'denialId', 'permission_key'],
  // Week 8: a recorded shelf count is evidence (specs/008-ready-list-picking R7).
  ['picking_records', 'pickingId', 'status'],
];

const refused: Statement[] = [
  ...APPEND_ONLY.flatMap(([table, key, column]): Statement[] => [
    [
      `UPDATE ${table}`,
      (w) => [
        // Picking records hold no text: rewrite the count instead.
        table === 'picking_records'
          ? `UPDATE ${table} SET picked_quantity = 0 WHERE id = $1`
          : `UPDATE ${table} SET ${column} = 'rewritten' WHERE id = $1`,
        [w[key]],
      ],
    ],
    [
      `DELETE ${table}`,
      (w) => [`DELETE FROM ${table} WHERE id = $1`, [w[key]]],
    ],
  ]),
  [
    'UPDATE inventory_reservations.quantity',
    (w) => [
      `UPDATE inventory_reservations SET quantity = 2 WHERE id = $1`,
      [w.reservationId],
    ],
  ],
  [
    'DELETE inventory_reservations',
    (w) => [
      `DELETE FROM inventory_reservations WHERE id = $1`,
      [w.reservationId],
    ],
  ],
  ['DELETE orders', (w) => [`DELETE FROM orders WHERE id = $1`, [w.orderId]]],
  [
    'DELETE order_items',
    (w) => [`DELETE FROM order_items WHERE id = $1`, [w.itemId]],
  ],
  [
    'DELETE shipments',
    (w) => [`DELETE FROM shipments WHERE id = $1`, [w.shipmentId]],
  ],
  // Week 10 (specs/010-shipping-tracking data-model.md § Migrations 2): an
  // item never changes and is never deleted.
  [
    'UPDATE shipment_items',
    (w) => [`UPDATE shipment_items SET quantity = quantity WHERE shipment_id = $1`, [w.shipmentId]],
  ],
  [
    'DELETE shipment_items',
    (w) => [`DELETE FROM shipment_items WHERE shipment_id = $1`, [w.shipmentId]],
  ],
  [
    'DELETE customers',
    (w) => [`DELETE FROM customers WHERE id = $1`, [w.customerId]],
  ],
  ['DELETE stores', (w) => [`DELETE FROM stores WHERE id = $1`, [w.storeId]]],
  [
    'UPDATE stores.store_code',
    (w) => [`UPDATE stores SET store_code = 'ZZZZ' WHERE id = $1`, [w.storeId]],
  ],
  [
    'UPDATE orders.order_number',
    (w) => [
      `UPDATE orders SET order_number = 'X-0000-0001' WHERE id = $1`,
      [w.orderId],
    ],
  ],
  [
    'UPDATE orders.id',
    (w) => [
      `UPDATE orders SET id = gen_random_uuid() WHERE id = $1`,
      [w.orderId],
    ],
  ],
  [
    'UPDATE order_items.store_id',
    (w) => [
      `UPDATE order_items SET store_id = store_id WHERE id = $1`,
      [w.itemId],
    ],
  ],
  [
    'UPDATE product_variants.store_id',
    (w) => [
      `UPDATE product_variants SET store_id = store_id WHERE id = $1`,
      [w.variantId],
    ],
  ],
];

const allowed: Statement[] = [
  ...APPEND_ONLY.map(([table]): Statement => [
    `INSERT ${table}`,
    (w) => {
      switch (table) {
        case 'stock_movements':
          return [
            `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
             VALUES ($1, $2, 'Receipt', 3, 'supplier', $3)`,
            [w.storeId, w.variantId, w.userId],
          ];
        case 'order_status_history':
          return [
            `INSERT INTO order_status_history (store_id, order_id, subject, subject_id, new_status)
             VALUES ($1, $2, 'Order', $2, 'Ready')`,
            [w.storeId, w.orderId],
          ];
        case 'picking_records':
          return [
            `INSERT INTO picking_records (store_id, order_item_id, expected_quantity, picked_quantity, status, picked_by)
             VALUES ($1, $2, 1, 0, 'Short', $3)`,
            [w.storeId, w.itemId, w.userId],
          ];
        case 'contact_attempts':
          return [
            `INSERT INTO contact_attempts (store_id, order_id, result, created_by) VALUES ($1, $2, 'Confirmed', $3)`,
            [w.storeId, w.orderId, w.userId],
          ];
        default:
          return [
            `INSERT INTO permission_denials (store_id, user_id, permission_key) VALUES ($1, $2, 'fulfillment.review')`,
            [w.storeId, w.userId],
          ];
      }
    },
  ]),
  [
    'releasing a reservation',
    (w) => [
      `UPDATE inventory_reservations SET status = 'Released', released_at = now() WHERE id = $1`,
      [w.reservationId],
    ],
  ],
  [
    // The store row is not append-only. Week 12 (specs/012-release-candidate
    // R2) revoked UPDATE on slug, currency, and timezone, so the example is
    // the name, which the settings screen edits.
    'changing a store name',
    (w) => [
      `UPDATE stores SET name = 'Renamed ' || substr(id::text, 1, 8) WHERE id = $1`,
      [w.storeId],
    ],
  ],
  [
    'moving an order to Ready',
    (w) => [
      `UPDATE orders SET order_status = 'Ready' WHERE id = $1`,
      [w.orderId],
    ],
  ],
  [
    'deleting a product image',
    (w) => [`DELETE FROM product_images WHERE id = $1`, [w.imageId]],
  ],
];

describe('User Story 4: append-only audit trail', () => {
  afterAll(closePool);

  it.each(refused)('refuses %s', async (_name, build) => {
    await inTransaction(async (client) => {
      const w = await world(client);
      const [sql, params] = build(w);
      await asApp(client, w.storeId);
      await expectPgError(attempt(client, sql, params), '42501');
    });
  });

  it.each(allowed)('allows %s', async (_name, build) => {
    await inTransaction(async (client) => {
      const w = await world(client);
      const [sql, params] = build(w);
      await asApp(client, w.storeId);
      await attempt(client, sql, params);
    });
  });

  it('refuses deleting a variant that an order line references (FR-024)', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 1,
      });
      await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 1 }],
      });
      await client.query('DELETE FROM inventory WHERE id = $1', [
        variant.inventoryId,
      ]);
      await asApp(client, store.id);

      await expectPgError(
        attempt(client, 'DELETE FROM product_variants WHERE id = $1', [
          variant.variantId,
        ]),
        '23503',
      );
    });
  });

  it('lets the application call allocate_order_number', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await asApp(client, store.id);
      const { rows } = await client.query<{ n: string }>(
        'SELECT allocate_order_number($1) AS n',
        [store.id],
      );
      expect(rows[0].n).toMatch(new RegExp(`^${store.code}-\\d{4}-0001$`));
    });
  });

  it('keeps the line snapshot when the catalog changes (FR-023)', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 1,
        price: '250.00',
      });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 1 }],
      });
      await asApp(client, store.id);

      await client.query(
        `UPDATE products SET name = 'Renamed product' WHERE id = $1`,
        [variant.productId],
      );
      await client.query(
        `UPDATE product_variants SET price_override = 199.00, size = 'XL' WHERE id = $1`,
        [variant.variantId],
      );

      const { rows } = await client.query(
        `SELECT product_name, sku, size, color, unit_price::text, catalog_unit_price::text
           FROM order_items WHERE id = $1`,
        [order.itemIds[0]],
      );
      expect(rows[0]).toEqual({
        product_name: `Product ${variant.sku}`,
        sku: variant.sku,
        size: 'M',
        color: 'Black',
        unit_price: '250.00',
        catalog_unit_price: '250.00',
      });
    });
  });
});
