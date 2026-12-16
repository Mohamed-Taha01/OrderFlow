import { APP_LOGIN } from '../../../scripts/app-user';

/** The `test:db` database. `test:e2e` uses its own, so neither drops the other's. */
export const DB_TEST_DATABASE = 'orderflow_test';
export const E2E_TEST_DATABASE = 'orderflow_e2e';

/**
 * The password the test setup gives `orderflow_api`. Roles are cluster-wide,
 * so it matches the dev one when it is set, and the dev API keeps working.
 */
export function testAppPassword(): string {
  return process.env.APP_DATABASE_PASSWORD || 'orderflow_api_test';
}

/**
 * A test database as the **owner**, which can drop and create databases.
 * Derived from MIGRATION_DATABASE_URL, never from DATABASE_URL, which is the
 * API's login. TEST_DATABASE_URL overrides it for `test:db`.
 */
export function testDatabaseUrl(database: string = DB_TEST_DATABASE): string {
  if (database === DB_TEST_DATABASE && process.env.TEST_DATABASE_URL) {
    return process.env.TEST_DATABASE_URL;
  }
  const base =
    process.env.MIGRATION_DATABASE_URL ??
    'postgresql://orderflow:orderflow@localhost:5432/orderflow';
  const url = new URL(base);
  url.pathname = `/${database}`;
  return url.toString();
}

/** The same test database as `orderflow_api`, the API's login, which RLS applies to. */
export function testAppDatabaseUrl(
  database: string = DB_TEST_DATABASE,
): string {
  const url = new URL(testDatabaseUrl(database));
  url.username = APP_LOGIN;
  url.password = encodeURIComponent(testAppPassword());
  return url.toString();
}
