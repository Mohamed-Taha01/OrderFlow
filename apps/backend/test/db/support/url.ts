/**
 * The database the `test:db` suite runs against. It is dropped and recreated
 * on every run, so it must never be the dev database.
 */
export function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) {
    return process.env.TEST_DATABASE_URL;
  }
  const base =
    process.env.DATABASE_URL ??
    'postgresql://orderflow:orderflow@localhost:5432/orderflow';
  const url = new URL(base);
  url.pathname = '/orderflow_test';
  return url.toString();
}
