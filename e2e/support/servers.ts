/**
 * The servers the Playwright run starts for itself: an API on its own port
 * and database, and a Vite server that proxies to it. Your `pnpm dev` (3000,
 * 5173, database `orderflow`) is never used or touched.
 */
/** Recreated empty on every run by apps/backend/scripts/prepare-test-database.ts. */
export const BROWSER_TEST_DATABASE = 'orderflow_browser_e2e';
export const API_PORT = 3100;
export const WEB_PORT = 5180;
/** `localhost`, as APP_URL: emailed links and the CSRF origin check use it. */
export const WEB_URL = `http://localhost:${WEB_PORT}`;
