import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * specs/012-release-candidate research.md R13 (FR-021, SC-003): no scenario,
 * constraint, API, or browser test is skipped. Constitution V allows a
 * pending contract test only before its week; every week is now due, so a
 * skip anywhere fails here, naming the file and line. It reads files only,
 * and runs in test:db beside the scenario contract tests it guards.
 */
const REPO = join(__dirname, '..', '..', '..', '..');
const SKIPPED = /\b(?:describe|it|test)\.skip\s*\(|\bx(?:it|describe)\s*\(|\btest\.fixme\s*\(|\b(?:describe|it|test)\.todo\s*\(/;

function files(dir: string, suffix: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : files(path, suffix);
    return entry.name.endsWith(suffix) ? [path] : [];
  });
}

describe('No skipped test (specs/012-release-candidate R13)', () => {
  const suites = [
    ...files(join(REPO, 'apps/backend/test'), '.db-spec.ts'),
    ...files(join(REPO, 'apps/backend/test'), '.e2e-spec.ts'),
    ...files(join(REPO, 'e2e'), '.spec.ts'),
  ];

  it('finds the suites it guards', () => {
    expect(suites.some((file) => file.includes('scenario-04-last-unit-race'))).toBe(true);
    expect(suites.some((file) => file.endsWith('full-order-cycle.spec.ts'))).toBe(true);
    expect(suites.length).toBeGreaterThan(50);
  });

  it('has no describe.skip, it.skip, test.skip, xit, xdescribe, test.fixme, or todo in any of them', () => {
    const skipped = suites.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          SKIPPED.test(line) && !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*')
            ? [`${relative(REPO, file)}:${index + 1}: ${line.trim()}`]
            : [],
        ),
    );
    expect(skipped).toEqual([]);
  });
});
