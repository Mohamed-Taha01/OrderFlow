import { bootApp, type TestApp } from './support/app';
import { fingerprint } from './support/fingerprint';
import { ISOLATION_CASES, isSeeAlso, type RunCase } from './support/isolation-cases';
import { seedTwoStores, type SeededStore } from './support/two-stores';

/**
 * plan.md §17 scenario 12 for the routes no earlier week covered
 * (specs/012-release-candidate US4, FR-015 to FR-017; research.md R10).
 * Every case runs as store A's owner, and store B's fingerprint must be the
 * same before and after: nothing of B is read into A's answer, and nothing
 * of B is written. The other routes are proven by the tests their
 * ISOLATION_CASES entry names.
 */
describe('Scenario 12: the remaining routes, with store B fingerprinted (e2e)', () => {
  let t: TestApp;
  let a: SeededStore;
  let b: SeededStore;

  beforeAll(async () => {
    t = await bootApp();
    ({ a, b } = await seedTwoStores(t));
  });

  afterAll(async () => {
    await t.close();
  });

  const cases = Object.entries(ISOLATION_CASES).filter(
    (entry): entry is [string, RunCase] => !isSeeAlso(entry[1]),
  );

  it('has cases to run', () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases)('%s keeps store B out of reach', async (_key, isolationCase) => {
    const before = await fingerprint(t.db, b.storeId);
    await isolationCase.run({ t, a, b });
    expect(await fingerprint(t.db, b.storeId)).toEqual(before);
  });
});
