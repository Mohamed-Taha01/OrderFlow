import type { Page, StorefrontCategory, StorefrontProduct, StorefrontProductCard } from '@orderflow/shared';
import { bootApp, newAgent, type TestApp } from './support/app';
import { ownerWithStore } from './support/accounts';
import {
  addImage,
  allKeys,
  createCategory,
  createProduct,
  NEVER_EXPOSED,
} from './support/storefront';

/**
 * The customer storefront's reads (specs/004-storefront,
 * contracts/http-api.md), against the real database as orderflow_api, so RLS
 * applies to every request.
 */
describe('Storefront (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  const day = (n: number) => new Date(Date.UTC(2026, 11, n));

  function list(slug: string, query = '') {
    return newAgent(t).get(`/api/public/stores/${slug}/products${query}`);
  }

  function expectNothingPrivate(body: unknown) {
    const keys = allKeys(body);
    for (const key of NEVER_EXPOSED) expect(keys).not.toContain(key);
  }

  describe('US1: the grid', () => {
    it('shows only products for sale, priced, with sold out last, and nothing private', async () => {
      const owner = await ownerWithStore(t);
      const s = owner.storeId;
      const inStock = await createProduct(t.db, s, { name: 'In stock', createdAt: day(2) });
      const priced = await createProduct(t.db, s, {
        name: 'Two prices',
        createdAt: day(1),
        variants: [{ size: 'S' }, { size: 'M', price: '300.00' }],
      });
      const soldOut = await createProduct(t.db, s, {
        name: 'Sold out',
        createdAt: day(9),
        variants: [{ size: 'S', physical: 0 }, { size: 'M', physical: 0 }],
      });
      // Physical 5, reserved 5: nothing available (FR-027).
      const reservedOut = await createProduct(t.db, s, {
        name: 'All reserved',
        createdAt: day(8),
        variants: [{ physical: 5, reserved: 5 }],
      });
      await createProduct(t.db, s, { name: 'Archived', status: 'Archived', createdAt: day(5) });
      await createProduct(t.db, s, {
        name: 'Only archived variants',
        createdAt: day(6),
        variants: [{ status: 'Archived' }],
      });
      const mixed = await createProduct(t.db, s, {
        name: 'One archived variant',
        createdAt: day(3),
        variants: [{ size: 'S', price: '50.00', status: 'Archived' }, { size: 'M' }],
      });

      const response = await list(owner.store.slug).expect(200);
      expect(response.headers['cache-control']).toBe('no-cache');
      const page = response.body as Page<StorefrontProductCard>;
      expect(page).toMatchObject({ page: 1, pageSize: 24, total: 5 });
      expect(page.items.map((card) => card.id)).toEqual([
        mixed.id,
        inStock.id,
        priced.id,
        soldOut.id,
        reservedOut.id,
      ]);
      expect(page.items.find((c) => c.id === priced.id)).toMatchObject({ price: '250.00', priceFrom: true });
      // The archived variant's lower price does not count.
      expect(page.items.find((c) => c.id === mixed.id)).toMatchObject({ price: '250.00', priceFrom: false });
      expect(page.items.find((c) => c.id === reservedOut.id)).toMatchObject({ soldOut: true });
      expect(page.items.find((c) => c.id === inStock.id)).toEqual({
        id: inStock.id,
        name: 'In stock',
        imageUrl: null,
        price: '250.00',
        priceFrom: false,
        soldOut: false,
      });
      expectNothingPrivate(page);
    });

    it('pages at 24, and a page past the end is empty with the real total', async () => {
      const owner = await ownerWithStore(t);
      for (let i = 0; i < 25; i += 1) {
        await createProduct(t.db, owner.storeId, { createdAt: new Date(Date.UTC(2026, 10, 1, 0, i)) });
      }
      const first = (await list(owner.store.slug).expect(200)).body as Page<StorefrontProductCard>;
      const second = (await list(owner.store.slug, '?page=2').expect(200)).body as Page<StorefrontProductCard>;
      expect(first.items).toHaveLength(24);
      expect(second.items).toHaveLength(1);
      expect(new Set([...first.items, ...second.items].map((c) => c.id)).size).toBe(25);
      const past = (await list(owner.store.slug, '?page=9').expect(200)).body;
      expect(past).toEqual({ items: [], page: 9, pageSize: 24, total: 25 });
    });

    it('shows an empty store as an empty first page', async () => {
      const owner = await ownerWithStore(t);
      const body = (await list(owner.store.slug).expect(200)).body;
      expect(body).toEqual({ items: [], page: 1, pageSize: 24, total: 0 });
    });
  });

  describe('US2: the product page', () => {
    it('lists only for-sale pairs with their price and stock label', async () => {
      const owner = await ownerWithStore(t);
      const s = owner.storeId;
      const product = await createProduct(t.db, s, {
        name: 'Linen shirt',
        description: 'Soft linen',
        variants: [
          { size: 'S', color: 'Black', physical: 10 },
          { size: 'M', color: 'Black', physical: 2 },
          { size: 'S', color: 'White', physical: 0, price: '380.00' },
          { size: 'M', color: 'White', physical: 4, reserved: 2 },
          { size: 'L', color: 'White', physical: 9, status: 'Archived' },
        ],
      });
      const general = await addImage(t.db, s, product.id, { sortOrder: 2 });
      const black = await addImage(t.db, s, product.id, { color: 'black', sortOrder: 0 });

      const response = await newAgent(t)
        .get(`/api/public/stores/${owner.store.slug}/products/${product.id}`)
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-cache');
      const body = response.body as StorefrontProduct;
      expect(body).toMatchObject({
        id: product.id,
        name: 'Linen shirt',
        description: 'Soft linen',
        categoryId: null,
        sizes: ['S', 'M'],
        colors: ['Black', 'White'],
        soldOut: false,
      });
      expect(body.variants.map((v) => [v.size, v.color, v.price, v.stock])).toEqual([
        ['S', 'Black', '250.00', { state: 'in_stock' }],
        ['M', 'Black', '250.00', { state: 'low', left: 2 }],
        ['S', 'White', '380.00', { state: 'sold_out' }],
        ['M', 'White', '250.00', { state: 'low', left: 2 }],
      ]);
      expect(body.variants[0].stock).not.toHaveProperty('left');
      expect(body.images).toEqual([
        { id: general.id, url: general.url, color: null },
        { id: black.id, url: black.url, color: 'Black' },
      ]);
      expectNothingPrivate(body);
    });

    it('uses the store’s own low-stock threshold', async () => {
      const owner = await ownerWithStore(t);
      await t.db.query(`UPDATE stores SET low_stock_threshold = 5 WHERE id = $1`, [owner.storeId]);
      const product = await createProduct(t.db, owner.storeId, { variants: [{ physical: 5 }] });
      const body = (
        await newAgent(t).get(`/api/public/stores/${owner.store.slug}/products/${product.id}`).expect(200)
      ).body as StorefrontProduct;
      expect(body.variants[0].stock).toEqual({ state: 'low', left: 5 });
    });
  });

  describe('US3: categories and search', () => {
    it('lists active categories with a shown product, in order, and filters by one', async () => {
      const owner = await ownerWithStore(t);
      const s = owner.storeId;
      const shirts = await createCategory(t.db, s, { name: 'قمصان', sortOrder: 1 });
      const pants = await createCategory(t.db, s, { name: 'بناطيل', sortOrder: 2 });
      const hidden = await createCategory(t.db, s, { name: 'تخفيضات', status: 'Hidden', sortOrder: 0 });
      await createCategory(t.db, s, { name: 'فارغ', sortOrder: 0 });
      const archivedOnly = await createCategory(t.db, s, { name: 'مؤرشف', sortOrder: 0 });
      const shirt = await createProduct(t.db, s, { name: 'قميص أبيض', categoryId: shirts });
      await createProduct(t.db, s, { name: 'Linen pants', categoryId: pants });
      const onSale = await createProduct(t.db, s, { name: 'Sale shirt', categoryId: hidden });
      await createProduct(t.db, s, { categoryId: archivedOnly, status: 'Archived' });

      const categories = (
        await newAgent(t).get(`/api/public/stores/${owner.store.slug}/categories`).expect(200)
      ).body as StorefrontCategory[];
      expect(categories).toEqual([
        { id: shirts, name: 'قمصان' },
        { id: pants, name: 'بناطيل' },
      ]);

      const filtered = (await list(owner.store.slug, `?category=${shirts}`).expect(200)).body;
      expect(filtered).toMatchObject({ total: 1, items: [{ id: shirt.id }] });

      // A hidden category only leaves the list; its products stay for sale (US3 scenario 3).
      const all = (await list(owner.store.slug).expect(200)).body as Page<StorefrontProductCard>;
      expect(all.items.map((c) => c.id)).toContain(onSale.id);
      const searched = (await list(owner.store.slug, `?q=${encodeURIComponent('sale')}`).expect(200)).body;
      expect(searched).toMatchObject({ total: 1, items: [{ id: onSale.id }] });
    });

    it('finds Arabic names whatever the hamza, and survives hand-edited queries', async () => {
      const owner = await ownerWithStore(t);
      const shirt = await createProduct(t.db, owner.storeId, { name: 'قميص أبيض' });
      await createProduct(t.db, owner.storeId, { name: 'Linen pants' });

      const found = (await list(owner.store.slug, `?q=${encodeURIComponent('ابيض')}`).expect(200)).body;
      expect(found).toMatchObject({ total: 1, items: [{ id: shirt.id }] });

      await list(owner.store.slug, `?q=${'x'.repeat(150)}`).expect(200);
      const loose = (await list(owner.store.slug, '?page=abc&category=shirts').expect(200)).body;
      expect(loose).toMatchObject({ page: 1, total: 2 });
    });
  });

  describe('US5: not found', () => {
    it('answers store_not_found alike for an unknown, malformed, or disabled store', async () => {
      const owner = await ownerWithStore(t);
      await t.db.query(`UPDATE stores SET status = 'Disabled' WHERE id = $1`, [owner.storeId]);
      const bodies = [];
      for (const slug of ['no-such-store-here', 'Not_A_Slug!', owner.store.slug]) {
        for (const path of ['products', 'categories', 'products/6f1c1d2e-8b0a-4c39-9a51-3f3b8f1d2c4e']) {
          const response = await newAgent(t).get(`/api/public/stores/${slug}/${path}`).expect(404);
          bodies.push(response.body);
        }
      }
      for (const body of bodies) expect(body).toEqual(bodies[0]);
      expect(bodies[0].code).toBe('store_not_found');
    });

    it('answers product_not_found alike for a bad, missing, archived, or unsellable product', async () => {
      const owner = await ownerWithStore(t);
      const archived = await createProduct(t.db, owner.storeId, { status: 'Archived' });
      const noVariant = await createProduct(t.db, owner.storeId, { variants: [{ status: 'Archived' }] });
      const bodies = [];
      for (const id of ['not-a-uuid', '6f1c1d2e-8b0a-4c39-9a51-3f3b8f1d2c4e', archived.id, noVariant.id]) {
        const response = await newAgent(t)
          .get(`/api/public/stores/${owner.store.slug}/products/${id}`)
          .expect(404);
        bodies.push(response.body);
      }
      for (const body of bodies) expect(body).toEqual(bodies[0]);
      expect(bodies[0].code).toBe('product_not_found');
    });

    it('a signed-in member of the same store gets exactly what a customer gets (FR-003)', async () => {
      const owner = await ownerWithStore(t);
      const product = await createProduct(t.db, owner.storeId);
      for (const path of ['products', 'categories', `products/${product.id}`]) {
        const url = `/api/public/stores/${owner.store.slug}/${path}`;
        const anonymous = await newAgent(t).get(url).expect(200);
        const asOwner = await owner.agent.get(url).expect(200);
        expect(asOwner.body).toEqual(anonymous.body);
      }
    });
  });
});
