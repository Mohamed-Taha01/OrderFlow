import { bootApp, newAgent, type TestApp } from './support/app';
import { ownerWithStore } from './support/accounts';

/** User story 6: the storefront finds its store from the address, and learns nothing private. */
describe('Public store lookup (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('returns exactly the PublicStore fields, with no session', async () => {
    const owner = await ownerWithStore(t);
    const response = await newAgent(t).get(`/api/public/stores/${owner.store.slug}`).expect(200);
    expect(response.body).toEqual({
      name: owner.store.name,
      slug: owner.store.slug,
      logoUrl: null,
      primaryColor: null,
      defaultLanguage: 'ar',
    });
    expect(Object.keys(response.body).sort()).toEqual(
      ['defaultLanguage', 'logoUrl', 'name', 'primaryColor', 'slug'],
    );
  });

  it('answers 404 for an unknown, malformed, or disabled store', async () => {
    const browser = newAgent(t);
    const unknown = await browser.get('/api/public/stores/no-such-store-here').expect(404);
    expect(unknown.body.code).toBe('store_not_found');
    await browser.get('/api/public/stores/Not_A_Slug!').expect(404);

    const owner = await ownerWithStore(t);
    await t.db.query(`UPDATE stores SET status = 'Disabled' WHERE id = $1`, [owner.storeId]);
    await browser.get(`/api/public/stores/${owner.store.slug}`).expect(404);
  });

  it("a signed-in member of A gets nothing extra from B's slug", async () => {
    const a = await ownerWithStore(t);
    const b = await ownerWithStore(t);
    const anonymous = await newAgent(t).get(`/api/public/stores/${b.store.slug}`).expect(200);
    const asA = await a.agent.get(`/api/public/stores/${b.store.slug}`).expect(200);
    expect(asA.body).toEqual(anonymous.body);
    expect(asA.body).not.toHaveProperty('storeCode');
  });
});
