import type { PoolClient } from 'pg';
import { closePool, inTransaction } from './support/db';
import { balance, createOrder, createStore, createUser, createVariantWithStock } from './support/factories';
import { confirmOrder, recordPick, resolveHeldLine, startPreparation } from './support/operations';
import { lineStatus, orderRow, reservationsOf } from './support/reads';

async function movementsOf(client: PoolClient, variantId: string) {
  const { rows } = await client.query<{
    movement_type: string;
    quantity: number;
    reason: string;
    reference_type: string | null;
    reference_id: string | null;
  }>(
    `SELECT movement_type, quantity, reason, reference_type, reference_id
       FROM stock_movements WHERE variant_id = $1 ORDER BY created_at, id`,
    [variantId],
  );
  return rows;
}

async function casesOf(client: PoolClient, orderItemId: string) {
  const { rows } = await client.query<{
    id: string;
    status: string;
    resolution: string | null;
    expected_quantity: number;
    actual_quantity: number;
  }>(
    `SELECT id, status, resolution, expected_quantity, actual_quantity
       FROM stock_discrepancies WHERE order_item_id = $1 ORDER BY reported_at, id`,
    [orderItemId],
  );
  return rows;
}

/** plan.md §17 scenario 7, closed in week 9 (specs/009-fulfillment-close, E-19, E-20). */
describe('Scenario 07: stock discrepancy', () => {
  afterAll(closePool);

  it('holds the short line, keeps the reservation, adjusts nothing on its own, and refuses an adjustment below reserved', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const moderator = await createUser(client);
      const preparer = await createUser(client);
      const owner = await createUser(client);
      const variant = await createVariantWithStock(client, store, { physical: 5 });
      const order = await createOrder(client, store, {
        lines: [
          { variantId: variant.variantId, quantity: 3 },
          { variantId: variant.variantId, quantity: 1 },
        ],
      });
      await confirmOrder(client, moderator, order.orderId);
      await startPreparation(client, preparer, order.orderId);
      const [short, other] = order.itemIds;

      // The employee reports that the shelf holds less than the record.
      await recordPick(client, preparer, short, 1, 'one piece on the shelf');

      // The line becomes Held. The order stays InFulfillment. The reservation stays.
      expect(await lineStatus(client, short)).toBe('Held');
      expect((await orderRow(client, order.orderId)).order_status).toBe('InFulfillment');
      expect(await reservationsOf(client, short)).toEqual([expect.objectContaining({ status: 'Active', quantity: 3 })]);
      expect(await casesOf(client, short)).toEqual([
        expect.objectContaining({ status: 'Open', expected_quantity: 3, actual_quantity: 1, resolution: null }),
      ]);

      // No automatic adjustment is written.
      expect(await movementsOf(client, variant.variantId)).toEqual([]);
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 5, reserved: 4, available: 1 });

      // The other line goes on.
      await recordPick(client, preparer, other, 1);
      expect(await lineStatus(client, other)).toBe('Open');

      // An adjustment that would drop physical below reserved is rejected, and nothing is written.
      await expect(
        resolveHeldLine(client, owner, short, { kind: 'adjust', quantity: -2, reason: 'shelf count' }),
      ).rejects.toMatchObject({ constraint: 'adjustment_below_reserved' });
      expect(await movementsOf(client, variant.variantId)).toEqual([]);
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 5, reserved: 4, available: 1 });
      expect(await casesOf(client, short)).toEqual([expect.objectContaining({ status: 'Open' })]);
      expect(await lineStatus(client, short)).toBe('Held');

      // An authorized adjustment is a separate movement, with its reason and user, referencing the case.
      const [{ id: caseId }] = await casesOf(client, short);
      await resolveHeldLine(client, owner, short, { kind: 'adjust', quantity: -1, reason: 'one damaged piece' });
      expect(await movementsOf(client, variant.variantId)).toEqual([
        {
          movement_type: 'Adjustment',
          quantity: -1,
          reason: 'one damaged piece',
          reference_type: 'StockDiscrepancy',
          reference_id: caseId,
        },
      ]);
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 4, reserved: 4, available: 0 });
      expect(await casesOf(client, short)).toEqual([expect.objectContaining({ status: 'Resolved', resolution: 'Adjusted' })]);
      expect(await reservationsOf(client, short)).toEqual([expect.objectContaining({ status: 'Active', quantity: 3 })]);

      // The line is back to work and can be picked in full.
      expect(await lineStatus(client, short)).toBe('Open');
      await recordPick(client, preparer, short, 3);
      expect(await lineStatus(client, short)).toBe('Open');
      expect((await orderRow(client, order.orderId)).order_status).toBe('InFulfillment');
    });
  });
});
