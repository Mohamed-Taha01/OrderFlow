import { bootApp, newAgent, type TestApp, uniqueEmail } from './support/app';
import { ownerWithStore } from './support/accounts';
import { randomUUID } from 'node:crypto';
import type { CartQuote } from '@orderflow/shared';
import { checkoutBody, countRows, quoteBody } from './support/checkout';
import { addImage, createCategory, createProduct } from './support/storefront';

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

  it("every week-3 route given B's ids answers 404 to A's owner, and B's catalog is unchanged (FR-028, SC-006)", async () => {
    const a = await ownerWithStore(t);
    const b = await ownerWithStore(t);
    const category = (await b.agent.post('/api/admin/categories').send({ name: 'B only' }).expect(201)).body;
    const sku = `S12E-${Date.now().toString(36).toUpperCase()}`;
    const product = (
      await b.agent
        .post('/api/admin/products')
        .send({
          name: 'B tee',
          basePrice: '100',
          categoryId: category.id,
          variants: [{ sku, color: 'Black', openingQuantity: 7 }],
        })
        .expect(201)
    ).body;
    const variantId: string = product.variants[0].id;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const image = (
      await b.agent.post(`/api/admin/products/${product.id}/images`).attach('file', png, 'b.png').expect(201)
    ).body;

    const calls: [string, () => Promise<{ status: number }>][] = [
      ['GET product', () => a.agent.get(`/api/admin/products/${product.id}`)],
      ['PATCH product', () => a.agent.patch(`/api/admin/products/${product.id}`).send({ name: 'Mine' })],
      ['DELETE product', () => a.agent.delete(`/api/admin/products/${product.id}`)],
      ['POST variants', () => a.agent.post(`/api/admin/products/${product.id}/variants`).send({ variants: [{ sku: 'S12E-NEW' }] })],
      ['PATCH variant', () => a.agent.patch(`/api/admin/variants/${variantId}`).send({ status: 'Archived' })],
      ['DELETE variant', () => a.agent.delete(`/api/admin/variants/${variantId}`)],
      ['GET stock', () => a.agent.get(`/api/admin/variants/${variantId}/stock`)],
      ['POST opening', () => a.agent.post(`/api/admin/variants/${variantId}/opening`).send({ quantity: 1 })],
      ['POST adjustment', () => a.agent.post(`/api/admin/variants/${variantId}/adjustments`).send({ quantity: -1, reason: 'Steal' })],
      ['POST receipt', () => a.agent.post('/api/admin/stock/receipts').send({ lines: [{ variantId, quantity: 1 }] })],
      ['POST image', () => a.agent.post(`/api/admin/products/${product.id}/images`).attach('file', png, 'a.png')],
      ['PATCH image', () => a.agent.patch(`/api/admin/images/${image.id}`).send({ color: 'Black' })],
      ['PUT image order', () => a.agent.put(`/api/admin/products/${product.id}/images/order`).send({ ids: [image.id] })],
      ['DELETE image', () => a.agent.delete(`/api/admin/images/${image.id}`)],
      ['PATCH category', () => a.agent.patch(`/api/admin/categories/${category.id}`).send({ status: 'Hidden' })],
      ['DELETE category', () => a.agent.delete(`/api/admin/categories/${category.id}`)],
      ['PUT category order', () => a.agent.put('/api/admin/categories/order').send({ ids: [category.id] })],
      ['POST product in B category', () => a.agent.post('/api/admin/products').send({ name: 'X', basePrice: '1', categoryId: category.id, variants: [{ sku: 'S12E-X' }] })],
    ];
    for (const [name, call] of calls) {
      expect([name, (await call()).status]).toEqual([name, 404]);
    }

    const after = (await b.agent.get(`/api/admin/products/${product.id}`).expect(200)).body;
    expect(after).toMatchObject({ name: 'B tee', status: 'Published', categoryId: category.id });
    expect(after.variants).toEqual([expect.objectContaining({ id: variantId, physical: 7, status: 'Published' })]);
    expect(after.images).toEqual([expect.objectContaining({ id: image.id, color: null })]);
    const stock = (await b.agent.get(`/api/admin/variants/${variantId}/stock`).expect(200)).body;
    expect(stock.movements.total).toBe(1);
    const categories = (await b.agent.get('/api/admin/categories').expect(200)).body;
    expect(categories).toEqual([expect.objectContaining({ id: category.id, status: 'Active' })]);
    expect(t.photos.keys().filter((key) => key.startsWith(`stores/${a.storeId}/`))).toEqual([]);
  });

  it("store A's address never shows store B's product, variant, category, or photo (specs/004 FR-023, FR-026)", async () => {
    const a = await ownerWithStore(t);
    const b = await ownerWithStore(t);
    const categoryOfA = await createCategory(t.db, a.storeId);
    await createProduct(t.db, a.storeId, { categoryId: categoryOfA });
    const categoryOfB = await createCategory(t.db, b.storeId);
    const productOfB = await createProduct(t.db, b.storeId, { categoryId: categoryOfB });
    const photoOfB = await addImage(t.db, b.storeId, productOfB.id);
    const base = `/api/public/stores/${a.store.slug}`;

    // B's product, published and in stock, under A's address: the same 404 as a missing one.
    const foreign = await newAgent(t).get(`${base}/products/${productOfB.id}`).expect(404);
    const missing = await newAgent(t)
      .get(`${base}/products/6f1c1d2e-8b0a-4c39-9a51-3f3b8f1d2c4e`)
      .expect(404);
    expect(foreign.body).toEqual(missing.body);
    expect(foreign.body.code).toBe('product_not_found');

    // B's category as a filter on A's grid: nothing, never B's products.
    const filtered = await newAgent(t).get(`${base}/products?category=${categoryOfB}`).expect(200);
    expect(filtered.body).toMatchObject({ items: [], total: 0 });

    // Nothing of B anywhere in A's answers.
    const answers = JSON.stringify([
      (await newAgent(t).get(`${base}/products`).expect(200)).body,
      (await newAgent(t).get(`${base}/categories`).expect(200)).body,
      filtered.body,
    ]);
    for (const id of [productOfB.id, ...productOfB.variantIds, categoryOfB, photoOfB.id, b.storeId]) {
      expect(answers).not.toContain(id);
    }

    // And B's own address still shows it.
    await newAgent(t).get(`/api/public/stores/${b.store.slug}/products/${productOfB.id}`).expect(200);
  });

  it("a checkout under store A's address naming store B's variant is refused like an unknown id, writing nothing (specs/005 FR-035)", async () => {
    const a = await ownerWithStore(t);
    const b = await ownerWithStore(t);
    const ownA = await createProduct(t.db, a.storeId, { variants: [{ physical: 5 }] });
    const ofB = await createProduct(t.db, b.storeId, { variants: [{ physical: 5 }] });
    const lines = [
      { variantId: ownA.variantIds[0], quantity: 1 },
      { variantId: ofB.variantIds[0], quantity: 1 },
    ];
    const shown = (await newAgent(t).post(`/api/public/stores/${a.store.slug}/cart`).send(quoteBody(lines)).expect(200))
      .body as CartQuote;
    const unknown = (
      await newAgent(t)
        .post(`/api/public/stores/${a.store.slug}/cart`)
        .send(quoteBody([lines[0], { variantId: randomUUID(), quantity: 1 }]))
        .expect(200)
    ).body as CartQuote;
    const { variantId: _foreignId, ...foreignLine } = shown.lines[1];
    const { variantId: _unknownId, ...unknownLine } = unknown.lines[1];
    expect(foreignLine).toEqual(unknownLine);
    expect(foreignLine.problem).toBe('unavailable');

    const beforeA = await countRows(t.db, a.storeId);
    const beforeB = await countRows(t.db, b.storeId);
    const body = checkoutBody(shown, {
      lines: lines.map((line) => ({ ...line, unitPrice: '250.00' })),
    });
    const refused = await newAgent(t).post(`/api/public/stores/${a.store.slug}/orders`).send(body).expect(409);
    expect(refused.body.code).toBe('cart_changed');
    expect(refused.body.reasons).toContain('unavailable');
    expect(await countRows(t.db, a.storeId)).toEqual(beforeA);
    expect(await countRows(t.db, b.storeId)).toEqual(beforeB);
  });
});
