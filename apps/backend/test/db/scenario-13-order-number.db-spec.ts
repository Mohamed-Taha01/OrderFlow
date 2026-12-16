import type { PoolClient } from 'pg';
import {
  attempt,
  closePool,
  committed,
  expectPgError,
  getPool,
  inTransaction,
} from './support/db';
import { createOrder, createStore } from './support/factories';

/**
 * User Story 2 and the order-number part of plan.md §17 scenario 13:
 * unique public numbers from a locked monthly counter (FR-012 to FR-014,
 * contracts/database.md).
 */

const DECEMBER_2026 = '2026-12-16T10:00:00Z';

async function allocate(
  client: PoolClient,
  storeId: string,
  at: string = DECEMBER_2026,
): Promise<string> {
  const { rows } = await client.query<{ n: string }>(
    'SELECT allocate_order_number($1, $2) AS n',
    [storeId, at],
  );
  return rows[0].n;
}

describe('Scenario 13: order number', () => {
  afterAll(closePool);

  it('starts each month at 0001 under the store code', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client, { code: 'RUNX', slug: 'runx' });
      expect(await allocate(client, store.id)).toBe('RUNX-2612-0001');
      expect(await allocate(client, store.id)).toBe('RUNX-2612-0002');
    });
  });

  it('gives 1,000 concurrent allocations 1,000 distinct consecutive numbers', async () => {
    const store = await committed((client) => createStore(client));
    const pool = getPool();

    const numbers = await Promise.all(
      Array.from({ length: 1000 }, async () => {
        const { rows } = await pool.query<{ n: string }>(
          'SELECT allocate_order_number($1, $2) AS n',
          [store.id, DECEMBER_2026],
        );
        return rows[0].n;
      }),
    );

    expect(new Set(numbers).size).toBe(1000);
    const sequences = numbers
      .map((n) => Number(n.split('-')[2]))
      .sort((a, b) => a - b);
    expect(sequences).toEqual(Array.from({ length: 1000 }, (_, i) => i + 1));
    expect(numbers.every((n) => n.startsWith(`${store.code}-2612-`))).toBe(
      true,
    );
  }, 60_000);

  it('uses the store timezone for the month, not UTC', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      // 23:30 UTC on 31 January is 01:30 on 1 February in Cairo.
      expect(await allocate(client, store.id, '2026-01-31T23:30:00Z')).toBe(
        `${store.code}-2602-0001`,
      );
      // Midnight Cairo on 1 March belongs to March.
      expect(
        await allocate(client, store.id, '2026-03-01T00:00:00+02:00'),
      ).toBe(`${store.code}-2603-0001`);
    });
  });

  it('never reuses the number of a cancelled order', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await client.query(
        `INSERT INTO order_counters (store_id, year_month, last_value) VALUES ($1, '202612', 41)`,
        [store.id],
      );
      const cancelled = await allocate(client, store.id);
      expect(cancelled).toBe(`${store.code}-2612-0042`);
      await createOrder(client, store, {
        orderNumber: cancelled,
        status: 'Cancelled',
        lines: [],
      });

      expect(await allocate(client, store.id)).toBe(`${store.code}-2612-0043`);
    });
  });

  it('keeps a separate sequence per store', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      expect(await allocate(client, a.id)).toBe(`${a.code}-2612-0001`);
      expect(await allocate(client, b.id)).toBe(`${b.code}-2612-0001`);
      expect(await allocate(client, a.id)).toBe(`${a.code}-2612-0002`);
    });
  });

  it('grows to five digits after 9,999 orders in a month', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      await client.query(
        `INSERT INTO order_counters (store_id, year_month, last_value) VALUES ($1, '202612', 9999)`,
        [store.id],
      );
      expect(await allocate(client, store.id)).toBe(`${store.code}-2612-10000`);
    });
  });

  it('rejects an unknown store', async () => {
    await inTransaction(async (client) => {
      await expectPgError(
        attempt(client, 'SELECT allocate_order_number($1, $2)', [
          '00000000-0000-0000-0000-000000000000',
          DECEMBER_2026,
        ]),
        'P0002',
      );
    });
  });

  it('gives a rolled-back allocation back', async () => {
    const store = await committed((client) => createStore(client));
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      expect(await allocate(client, store.id)).toBe(`${store.code}-2612-0001`);
      await client.query('ROLLBACK');
      expect(await allocate(client, store.id)).toBe(`${store.code}-2612-0001`);
    } finally {
      client.release();
    }
  });
});
