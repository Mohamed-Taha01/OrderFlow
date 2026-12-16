import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { testAppDatabaseUrl } from './apps/backend/test/db/support/url';
import { API_PORT, BROWSER_TEST_DATABASE, WEB_PORT, WEB_URL } from './e2e/support/servers';

// The owner URL and the API login's password come from the same .env as dev:
// the login is cluster-wide, and its password must stay the one dev uses.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: WEB_URL,
    trace: 'on-first-retry',
  },
  // Never reuse a running server: a reused one could be on the dev database.
  webServer: [
    {
      // First its own empty database (Playwright starts servers before any
      // global setup), then the API compiled into dist-e2e, so the dev
      // server's dist is left alone. With MAIL_URL empty, mails go to
      // apps/backend/var/mail (e2e/support/mail.ts).
      command: [
        `pnpm exec ts-node --transpile-only scripts/prepare-test-database.ts ${BROWSER_TEST_DATABASE}`,
        'pnpm --filter @orderflow/shared build',
        'pnpm build:e2e',
        'node dist-e2e/main.js',
      ].join(' && '),
      cwd: 'apps/backend',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        PORT: String(API_PORT),
        DATABASE_URL: testAppDatabaseUrl(BROWSER_TEST_DATABASE),
        APP_URL: WEB_URL,
        WEB_ORIGIN: WEB_URL,
        MAIL_URL: '',
        NODE_ENV: 'test',
      },
    },
    {
      // --bypass-lock: Vite refuses a second dev server for the project while
      // yours runs on 5173. This one has its own port and API, so both can run.
      command: `pnpm --filter @orderflow/web dev --host 127.0.0.1 --port ${WEB_PORT} --strictPort --bypass-lock`,
      url: WEB_URL,
      reuseExistingServer: false,
      env: { API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
