import { bootApp, type TestApp, uniqueEmail } from './support/app';
import { ownerWithStore } from './support/accounts';

/**
 * plan.md §17 scenario 12, API half: an owner of store A cannot reach store
 * B's members by id, and nothing in a body or query widens their store
 * (FR-019). The database half is test/db/scenario-12-tenant-isolation.db-spec.ts.
 */
describe('Scenario 12: tenant isolation through the API (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  async function twoStores() {
    const a = await ownerWithStore(t);
    const b = await ownerWithStore(t);
    const memberOfA = await a.agent
      .post('/api/admin/members')
      .send({ email: uniqueEmail('staff-a'), permissions: [] })
      .expect(201);
    const memberOfB = await b.agent
      .post('/api/admin/members')
      .send({ email: uniqueEmail('staff-b'), permissions: ['orders.confirm'] })
      .expect(201);
    return { a, b, memberOfA: memberOfA.body.id as string, memberOfB: memberOfB.body.id as string };
  }

  it("A's owner gets 404 for B's member, and B's member is unchanged", async () => {
    const { a, b, memberOfB } = await twoStores();

    const patch = await a.agent
      .patch(`/api/admin/members/${memberOfB}`)
      .send({ status: 'Disabled', permissions: [] })
      .expect(404);
    expect(patch.body.code).toBe('not_found');
    await a.agent.post(`/api/admin/members/${memberOfB}/invitation`).expect(404);

    const list = await b.agent.get('/api/admin/members').expect(200);
    expect(list.body.find((m: { id: string }) => m.id === memberOfB)).toMatchObject({
      status: 'Active',
      permissions: ['orders.confirm'],
    });
  });

  it("a body or query carrying B's slug or store id changes nothing", async () => {
    const { a, b, memberOfA } = await twoStores();

    const listed = await a.agent
      .get(`/api/admin/members?storeId=${b.storeId}&slug=${b.store.slug}`)
      .expect(200);
    expect(listed.body.map((m: { email: string }) => m.email)).not.toContain(b.email);
    expect(listed.body.map((m: { email: string }) => m.email)).toContain(a.email);

    // Unknown keys in a body are dropped by the schema; the store comes from the membership.
    const added = await a.agent
      .post('/api/admin/members')
      .send({ email: uniqueEmail('staff'), permissions: [], storeId: b.storeId, slug: b.store.slug })
      .expect(201);
    const { rows } = await t.db.query('SELECT store_id FROM store_memberships WHERE id = $1', [added.body.id]);
    expect(rows[0].store_id).toBe(a.storeId);

    await a.agent
      .patch(`/api/admin/members/${memberOfA}`)
      .send({ permissions: [], storeId: b.storeId })
      .expect(200);
    const bList = await b.agent.get('/api/admin/members').expect(200);
    expect(bList.body).toHaveLength(2);
  });
});
