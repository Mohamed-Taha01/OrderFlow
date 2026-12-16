import request from 'supertest';
import { PERMISSION_KEYS } from '@orderflow/shared';
import { bootApp, newAgent, type TestApp, uniqueEmail } from './support/app';
import {
  PASSWORD,
  register,
  registerVerified,
  tokenFrom,
  uniqueStore,
} from './support/accounts';

/**
 * plan.md §17 scenario 14: a new person registers, creates a store with a
 * slug and a store code, and lands in the admin as the owner. A second
 * registration cannot take the same slug or code. No seed, no approval.
 */
describe('Scenario 14: merchant creates a store (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('register, confirm the email, create the store, land as owner', async () => {
    const email = uniqueEmail('Owner');
    const agent = newAgent(t);

    const registered = await agent
      .post('/api/auth/register')
      .send({ email: `  ${email.toUpperCase()} `, password: PASSWORD })
      .expect(201);
    expect(registered.body).toEqual({
      user: { id: expect.any(String), email: email.toLowerCase(), emailVerified: false },
      disabled: false,
      membership: null,
    });

    // E-13: the store waits for the confirmed email.
    const store = uniqueStore();
    const early = await agent.post('/api/admin/stores').send(store).expect(403);
    expect(early.body.code).toBe('email_unverified');

    const token = tokenFrom(t.mail, email.toLowerCase(), '/verify-email');
    await agent.post('/api/auth/email/verify').send({ token }).expect(204);
    // The link works once.
    const reused = await agent.post('/api/auth/email/verify').send({ token }).expect(400);
    expect(reused.body.code).toBe('link_invalid');

    const created = await agent.post('/api/admin/stores').send(store).expect(201);
    expect(created.body.membership).toEqual({
      storeId: expect.any(String),
      storeName: store.name,
      slug: store.slug,
      storeCode: store.storeCode,
      isOwner: true,
      permissions: expect.any(Array),
    });
    const byName = (a: string, b: string) => a.localeCompare(b);
    expect([...(created.body.membership.permissions as string[])].sort(byName)).toEqual(
      [...PERMISSION_KEYS].sort(byName),
    );

    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.user.emailVerified).toBe(true);
    expect(me.body.membership.isOwner).toBe(true);

    // FR-009, FR-010: defaults, one warehouse, one active owner.
    const storeId = created.body.membership.storeId as string;
    const { rows: stores } = await t.db.query(
      `SELECT currency, timezone, default_language, shipping_fee::text, low_stock_threshold,
              require_different_reviewer, status
         FROM stores WHERE id = $1`,
      [storeId],
    );
    expect(stores[0]).toEqual({
      currency: 'EGP',
      timezone: 'Africa/Cairo',
      default_language: 'ar',
      shipping_fee: '0.00',
      low_stock_threshold: 3,
      require_different_reviewer: false,
      status: 'Active',
    });
    const { rows: counts } = await t.db.query(
      `SELECT (SELECT count(*) FROM warehouses WHERE store_id = $1)::int AS warehouses,
              (SELECT count(*) FROM store_memberships WHERE store_id = $1 AND is_owner AND status = 'Active')::int AS owners,
              (SELECT count(*) FROM order_counters WHERE store_id = $1)::int AS counters`,
      [storeId],
    );
    expect(counts[0]).toEqual({ warehouses: 1, owners: 1, counters: 0 });
  });

  it('a second account cannot take the same slug or the same code', async () => {
    const first = await registerVerified(t);
    const store = uniqueStore();
    await first.agent.post('/api/admin/stores').send(store).expect(201);

    const second = await registerVerified(t);
    const sameSlug = await second.agent
      .post('/api/admin/stores')
      .send({ ...uniqueStore(), slug: store.slug })
      .expect(409);
    expect(sameSlug.body).toMatchObject({ code: 'slug_taken', fields: { slug: 'taken' } });

    const sameCode = await second.agent
      .post('/api/admin/stores')
      .send({ ...uniqueStore(), storeCode: store.storeCode.toLowerCase() })
      .expect(409);
    expect(sameCode.body).toMatchObject({
      code: 'storeCode_taken',
      fields: { storeCode: 'taken' },
    });

    // Nothing of the refused attempts was saved: the second account has no store.
    const me = await second.agent.get('/api/auth/me').expect(200);
    expect(me.body.membership).toBeNull();
  });

  it('refuses invalid input field by field, before anything is saved', async () => {
    const account = await registerVerified(t);
    const response = await account.agent
      .post('/api/admin/stores')
      .send({ name: ' ', slug: 'Run X', storeCode: 'RUN' })
      .expect(400);
    expect(response.body).toMatchObject({
      code: 'invalid_input',
      fields: { name: 'required', slug: 'slug_invalid', storeCode: 'store_code_invalid' },
    });
    const reserved = await account.agent
      .post('/api/admin/stores')
      .send({ ...uniqueStore(), slug: 'admin' })
      .expect(400);
    expect(reserved.body.fields.slug).toBe('slug_reserved');
  });

  it('one account creates one store (FR-012)', async () => {
    const owner = await registerVerified(t);
    await owner.agent.post('/api/admin/stores').send(uniqueStore()).expect(201);
    const again = await owner.agent.post('/api/admin/stores').send(uniqueStore()).expect(409);
    expect(again.body.code).toBe('already_has_store');
  });

  it('two creations by one account at once leave exactly one store (all or nothing)', async () => {
    const owner = await registerVerified(t);
    const a = uniqueStore();
    const b = uniqueStore();
    const results = await Promise.all([
      owner.agent.post('/api/admin/stores').send(a),
      owner.agent.post('/api/admin/stores').send(b),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
    const { rows } = await t.db.query(
      'SELECT count(*)::int AS n FROM stores WHERE slug = ANY($1)',
      [[a.slug, b.slug]],
    );
    expect(rows[0].n).toBe(1);
  });

  it('20 simultaneous creations with one slug: exactly one store, warehouse and owner (SC-002)', async () => {
    const accounts = [];
    for (let i = 0; i < 20; i += 1) {
      accounts.push(await register(t));
    }
    await t.db.query('UPDATE users SET email_verified_at = now() WHERE id = ANY($1)', [
      accounts.map((a) => a.userId),
    ]);
    const slug = uniqueStore().slug;
    const results = await Promise.all(
      accounts.map((a) => a.agent.post('/api/admin/stores').send({ ...uniqueStore(), slug })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(19);
    const { rows } = await t.db.query(
      `SELECT count(*)::int AS stores,
              (SELECT count(*) FROM warehouses w JOIN stores s ON s.id = w.store_id WHERE s.slug = $1)::int AS warehouses,
              (SELECT count(*) FROM store_memberships m JOIN stores s ON s.id = m.store_id WHERE s.slug = $1)::int AS members
         FROM stores WHERE slug = $1`,
      [slug],
    );
    expect(rows[0]).toEqual({ stores: 1, warehouses: 1, members: 1 });
  });

  it('a duplicate email cannot register twice', async () => {
    const account = await register(t);
    const again = await newAgent(t)
      .post('/api/auth/register')
      .send({ email: account.email.toUpperCase(), password: PASSWORD })
      .expect(409);
    expect(again.body.code).toBe('email_taken');
  });

  it('an unverified person can ask for a new confirmation link', async () => {
    const account = await register(t);
    const before = t.mail.filter({ to: account.email }).length;
    await account.agent.post('/api/auth/email/resend').expect(204);
    expect(t.mail.filter({ to: account.email }).length).toBe(before + 1);
    const token = tokenFrom(t.mail, account.email, '/verify-email');
    await account.agent.post('/api/auth/email/verify').send({ token }).expect(204);
  });

  it('admin and me need a session', async () => {
    await request(t.app.getHttpServer()).get('/api/auth/me').expect(401);
    await request(t.app.getHttpServer()).post('/api/admin/stores').send(uniqueStore()).expect(401);
  });
});
