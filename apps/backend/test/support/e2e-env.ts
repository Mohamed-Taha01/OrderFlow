import { E2E_TEST_DATABASE, testAppDatabaseUrl } from '../db/support/url';

/**
 * Runs before each e2e file, before Nest boots: the app connects as
 * `orderflow_api` to `orderflow_e2e`, exactly as it does in production, so
 * row-level security applies in every API test.
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testAppDatabaseUrl(E2E_TEST_DATABASE);
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.WEB_ORIGIN ??= 'http://localhost:5173';
process.env.APP_URL ??= 'http://localhost:5173';
process.env.MAIL_URL = '';
process.env.MAIL_FROM ??= 'OrderFlow <no-reply@localhost>';
process.env.PORT ??= '3000';
process.env.SENTRY_DSN = '';
process.env.STORAGE_DRIVER = 'local';
