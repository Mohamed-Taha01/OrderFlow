import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DiscoveryModule } from '@nestjs/core';
import { employeeOf, ownerWithStore } from './support/accounts';
import { bootApp, type TestApp } from './support/app';
import {
  ADMIN_WITHOUT_STORE,
  ISOLATION_CASES,
  isSeeAlso,
  STORELESS_ROUTES,
  withRandomParams,
} from './support/isolation-cases';
import { listRoutes, type ServedRoute } from './support/routes';

/**
 * specs/012-release-candidate US4 (FR-018, FR-019; research.md R9, R11): the
 * routes the running app serves, each classified, and a disabled member
 * refused on every admin route.
 */
describe('Route inventory (e2e)', () => {
  let t: TestApp;
  let routes: ServedRoute[];

  beforeAll(async () => {
    t = await bootApp({ extraModules: [DiscoveryModule] });
    routes = listRoutes(t.app);
  });

  afterAll(async () => {
    await t.close();
  });

  it('serves the routes it should, so the inventory below is not empty', () => {
    expect(routes.length).toBeGreaterThan(60);
    expect(routes.map((route) => route.key)).toContain('PATCH /api/admin/settings');
  });

  it('classifies every served route: an isolation case, or a reviewed reason to have none', () => {
    const unclassified = routes
      .map((route) => route.key)
      .filter((key) => !(key in ISOLATION_CASES) && !(key in STORELESS_ROUTES));
    expect(unclassified).toEqual([]);
  });

  it('lists no route the app does not serve, so the lists cannot go stale', () => {
    const served = new Set(routes.map((route) => route.key));
    const stale = [...Object.keys(ISOLATION_CASES), ...Object.keys(STORELESS_ROUTES)].filter((key) => !served.has(key));
    expect(stale).toEqual([]);
    const both = Object.keys(ISOLATION_CASES).filter((key) => key in STORELESS_ROUTES);
    expect(both).toEqual([]);
  });

  it('points every see-also at a test that exists, in a file that names the route', () => {
    const problems: string[] = [];
    for (const [key, entry] of Object.entries(ISOLATION_CASES)) {
      if (!isSeeAlso(entry)) continue;
      const source = readFileSync(join(__dirname, '..', entry.seeAlso.file), 'utf8');
      if (!source.includes(entry.seeAlso.test)) problems.push(`${key}: no test named "${entry.seeAlso.test}"`);
      const segments = key
        .split(' ')[1]
        .split('/')
        .filter((segment) => segment && !segment.startsWith(':') && !['api', 'admin', 'public', 'stores'].includes(segment));
      for (const segment of segments) {
        if (!source.includes(segment)) problems.push(`${key}: ${entry.seeAlso.file} never names "${segment}"`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('checks a membership on every admin route but store creation', () => {
    const open = routes
      .filter((route) => route.path.startsWith('/api/admin/') && route.noStoreRequired)
      .map((route) => route.key);
    expect(open).toEqual([...ADMIN_WITHOUT_STORE]);
  });

  it('keeps every public route under a storefront address, or on the reviewed list', () => {
    const stray = routes
      .filter((route) => route.isPublic)
      .filter((route) => !route.path.startsWith('/api/public/stores/:slug') && !(route.key in STORELESS_ROUTES))
      .map((route) => route.key);
    expect(stray).toEqual([]);
  });

  it('refuses a disabled member with a still-valid session on every admin route (FR-019)', async () => {
    const owner = await ownerWithStore(t);
    const member = await employeeOf(t, owner, ['orders.confirm', 'catalog.manage', 'settings.manage']);
    await owner.agent.patch(`/api/admin/members/${member.membershipId}`).send({ status: 'Disabled' }).expect(200);

    const answers: string[] = [];
    for (const route of routes) {
      if (!route.path.startsWith('/api/admin/') || ADMIN_WITHOUT_STORE.has(route.key)) continue;
      const method = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
      const response = await member.agent[method](withRandomParams(route.path));
      answers.push(`${route.key} → ${response.status} ${(response.body as { code?: string }).code}`);
    }
    expect(answers.length).toBeGreaterThan(50);
    expect(answers.filter((answer) => !answer.endsWith('→ 403 member_disabled'))).toEqual([]);
  });
});
