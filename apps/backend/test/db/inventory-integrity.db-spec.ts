import type { PoolClient } from 'pg';
import {
  attempt,
  closePool,
  committed,
  expectPgError,
  getPool,
  inTransaction,
} from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createVariantWithStock,
  type TestStore,
  type TestVariant,
} from './support/factories';

/**
 * User Story 1: stock balances cannot become impossible (FR-009 to FR-011,
 * constitution III and IV). Every write here goes straight to the tables, with
 * no application code, so the database itself is what rejects it (SC-001).
 */

async function reserve(
  client: PoolClient,
  store: TestStore,
  variant: TestVariant,
  itemId: string,
  quantity = 1,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO inventory_reservations (store_id, order_item_id, variant_id, quantity)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [store.id, itemId, variant.variantId, quantity],
  );
  return rows[0].id;
}

describe('User Story 1: inventory integrity', () => {
  afterAll(closePool);

  it('rejects reserving more than the physical quantity', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 5,
        reserved: 5,
      });

      await expectPgError(
        attempt(
          client,
          'UPDATE inventory SET reserved_quantity = 6 WHERE id = $1',
          [variant.inventoryId],
        ),
        '23514',
        'inventory_physical_gte_reserved_check',
      );
      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 5,
        reserved: 5,
        available: 0,
      });
    });
  });

  it('rejects lowering the physical quantity below the reserved quantity', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 2,
        reserved: 2,
      });

      await expectPgError(
        attempt(
          client,
          'UPDATE inventory SET physical_quantity = 1 WHERE id = $1',
          [variant.inventoryId],
        ),
        '23514',
        'inventory_physical_gte_reserved_check',
      );
    });
  });

  it('rejects a negative reserved quantity', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 2,
      });

      await expectPgError(
        attempt(
          client,
          'UPDATE inventory SET reserved_quantity = -1 WHERE id = $1',
          [variant.inventoryId],
        ),
        '23514',
        'inventory_reserved_nonneg_check',
      );
    });
  });

  it('reads available quantity as physical minus reserved', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 7,
        reserved: 3,
      });

      expect(await balance(client, variant.inventoryId)).toEqual({
        physical: 7,
        reserved: 3,
        available: 4,
      });
    });
  });

  it('allows one active reservation per order line', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 5,
      });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 1 }],
      });
      const [itemId] = order.itemIds;

      const first = await reserve(client, store, variant, itemId);
      await expectPgError(
        attempt(
          client,
          `INSERT INTO inventory_reservations (store_id, order_item_id, variant_id, quantity)
           VALUES ($1, $2, $3, 1)`,
          [store.id, itemId, variant.variantId],
        ),
        '23505',
        'inventory_reservations_one_active_uq',
      );

      // A released reservation no longer blocks a new active one.
      await client.query(
        `UPDATE inventory_reservations SET status = 'Released', released_at = now() WHERE id = $1`,
        [first],
      );
      await reserve(client, store, variant, itemId);
    });
  });

  it('rejects a reservation of zero units', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 5,
      });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 1 }],
      });

      await expectPgError(
        attempt(
          client,
          `INSERT INTO inventory_reservations (store_id, order_item_id, variant_id, quantity)
           VALUES ($1, $2, $3, 0)`,
          [store.id, order.itemIds[0], variant.variantId],
        ),
        '23514',
        'inventory_reservations_quantity_positive_check',
      );
    });
  });

  it('requires released_at exactly when the reservation is no longer active', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 5,
      });
      const order = await createOrder(client, store, {
        lines: [{ variantId: variant.variantId, quantity: 1 }],
      });
      const id = await reserve(client, store, variant, order.itemIds[0]);

      await expectPgError(
        attempt(
          client,
          `UPDATE inventory_reservations SET status = 'Released' WHERE id = $1`,
          [id],
        ),
        '23514',
        'inventory_reservations_released_at_check',
      );
      await expectPgError(
        attempt(
          client,
          `UPDATE inventory_reservations SET released_at = now() WHERE id = $1`,
          [id],
        ),
        '23514',
      );
    });
  });

  describe('one-way reservations (constitution IV)', () => {
    async function activeReservation(client: PoolClient) {
      const store = await createStore(client);
      const variant = await createVariantWithStock(client, store, {
        physical: 5,
      });
      const other = await createVariantWithStock(client, store, {
        physical: 5,
      });
      const order = await createOrder(client, store, {
        lines: [
          { variantId: variant.variantId, quantity: 1 },
          { variantId: other.variantId, quantity: 1 },
        ],
      });
      const id = await reserve(client, store, variant, order.itemIds[0]);
      return {
        id,
        otherItemId: order.itemIds[1],
        otherVariantId: other.variantId,
      };
    }

    it.each(['Released', 'Consumed'])(
      'allows Active to %s once',
      async (status) => {
        await inTransaction(async (client) => {
          const { id } = await activeReservation(client);
          await attempt(
            client,
            `UPDATE inventory_reservations SET status = $2, released_at = now() WHERE id = $1`,
            [id, status],
          );
        });
      },
    );

    it.each([
      ['Released back to Active', `status = 'Active', released_at = NULL`],
      ['Released to Consumed', `status = 'Consumed'`],
      [
        'Released again with a new time',
        `released_at = now() + interval '1 minute'`,
      ],
    ])('rejects %s', async (_name, change) => {
      await inTransaction(async (client) => {
        const { id } = await activeReservation(client);
        await client.query(
          `UPDATE inventory_reservations SET status = 'Released', released_at = now() WHERE id = $1`,
          [id],
        );
        await expectPgError(
          attempt(
            client,
            `UPDATE inventory_reservations SET ${change} WHERE id = $1`,
            [id],
          ),
          '23514',
          'inventory_reservations_one_way',
        );
      });
    });

    it.each([
      ['the quantity', `quantity = 2`, () => []],
      [
        'the order line',
        `order_item_id = $2`,
        (r: { otherItemId: string }) => [r.otherItemId],
      ],
      [
        'the variant',
        `variant_id = $2`,
        (r: { otherVariantId: string }) => [r.otherVariantId],
      ],
    ])('rejects changing %s', async (_name, change, extra) => {
      await inTransaction(async (client) => {
        const reservation = await activeReservation(client);
        await expectPgError(
          attempt(
            client,
            `UPDATE inventory_reservations SET ${change} WHERE id = $1`,
            [reservation.id, ...extra(reservation)],
          ),
          '23514',
          'inventory_reservations_one_way',
        );
      });
    });
  });

  it('lets only one of two racing writes take the last unit', async () => {
    const { inventoryId } = await committed(async (client) => {
      const store = await createStore(client);
      return createVariantWithStock(client, store, { physical: 1 });
    });

    const pool = getPool();
    const results = await Promise.allSettled(
      [0, 1].map(async () => {
        const client = await pool.connect();
        try {
          await client.query(
            'UPDATE inventory SET reserved_quantity = reserved_quantity + 1 WHERE id = $1',
            [inventoryId],
          );
        } finally {
          client.release();
        }
      }),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(
      (r) => r.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: '23514' });

    const client = await pool.connect();
    try {
      expect(await balance(client, inventoryId)).toEqual({
        physical: 1,
        reserved: 1,
        available: 0,
      });
    } finally {
      client.release();
    }
  });
});
