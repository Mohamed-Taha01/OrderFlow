import { Pool, type PoolClient } from 'pg';
import { testDatabaseUrl } from './url';

let pool: Pool | undefined;

export function getPool(): Pool {
  pool ??= new Pool({ connectionString: testDatabaseUrl(), max: 20 });
  return pool;
}

export async function closePool(): Promise<void> {
  await pool?.end();
  pool = undefined;
}

/** Runs `fn` inside a transaction that is always rolled back. */
export async function inTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** Runs `fn` in a committed transaction on its own connection. */
export async function committed<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Switches the current transaction to the application's role, and sets the
 * store its row-level security sees, as `withTenant` does (research.md R7).
 */
export async function asApp(client: PoolClient, storeId?: string): Promise<void> {
  await client.query('SET LOCAL ROLE orderflow_app');
  if (storeId) {
    await client.query(`SELECT set_config('app.store_id', $1, true)`, [storeId]);
  }
}

/**
 * Runs one statement inside a savepoint, so a failure does not abort the
 * surrounding test transaction.
 */
export async function attempt(
  client: PoolClient,
  sql: string,
  params: unknown[] = [],
): Promise<void> {
  await client.query('SAVEPOINT attempt');
  try {
    await client.query(sql, params);
    await client.query('RELEASE SAVEPOINT attempt');
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT attempt');
    throw error;
  }
}

interface PgError {
  code?: string;
  constraint?: string;
  message: string;
}

/** Asserts that `promise` fails with the given SQLSTATE and constraint. */
export async function expectPgError(
  promise: Promise<unknown>,
  code: string,
  constraint?: string,
): Promise<void> {
  let caught: PgError | undefined;
  try {
    await promise;
  } catch (error) {
    caught = error as PgError;
  }
  if (!caught) {
    throw new Error(`Expected SQLSTATE ${code}, but the statement succeeded.`);
  }
  expect({ code: caught.code, message: caught.message }).toMatchObject({
    code,
  });
  if (constraint) {
    expect(caught.constraint).toBe(constraint);
  }
}
