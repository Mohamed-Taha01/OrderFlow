import type { CategorySummary, ProductDetail } from '@orderflow/shared';
import { createProduct } from './support/storefront';
import { bootApp, type TestApp } from './support/app';
import { employeeOf, ownerWithStore } from './support/accounts';

/**
 * The catalog through the admin API (specs/003-product-catalog,
 * contracts/http-api.md § Products, § Variants).
 */
describe('Catalog (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  const tee = (skuPrefix: string) => ({
    name: 'Cotton tee',
    description: 'Soft cotton',
    basePrice: '250',
    variants: [
      { sku: `${skuPrefix}-BLK-S`, size: 'S', color: 'Black' },
      { sku: `${skuPrefix}-BLK-M`, size: 'M', color: 'Black' },
      { sku: `${skuPrefix}-BLK-L`, size: 'L', color: 'Black', priceOverride: '275' },
      { sku: `${skuPrefix}-WHT-S`, size: 'S', color: 'White' },
      { sku: `${skuPrefix}-WHT-M`, size: 'M', color: 'White' },
    ],
  });

  async function denials(storeId: string, key: string): Promise<number> {
    const { rows } = await t.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM permission_denials WHERE store_id = $1 AND permission_key = $2`,
      [storeId, key],
    );
    return rows[0].n;
  }

  describe('US1: create a product with its variants', () => {
    it('creates the product and five variants, each priced and with a zero stock row', async () => {
      const owner = await ownerWithStore(t);
      const response = await owner.agent.post('/api/admin/products').send(tee('US1A')).expect(201);
      const product = response.body as ProductDetail;

      expect(product).toMatchObject({
        name: 'Cotton tee',
        description: 'Soft cotton',
        basePrice: '250.00',
        status: 'Published',
        categoryId: null,
        images: [],
      });
      expect(product.colors).toEqual([
        { color: 'Black', hasImage: false },
        { color: 'White', hasImage: false },
      ]);
      expect(product.variants).toHaveLength(5);
      const large = product.variants.find((v) => v.sku === 'US1A-BLK-L');
      expect(large).toMatchObject({ priceOverride: '275.00', price: '275.00', forSale: true });
      const small = product.variants.find((v) => v.sku === 'US1A-BLK-S');
      expect(small).toMatchObject({
        priceOverride: null,
        price: '250.00',
        physical: 0,
        reserved: 0,
        available: 0,
        hasHistory: false,
        hasOpening: false,
      });
    });

    it('normalizes SKUs as the database stores them', async () => {
      const owner = await ownerWithStore(t);
      const body = { name: 'Cap', basePrice: '90', variants: [{ sku: ' us1b-cap ' }] };
      const response = await owner.agent.post('/api/admin/products').send(body).expect(201);
      expect(response.body.variants[0]).toMatchObject({ sku: 'US1B-CAP', size: null, color: null });
    });

    it('answers 409 naming the row when a SKU is taken, and creates nothing', async () => {
      const owner = await ownerWithStore(t);
      await owner.agent.post('/api/admin/products').send(tee('US1C')).expect(201);
      const clash = {
        name: 'Second tee',
        basePrice: '100',
        variants: [{ sku: 'US1C-NEW', size: 'XL' }, { sku: 'US1C-BLK-M', size: 'XXL' }],
      };
      const response = await owner.agent.post('/api/admin/products').send(clash).expect(409);
      expect(response.body).toMatchObject({ fields: { 'variants.1.sku': 'taken' } });

      const { rows } = await t.db.query(
        `SELECT 1 FROM products WHERE store_id = $1 AND name = 'Second tee'`,
        [owner.storeId],
      );
      expect(rows).toHaveLength(0);
    });

    it('refuses a repeated size and color pair in the body with 400', async () => {
      const owner = await ownerWithStore(t);
      const body = {
        name: 'Tee',
        basePrice: '1',
        variants: [
          { sku: 'US1D-1', size: 'M', color: 'Black' },
          { sku: 'US1D-2', size: 'm', color: 'black' },
        ],
      };
      const response = await owner.agent.post('/api/admin/products').send(body).expect(400);
      expect(response.body.fields).toMatchObject({ 'variants.1.size': 'pair_duplicate' });
    });

    it('refuses a member without catalog.manage, and writes one denial', async () => {
      const owner = await ownerWithStore(t);
      const staff = await employeeOf(t, owner, ['orders.confirm']);
      await staff.agent.post('/api/admin/products').send(tee('US1E')).expect(403);
      expect(await denials(owner.storeId, 'catalog.manage')).toBe(1);
    });

    it('adds new variants next to the existing ones (US1 scenario 6)', async () => {
      const owner = await ownerWithStore(t);
      const created = await owner.agent.post('/api/admin/products').send(tee('US1F')).expect(201);
      const added = await owner.agent
        .post(`/api/admin/products/${created.body.id}/variants`)
        .send({ variants: [{ sku: 'US1F-RED-S', size: 'S', color: 'Red' }] })
        .expect(201);
      expect(added.body.variants).toHaveLength(6);
      expect(added.body.colors.map((c: { color: string }) => c.color)).toEqual(['Black', 'White', 'Red']);

      await owner.agent
        .post(`/api/admin/products/${created.body.id}/variants`)
        .send({ variants: [{ sku: 'US1F-DUP', size: 's', color: 'black' }] })
        .expect(409)
        .expect((response) => expect(response.body.fields).toEqual({ 'variants.0.size': 'taken' }));
    });
  });

  describe('US1: list, search, and read', () => {
    it('finds products by name and by SKU, page by page, newest first', async () => {
      const owner = await ownerWithStore(t);
      for (let i = 1; i <= 22; i += 1) {
        await owner.agent
          .post('/api/admin/products')
          .send({ name: `Item ${i}`, basePrice: String(i), variants: [{ sku: `LIST-${i}` }] })
          .expect(201);
      }

      const first = await owner.agent.get('/api/admin/products').expect(200);
      expect(first.body).toMatchObject({ page: 1, pageSize: 20, total: 22 });
      expect(first.body.items).toHaveLength(20);
      expect(first.body.items[0]).toMatchObject({
        name: 'Item 22',
        minPrice: '22.00',
        maxPrice: '22.00',
        variantCount: 1,
        available: 0,
        imageUrl: null,
        categoryName: null,
        status: 'Published',
      });
      const second = await owner.agent.get('/api/admin/products?page=2').expect(200);
      expect(second.body.items).toHaveLength(2);

      const byName = await owner.agent.get('/api/admin/products?q=item 7').expect(200);
      expect(byName.body.items.map((p: { name: string }) => p.name)).toEqual(['Item 7']);
      const bySku = await owner.agent.get('/api/admin/products?q=list-13').expect(200);
      expect(bySku.body.items.map((p: { name: string }) => p.name)).toEqual(['Item 13']);
      const wildcard = await owner.agent.get('/api/admin/products?q=%25').expect(200);
      expect(wildcard.body.total).toBe(0);
    });

    it('treats % and _ in a search as letters', async () => {
      const owner = await ownerWithStore(t);
      await owner.agent
        .post('/api/admin/products')
        .send({ name: '50% off', basePrice: '1', variants: [{ sku: 'UND_1' }] })
        .expect(201);
      await owner.agent
        .post('/api/admin/products')
        .send({ name: '50 off', basePrice: '1', variants: [{ sku: 'UNDX1' }] })
        .expect(201);
      const underscore = await owner.agent.get('/api/admin/products?q=d_1').expect(200);
      expect(underscore.body.items.map((p: { name: string }) => p.name)).toEqual(['50% off']);
      const percent = await owner.agent.get('/api/admin/products?q=50%25').expect(200);
      expect(percent.body.items.map((p: { name: string }) => p.name)).toEqual(['50% off']);
    });

    it('lets any active member read, without catalog.manage', async () => {
      const owner = await ownerWithStore(t);
      const created = await owner.agent.post('/api/admin/products').send(tee('US1G')).expect(201);
      const staff = await employeeOf(t, owner, []);
      await staff.agent.get('/api/admin/products').expect(200);
      await staff.agent.get(`/api/admin/products/${created.body.id}`).expect(200);
      const picks = await staff.agent.get('/api/admin/variants?q=us1g-blk').expect(200);
      expect(picks.body.map((v: { sku: string }) => v.sku).sort()).toEqual([
        'US1G-BLK-L',
        'US1G-BLK-M',
        'US1G-BLK-S',
      ]);
      expect(picks.body[0]).toMatchObject({ productName: 'Cotton tee', physical: 0, status: 'Published' });
    });

    it('picks only variants for sale with forSale=true, with price and exact availability (specs/006 R7)', async () => {
      const owner = await ownerWithStore(t);
      const sold = await createProduct(t.db, owner.storeId, {
        name: 'FS shirt',
        basePrice: '450.00',
        variants: [
          { size: 'M', physical: 5, reserved: 2 },
          { size: 'L', price: '500.00', physical: 1 },
          { size: 'S', status: 'Archived', physical: 3 },
        ],
      });
      await createProduct(t.db, owner.storeId, { name: 'FS hidden', status: 'Archived', variants: [{ physical: 2 }] });
      const all = await owner.agent.get('/api/admin/variants?q=FS').expect(200);
      expect(all.body).toHaveLength(4);
      const picks = await owner.agent.get('/api/admin/variants?q=FS&forSale=true').expect(200);
      expect(
        picks.body
          .map((v: { variantId?: string; id: string; size: string; unitPrice: string; available: number }) => [v.size, v.unitPrice, v.available])
          .sort(),
      ).toEqual([
        ['L', '500.00', 1],
        ['M', '450.00', 3],
      ]);
      expect(picks.body.every((v: { id: string }) => sold.variantIds.includes(v.id))).toBe(true);
    });

    it('answers 404 for a product of another store, or an id that is not a uuid', async () => {
      const a = await ownerWithStore(t);
      const b = await ownerWithStore(t);
      const created = await b.agent.post('/api/admin/products').send(tee('US1H')).expect(201);
      await a.agent.get(`/api/admin/products/${created.body.id}`).expect(404);
      await a.agent.get('/api/admin/products/not-a-uuid').expect(404);
      await a.agent
        .post(`/api/admin/products/${created.body.id}/variants`)
        .send({ variants: [{ sku: 'US1H-X' }] })
        .expect(404);
    });
  });

  describe('US5: categories', () => {
    type Owner = Awaited<ReturnType<typeof ownerWithStore>>;
    const create = (owner: Owner, name: string) =>
      owner.agent.post('/api/admin/categories').send({ name }).expect(201).then((r) => r.body as CategorySummary);

    it('places a new category last, and refuses a name already used, ignoring case and spaces', async () => {
      const owner = await ownerWithStore(t);
      const shirts = await create(owner, 'Shirts');
      const pants = await create(owner, 'Pants');
      expect([shirts.sortOrder, pants.sortOrder]).toEqual([0, 1]);
      const clash = await owner.agent.post('/api/admin/categories').send({ name: ' shirts ' }).expect(409);
      expect(clash.body).toMatchObject({ fields: { name: 'taken' } });
    });

    it('reorders a full list, and refuses a partial or foreign one', async () => {
      const owner = await ownerWithStore(t);
      const other = await ownerWithStore(t);
      const a = await create(owner, 'A');
      const b = await create(owner, 'B');
      const theirs = await create(other, 'Theirs');
      await owner.agent.put('/api/admin/categories/order').send({ ids: [a.id] }).expect(400);
      await owner.agent.put('/api/admin/categories/order').send({ ids: [b.id, theirs.id] }).expect(404);
      await owner.agent.put('/api/admin/categories/order').send({ ids: [b.id, a.id] }).expect(204);
      const list = (await owner.agent.get('/api/admin/categories').expect(200)).body as CategorySummary[];
      expect(list.map((category) => category.name)).toEqual(['B', 'A']);
    });

    it('hides a category without touching its products, and deletes only an empty one', async () => {
      const owner = await ownerWithStore(t);
      const shirts = await create(owner, 'Shirts');
      const pants = await create(owner, 'Pants');
      const body = { ...tee('US5C'), categoryId: shirts.id };
      const product = (await owner.agent.post('/api/admin/products').send(body).expect(201)).body as ProductDetail;

      const hidden = await owner.agent.patch(`/api/admin/categories/${shirts.id}`).send({ status: 'Hidden' }).expect(200);
      expect(hidden.body).toMatchObject({ status: 'Hidden', productCount: 1 });
      const after = await owner.agent.get(`/api/admin/products/${product.id}`).expect(200);
      expect(after.body).toMatchObject({ status: 'Published', categoryId: shirts.id });

      const inUse = await owner.agent.delete(`/api/admin/categories/${shirts.id}`).expect(409);
      expect(inUse.body).toMatchObject({ code: 'category_in_use' });
      await owner.agent.delete(`/api/admin/categories/${pants.id}`).expect(204);
    });

    it('answers 404 for a product created with another store’s category', async () => {
      const owner = await ownerWithStore(t);
      const other = await ownerWithStore(t);
      const theirs = await create(other, 'Theirs');
      await owner.agent
        .post('/api/admin/products')
        .send({ ...tee('US5D'), categoryId: theirs.id })
        .expect(404);
    });
  });

  describe('US6: edit, archive, restore, delete', () => {
    async function withProduct(prefix: string) {
      const owner = await ownerWithStore(t);
      const product = (await owner.agent.post('/api/admin/products').send(tee(prefix)).expect(201)).body as ProductDetail;
      return { owner, product, bySku: (sku: string) => product.variants.find((v) => v.sku === `${prefix}-${sku}`)! };
    }

    it('moves variants without their own price when the base price changes', async () => {
      const { owner, product, bySku } = await withProduct('US6A');
      const response = await owner.agent.patch(`/api/admin/products/${product.id}`).send({ basePrice: '300' }).expect(200);
      const variants = (response.body as ProductDetail).variants;
      expect(variants.find((v) => v.id === bySku('BLK-S').id)!.price).toBe('300.00');
      expect(variants.find((v) => v.id === bySku('BLK-L').id)!.price).toBe('275.00');
    });

    it('archives and restores a variant and the product without touching stock', async () => {
      const { owner, product, bySku } = await withProduct('US6B');
      const m = bySku('BLK-M');
      await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 6 }).expect(201);
      const archived = await owner.agent.patch(`/api/admin/variants/${m.id}`).send({ status: 'Archived' }).expect(200);
      expect(archived.body).toMatchObject({ status: 'Archived', forSale: false, physical: 6 });

      const productArchived = await owner.agent
        .patch(`/api/admin/products/${product.id}`)
        .send({ status: 'Archived' })
        .expect(200);
      expect((productArchived.body as ProductDetail).variants.every((v) => !v.forSale)).toBe(true);

      const restored = await owner.agent
        .patch(`/api/admin/products/${product.id}`)
        .send({ status: 'Published' })
        .expect(200);
      const variants = (restored.body as ProductDetail).variants;
      expect(variants.find((v) => v.id === m.id)).toMatchObject({ forSale: false, physical: 6 });
      expect(variants.filter((v) => v.id !== m.id).every((v) => v.forSale)).toBe(true);
    });

    it('freezes size and color after a movement, but not the SKU or price', async () => {
      const { owner, bySku } = await withProduct('US6C');
      const m = bySku('BLK-M');
      await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 1 }).expect(201);
      const frozen = await owner.agent.patch(`/api/admin/variants/${m.id}`).send({ size: 'XL' }).expect(409);
      expect(frozen.body).toMatchObject({ code: 'variant_frozen' });
      const edited = await owner.agent
        .patch(`/api/admin/variants/${m.id}`)
        .send({ sku: 'us6c-new', priceOverride: '199' })
        .expect(200);
      expect(edited.body).toMatchObject({ sku: 'US6C-NEW', price: '199.00', size: 'M' });
      const clash = await owner.agent.patch(`/api/admin/variants/${m.id}`).send({ sku: 'US6C-BLK-S' }).expect(409);
      expect(clash.body).toMatchObject({ fields: { sku: 'taken' } });
    });

    it('deletes a variant only without history, with its balance row', async () => {
      const { owner, bySku } = await withProduct('US6D');
      const used = bySku('BLK-M');
      const unused = bySku('WHT-M');
      await owner.agent.post(`/api/admin/variants/${used.id}/opening`).send({ quantity: 1 }).expect(201);
      const refused = await owner.agent.delete(`/api/admin/variants/${used.id}`).expect(409);
      expect(refused.body).toMatchObject({ code: 'variant_has_history' });
      await owner.agent.delete(`/api/admin/variants/${unused.id}`).expect(204);
      const { rows } = await t.db.query(`SELECT 1 FROM inventory WHERE variant_id = $1`, [unused.id]);
      expect(rows).toHaveLength(0);
    });

    it('deletes a product only when no variant has history', async () => {
      const { owner, product, bySku } = await withProduct('US6E');
      await owner.agent.post(`/api/admin/variants/${bySku('BLK-S').id}/opening`).send({ quantity: 2 }).expect(201);
      await owner.agent.delete(`/api/admin/products/${product.id}`).expect(409);

      const fresh = await withProduct('US6F');
      await fresh.owner.agent.delete(`/api/admin/products/${fresh.product.id}`).expect(204);
      await fresh.owner.agent.get(`/api/admin/products/${fresh.product.id}`).expect(404);
    });
  });
});
