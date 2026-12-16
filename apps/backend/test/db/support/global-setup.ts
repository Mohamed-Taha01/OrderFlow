import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { testDatabaseUrl } from './url';

/**
 * Recreates the test database and deploys every migration into it, so each
 * run starts from the same state even though append-only tables cannot be
 * cleaned (research.md R6).
 */
export default async function globalSetup(): Promise<void> {
  const target = new URL(testDatabaseUrl());
  const database = decodeURIComponent(target.pathname.slice(1));
  if (!/^[a-z0-9_]+_test$/.test(database)) {
    throw new Error(
      `Refusing to recreate "${database}": the test database name must end in _test.`,
    );
  }

  const maintenance = new URL(target);
  maintenance.pathname = '/postgres';
  const admin = new Client({ connectionString: maintenance.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${database}"`);
  } finally {
    await admin.end();
  }

  const backendRoot = resolve(__dirname, '../../..');
  execFileSync(
    resolve(backendRoot, 'node_modules/.bin/prisma'),
    ['migrate', 'deploy'],
    {
      cwd: backendRoot,
      env: { ...process.env, DATABASE_URL: target.toString() },
      stdio: 'pipe',
    },
  );

  process.env.TEST_DATABASE_URL = target.toString();
}
