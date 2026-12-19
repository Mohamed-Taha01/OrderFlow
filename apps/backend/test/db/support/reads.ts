import type { PoolClient } from 'pg';

/** Reads the scenarios assert on. Plain SQL, no application code. */

export async function orderRow(client: PoolClient, orderId: string) {
  const { rows } = await client.query<{
    order_status: string;
    deposit_status: string;
    total: string;
    deposit_amount: string | null;
    balance_due: string;
  }>(
    `SELECT order_status, deposit_status, total::text, deposit_amount::text, balance_due::text
       FROM orders WHERE id = $1`,
    [orderId],
  );
  return rows[0];
}

export async function reservationsOf(client: PoolClient, orderItemId: string) {
  const { rows } = await client.query<{
    id: string;
    status: string;
    quantity: number;
    released_at: Date | null;
  }>(
    `SELECT id, status, quantity, released_at FROM inventory_reservations
      WHERE order_item_id = $1 ORDER BY created_at`,
    [orderItemId],
  );
  return rows;
}

export async function lineStatuses(
  client: PoolClient,
  orderId: string,
): Promise<string[]> {
  const { rows } = await client.query<{ line_status: string }>(
    'SELECT line_status FROM order_items WHERE order_id = $1 ORDER BY created_at, id',
    [orderId],
  );
  return rows.map((r) => r.line_status);
}

/** One line's status, for orders whose lines share a creation time. */
export async function lineStatus(client: PoolClient, orderItemId: string): Promise<string> {
  const { rows } = await client.query<{ line_status: string }>(
    'SELECT line_status FROM order_items WHERE id = $1',
    [orderItemId],
  );
  return rows[0].line_status;
}

export async function historyOf(client: PoolClient, orderId: string) {
  const { rows } = await client.query<{
    subject: string;
    subject_id: string;
    old_status: string | null;
    new_status: string;
  }>(
    `SELECT subject, subject_id, old_status, new_status FROM order_status_history
      WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  );
  return rows;
}
