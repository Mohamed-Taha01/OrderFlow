import type { PoolClient } from 'pg';
import { closePool, inTransaction } from './support/db';
import { createOrder, createStore, createUser, createVariantWithStock, type TestStore } from './support/factories';
import { confirmOrder, recordPick, reviewLine, startPreparation } from './support/operations';

async function reviewOf(client: PoolClient, orderItemId: string) {
  const { rows } = await client.query<{
    review_result: string | null;
    reviewed_by: string | null;
    reviewed_at: Date | null;
  }>('SELECT review_result, reviewed_by, reviewed_at FROM order_items WHERE id = $1', [orderItemId]);
  return rows[0];
}

/** A picked line on an order the given member prepares. */
async function pickedLine(client: PoolClient, store: TestStore, preparer: string) {
  const moderator = await createUser(client);
  const variant = await createVariantWithStock(client, store, { physical: 5 });
  const order = await createOrder(client, store, { lines: [{ variantId: variant.variantId, quantity: 2 }] });
  await confirmOrder(client, moderator, order.orderId);
  await startPreparation(client, preparer, order.orderId);
  const [line] = order.itemIds;
  await recordPick(client, preparer, line, 2);
  return line;
}

/**
 * plan.md §17 scenario 10, closed in week 9 (specs/009-fulfillment-close,
 * BR-08). The permission half (403 and the denial row) is an API rule and
 * lives in test/fulfillment.e2e-spec.ts.
 */
describe('Scenario 10: review', () => {
  afterAll(closePool);

  it('lets the preparer review a picked line as passed', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const preparer = await createUser(client);
      const line = await pickedLine(client, store, preparer);

      await reviewLine(client, preparer, line);

      expect(await reviewOf(client, line)).toEqual({
        review_result: 'Passed',
        reviewed_by: preparer,
        reviewed_at: expect.any(Date),
      });
    });
  });

  it('refuses the preparer when the store asks for a different reviewer, and accepts a colleague', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await client.query('UPDATE stores SET require_different_reviewer = true WHERE id = $1', [store.id]);
      const preparer = await createUser(client);
      const colleague = await createUser(client);
      const line = await pickedLine(client, store, preparer);

      await client.query('SAVEPOINT refused');
      await expect(reviewLine(client, preparer, line)).rejects.toMatchObject({ constraint: 'reviewer_is_preparer' });
      await client.query('ROLLBACK TO SAVEPOINT refused');
      expect(await reviewOf(client, line)).toEqual({ review_result: null, reviewed_by: null, reviewed_at: null });

      await reviewLine(client, colleague, line);
      expect(await reviewOf(client, line)).toMatchObject({ review_result: 'Passed', reviewed_by: colleague });
    });
  });
});
