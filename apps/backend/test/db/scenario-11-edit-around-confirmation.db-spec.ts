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
  type TestStore,
} from './support/factories';
import { confirmOrder, packLine, recordPick, reviewLine, startPreparation } from './support/operations';

/**
 * plan.md §17 scenario 11 (specs/006-admin-orders FR-040, research.md R5):
 * an order may be corrected before confirmation; after `Ready`, its
 * customer, address, and line contents are frozen by the database itself.
 * Line status, review, and packing stay writable for weeks 7–10. Run as the
 * application role, so the triggers are what is tested.
 */

async function orderIn(client: PoolClient, store: TestStore, status: string) {
  const variant = await createVariantWithStock(client, store, { physical: 10 });
  const order = await createOrder(client, store, {
    lines: [
      { variantId: variant.variantId, quantity: 3 },
      { variantId: variant.variantId, quantity: 1, unitPrice: '1.00' },
    ],
    status,
  });
  return { ...order, variantId: variant.variantId };
}

const LOCKED: [string, string][] = [
  [
    'the address',
    `UPDATE orders SET street = 'شارع آخر', governorate = 'Giza' WHERE id = $1`,
  ],
  [
    'the customer',
    `UPDATE orders SET customer_name = 'اسم آخر', customer_phone = '+201099999999' WHERE id = $1`,
  ],
  ['the customer link', `UPDATE orders SET customer_id = NULL WHERE id = $1`],
];

const LOCKED_LINE: [string, string][] = [
  ['a quantity', `UPDATE order_items SET quantity = 5 WHERE id = $1`],
  [
    'a unit price',
    `UPDATE order_items SET unit_price = 1, price_override_reason = 'x' WHERE id = $1`,
  ],
];

describe('Scenario 11: editing around confirmation', () => {
  afterAll(closePool);

  it('lets an order awaiting confirmation change its phone and address, and cancel a line', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store, 'AwaitingConfirmation');
      await asApp(client, store.id);
      await attempt(
        client,
        `UPDATE orders SET customer_phone = '+201011112222', street = 'شارع جديد' WHERE id = $1`,
        [order.orderId],
      );
      await attempt(
        client,
        `UPDATE order_items SET line_status = 'Cancelled' WHERE id = $1`,
        [order.itemIds[1]],
      );
      await attempt(
        client,
        `UPDATE order_items SET quantity = 1, line_total = unit_price WHERE id = $1`,
        [order.itemIds[0]],
      );
    });
  });

  for (const [what, sql] of LOCKED) {
    it(`refuses changing ${what} once the order is Ready`, async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const order = await orderIn(client, store, 'Ready');
        await asApp(client, store.id);
        await expectPgError(
          attempt(client, sql, [order.orderId]),
          '23514',
          'order_locked',
        );
      });
    });
  }

  for (const [what, sql] of LOCKED_LINE) {
    it(`refuses changing ${what} on a line once the order is Ready`, async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const order = await orderIn(client, store, 'Ready');
        await asApp(client, store.id);
        await expectPgError(
          attempt(client, sql, [order.itemIds[0]]),
          '23514',
          'order_locked',
        );
      });
    });
  }

  it("refuses swapping a line's variant once the order is Ready", async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store, 'Ready');
      const other = await createVariantWithStock(client, store, {
        physical: 1,
      });
      await asApp(client, store.id);
      await expectPgError(
        attempt(
          client,
          'UPDATE order_items SET variant_id = $2 WHERE id = $1',
          [order.itemIds[0], other.variantId],
        ),
        '23514',
        'order_locked',
      );
    });
  });

  it('refuses adding a line once the order is Ready', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store, 'Ready');
      await asApp(client, store.id);
      await expectPgError(
        attempt(
          client,
          `INSERT INTO order_items (store_id, order_id, variant_id, product_name, sku, catalog_unit_price, unit_price, quantity, line_total)
           VALUES ($1, $2, $3, 'x', 'X-1', 10, 10, 1, 10)`,
          [store.id, order.orderId, order.variantId],
        ),
        '23514',
        'order_locked',
      );
    });
  });

  it('keeps line status, review, and packing writable after Ready (weeks 7–10)', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await orderIn(client, store, 'Ready');
      const packer = await createUser(client);
      await asApp(client, store.id);
      await attempt(
        client,
        `UPDATE order_items SET line_status = 'Held', review_result = 'Passed', reviewed_by = $2, reviewed_at = now(),
                                packed_by = $2, packed_at = now()
          WHERE id = $1`,
        [order.itemIds[0], packer],
      );
    });
  });

  /** Week 9: an order really confirmed and in preparation (specs/009-fulfillment-close US4). */
  async function inFulfillment(client: PoolClient, store: TestStore) {
    const moderator = await createUser(client);
    const preparer = await createUser(client);
    const order = await orderIn(client, store, 'AwaitingConfirmation');
    await confirmOrder(client, moderator, order.orderId);
    await startPreparation(client, preparer, order.orderId);
    return { ...order, preparer };
  }

  const IN_FULFILLMENT: [string, string, 'order' | 'line'][] = [
    ...LOCKED.map(([what, sql]): [string, string, 'order'] => [what, sql, 'order']),
    ...LOCKED_LINE.map(([what, sql]): [string, string, 'line'] => [`${what} on a line`, sql, 'line']),
  ];

  for (const [what, sql, target] of IN_FULFILLMENT) {
    it(`refuses changing ${what} while the order is InFulfillment`, async () => {
      await inTransaction(async (client) => {
        const store = await createStore(client);
        const order = await inFulfillment(client, store);
        await asApp(client, store.id);
        await expectPgError(
          attempt(client, sql, [target === 'order' ? order.orderId : order.itemIds[0]]),
          '23514',
          'order_locked',
        );
      });
    });
  }

  it("refuses swapping a line's variant while the order is InFulfillment", async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await inFulfillment(client, store);
      const other = await createVariantWithStock(client, store, { physical: 1 });
      await asApp(client, store.id);
      await expectPgError(
        attempt(client, 'UPDATE order_items SET variant_id = $2 WHERE id = $1', [order.itemIds[0], other.variantId]),
        '23514',
        'order_locked',
      );
    });
  });

  it('keeps picking, review, and packing working on an InFulfillment order (week 9)', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const order = await inFulfillment(client, store);
      const reviewer = await createUser(client);
      await asApp(client, store.id);
      await recordPick(client, order.preparer, order.itemIds[0], 3);
      await reviewLine(client, reviewer, order.itemIds[0]);
      await packLine(client, reviewer, order.itemIds[0]);
      const { rows } = await client.query<{ review_result: string; packed: boolean }>(
        'SELECT review_result, packed_at IS NOT NULL AS packed FROM order_items WHERE id = $1',
        [order.itemIds[0]],
      );
      expect(rows[0]).toEqual({ review_result: 'Passed', packed: true });
    });
  });

  it('refuses the edit after a real confirmation', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const moderator = await createUser(client);
      const order = await orderIn(client, store, 'AwaitingConfirmation');
      await confirmOrder(client, moderator, order.orderId);
      await asApp(client, store.id);
      await expectPgError(
        attempt(client, LOCKED[0][1], [order.orderId]),
        '23514',
        'order_locked',
      );
    });
  });
});
