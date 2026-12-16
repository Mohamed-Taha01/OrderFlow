import { prepareTestDatabase } from '../db/support/global-setup';
import { E2E_TEST_DATABASE } from '../db/support/url';

/**
 * API e2e tests run against their own database, `orderflow_e2e`, recreated
 * and migrated on every run. `test:db` keeps `orderflow_test`, so the two
 * suites never drop each other's database.
 */
export default async function globalSetup(): Promise<void> {
  await prepareTestDatabase(E2E_TEST_DATABASE);
}
