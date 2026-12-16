import { attempt, closePool, expectPgError, inTransaction } from './support/db';
import {
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';

/**
 * User Story 3, scenario 6: a status or type outside its set is rejected by
 * the database (FR-016). One row per enum column in data-model.md.
 */

interface Ids {
  storeId: string;
  userId: string;
  variantId: string;
  orderId: string;
  itemId: string;
}

const columns: [
  table: string,
  column: string,
  where: (ids: Ids) => [string, string],
][] = [
  ['stores', 'status', (i) => ['id', i.storeId]],
  ['product_variants', 'status', (i) => ['id', i.variantId]],
  ['orders', 'order_status', (i) => ['id', i.orderId]],
  ['orders', 'source', (i) => ['id', i.orderId]],
  ['orders', 'payment_method', (i) => ['id', i.orderId]],
  ['orders', 'deposit_status', (i) => ['id', i.orderId]],
  ['orders', 'deposit_disposition', (i) => ['id', i.orderId]],
  ['orders', 'collection_status', (i) => ['id', i.orderId]],
  ['order_items', 'line_status', (i) => ['id', i.itemId]],
];

const inserted: [name: string, sql: (ids: Ids) => [string, unknown[]]][] = [
  [
    'inventory_reservations.status',
    (i) => [
      `INSERT INTO inventory_reservations (store_id, order_item_id, variant_id, quantity, status)
       VALUES ($1, $2, $3, 1, 'Bogus')`,
      [i.storeId, i.itemId, i.variantId],
    ],
  ],
  [
    'contact_attempts.result',
    (i) => [
      `INSERT INTO contact_attempts (store_id, order_id, result, created_by) VALUES ($1, $2, 'Bogus', $3)`,
      [i.storeId, i.orderId, i.userId],
    ],
  ],
  [
    'stock_movements.movement_type',
    (i) => [
      `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
       VALUES ($1, $2, 'Bogus', 1, 'x', $3)`,
      [i.storeId, i.variantId, i.userId],
    ],
  ],
  [
    'shipments.status',
    (i) => [
      `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by, status)
       VALUES ($1, $2, 'Bosta', $3, 'InTransit')`,
      [i.storeId, i.orderId, i.userId],
    ],
  ],
  [
    'order_status_history.subject',
    (i) => [
      `INSERT INTO order_status_history (store_id, order_id, subject, subject_id, new_status)
       VALUES ($1, $2, 'Batch', $2, 'Ready')`,
      [i.storeId, i.orderId],
    ],
  ],
];

describe('User Story 3: status values', () => {
  afterAll(closePool);

  async function ids(
    client: Parameters<Parameters<typeof inTransaction>[0]>[0],
  ): Promise<Ids> {
    const store = await createStore(client);
    const userId = await createUser(client);
    const variant = await createVariantWithStock(client, store, {
      physical: 1,
    });
    const order = await createOrder(client, store, {
      lines: [{ variantId: variant.variantId, quantity: 1 }],
    });
    return {
      storeId: store.id,
      userId,
      variantId: variant.variantId,
      orderId: order.orderId,
      itemId: order.itemIds[0],
    };
  }

  it.each(columns)(
    'rejects an unknown value in %s.%s',
    async (table, column, where) => {
      await inTransaction(async (client) => {
        const [key, id] = where(await ids(client));
        await expectPgError(
          attempt(
            client,
            `UPDATE "${table}" SET "${column}" = 'Bogus' WHERE "${key}" = $1`,
            [id],
          ),
          '22P02',
        );
      });
    },
  );

  it.each(inserted)('rejects an unknown value in %s', async (_name, build) => {
    await inTransaction(async (client) => {
      const [sql, params] = build(await ids(client));
      await expectPgError(attempt(client, sql, params), '22P02');
    });
  });
});
