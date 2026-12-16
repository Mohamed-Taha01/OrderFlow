import '../src/load-env';
import { prepareTestDatabase } from '../test/db/support/global-setup';

/**
 * `ts-node scripts/prepare-test-database.ts <name>`: drops, recreates and
 * migrates a test database (the name must end in _test or _e2e). The
 * Playwright run calls it before starting its API, because Playwright starts
 * its servers before its global setup.
 */
const name = process.argv[2];
if (!name) {
  console.error('Usage: prepare-test-database.ts <database_name_test|_e2e>');
  process.exit(1);
}
prepareTestDatabase(name)
  .then(() => console.log(`Test database ${name} is ready.`))
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
