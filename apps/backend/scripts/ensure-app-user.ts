/**
 * `pnpm db:app-user`: creates or updates the API's login after migrations
 * (research.md R7). Reads MIGRATION_DATABASE_URL (the owner) and
 * APP_DATABASE_PASSWORD from the environment or the .env files.
 */
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { APP_LOGIN, ensureAppUser } from './app-user';

config({ path: resolve(process.cwd(), '../../.env'), quiet: true });
config({ path: resolve(process.cwd(), '.env'), override: true, quiet: true });

const ownerUrl = process.env.MIGRATION_DATABASE_URL;
const password = process.env.APP_DATABASE_PASSWORD;

if (!ownerUrl || !password) {
  console.error(
    'MIGRATION_DATABASE_URL and APP_DATABASE_PASSWORD must both be set.',
  );
  process.exit(1);
}

ensureAppUser(ownerUrl, password).then(
  () => console.log(`Database login ${APP_LOGIN} is ready.`),
  (error: unknown) => {
    console.error(
      `Could not prepare ${APP_LOGIN}: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  },
);
