import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { ensureAppUser } from '../../../scripts/app-user';
import { DB_TEST_DATABASE, testAppPassword, testDatabaseUrl } from './url';

/**
 * Recreates a test database, deploys every migration into it as the owner,
 * and prepares the API's login, so each run starts from the same state even
 * though append-only tables cannot be cleaned (week-1 research.md R6).
 * Returns the owner URL of the database.
 */
export async function prepareTestDatabase(database: string): Promise<string> {
  const target = new URL(testDatabaseUrl(database));
  const name = decodeURIComponent(target.pathname.slice(1));
  if (!/^[a-z0-9_]+_(test|e2e)$/.test(name)) {
    throw new Error(
      `Refusing to recreate "${name}": a test database name must end in _test or _e2e.`,
    );
  }

  const maintenance = new URL(target);
  maintenance.pathname = '/postgres';
  const admin = new Client({ connectionString: maintenance.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }

  const backendRoot = resolve(__dirname, '../../..');
  execFileSync(
    resolve(backendRoot, 'node_modules/.bin/prisma'),
    ['migrate', 'deploy'],
    {
      cwd: backendRoot,
      env: { ...process.env, MIGRATION_DATABASE_URL: target.toString() },
      stdio: 'pipe',
    },
  );

  await ensureAppUser(target.toString(), testAppPassword());
  return target.toString();
}

export default async function globalSetup(): Promise<void> {
  process.env.TEST_DATABASE_URL = await prepareTestDatabase(DB_TEST_DATABASE);
}
