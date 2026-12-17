import type { ProductDetail, VariantStock } from '@orderflow/shared';
import { randomUUID } from 'node:crypto';
import { bootApp, type TestApp } from './support/app';
import { employeeOf, ownerWithStore } from './support/accounts';

/**
 * Stock through the admin API (specs/003-product-catalog,
 * contracts/http-api.md § Stock): opening balances (US2), goods receipts
 * (US3), and adjustments (US7).
 */
describe('Stock (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  type Owner = Awaited<ReturnType<typeof ownerWithStore>>;

  let skuCounter = 0;
  async function product(owner: Owner, variants: object[] = [{ size: 'M' }, { size: 'L' }]): Promise<ProductDetail> {
    const prefix = `ST${Date.now().toString(36).toUpperCase()}${(skuCounter += 1)}`;
    const body = {
      name: 'Linen shirt',
      basePrice: '400',
      variants: variants.map((variant, index) => ({ sku: `${prefix}-${index}`, ...variant })),
    };
    const response = await owner.agent.post('/api/admin/products').send(body).expect(201);
    return response.body as ProductDetail;
  }

  async function denials(storeId: string, key: string): Promise<number> {
    const { rows } = await t.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM permission_denials WHERE store_id = $1 AND permission_key = $2`,
      [storeId, key],
    );
    return rows[0].n;
  }

  async function movements(variantId: string) {
    const { rows } = await t.db.query<{
      movement_type: string;
      quantity: number;
      reason: string;
      reference_type: string | null;
      reference_id: string | null;
    }>(
      `SELECT movement_type, quantity, reason, reference_type, reference_id
         FROM stock_movements WHERE variant_id = $1 ORDER BY created_at, id`,
      [variantId],
    );
    return rows;
  }

  describe('US2: opening balance', () => {
    it('records one opening and answers the balance; a second answers 409 opening_exists', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      const response = await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 10 }).expect(201);
      const stock = response.body as VariantStock;
      expect(stock).toMatchObject({ variantId: m.id, sku: m.sku, physical: 10, reserved: 0, available: 10 });
      expect(stock.movements.items).toHaveLength(1);
      expect(stock.movements.items[0]).toMatchObject({ type: 'Opening', quantity: 10, reason: 'Opening balance' });

      const again = await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 3 }).expect(409);
      expect(again.body).toMatchObject({ code: 'opening_exists' });
      expect(await movements(m.id)).toHaveLength(1);
    });

    it('refuses an opening after a receipt', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      await owner.agent
        .post('/api/admin/stock/receipts')
        .send({ lines: [{ variantId: m.id, quantity: 2 }] })
        .expect(201);
      const response = await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 5 }).expect(409);
      expect(response.body).toMatchObject({ code: 'opening_exists' });
    });

    it('writes nothing for an opening of 0', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      const response = await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 0 }).expect(201);
      expect(response.body).toMatchObject({ physical: 0, movements: { items: [], total: 0 } });
      expect(await movements(m.id)).toHaveLength(0);
    });

    it('lists movements newest first, with the person and reason', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 4 }).expect(201);
      await owner.agent
        .post('/api/admin/stock/receipts')
        .send({ note: 'Supplier A #118', lines: [{ variantId: m.id, quantity: 6 }] })
        .expect(201);
      const staff = await employeeOf(t, owner);
      const response = await staff.agent.get(`/api/admin/variants/${m.id}/stock`).expect(200);
      const stock = response.body as VariantStock;
      expect(stock.physical).toBe(10);
      expect(stock.movements.items.map((item) => [item.type, item.quantity, item.reason])).toEqual([
        ['Receipt', 6, 'Supplier A #118'],
        ['Opening', 4, 'Opening balance'],
      ]);
      expect(stock.movements.items[0].createdBy).toEqual({ id: owner.userId, email: owner.email });
    });

    it('answers 404 for another store’s variant or a malformed id', async () => {
      const owner = await ownerWithStore(t);
      const other = await ownerWithStore(t);
      const [theirs] = (await product(other)).variants;
      await owner.agent.get(`/api/admin/variants/${theirs.id}/stock`).expect(404);
      await owner.agent.post(`/api/admin/variants/${theirs.id}/opening`).send({ quantity: 1 }).expect(404);
      await owner.agent.get('/api/admin/variants/not-a-uuid/stock').expect(404);
      expect(await movements(theirs.id)).toHaveLength(0);
    });

    it('refuses product creation with opening quantities without inventory.receive, and creates nothing', async () => {
      const owner = await ownerWithStore(t);
      const staff = await employeeOf(t, owner, ['catalog.manage']);
      const body = { name: 'Refused', basePrice: '10', variants: [{ sku: `NOPE-${Date.now()}`, openingQuantity: 5 }] };
      const response = await staff.agent.post('/api/admin/products').send(body).expect(403);
      expect(response.body).toMatchObject({ code: 'permission_denied', fields: { permission: 'inventory.receive' } });
      expect(await denials(owner.storeId, 'inventory.receive')).toBe(1);
      const { rows } = await t.db.query(`SELECT 1 FROM products WHERE store_id = $1`, [owner.storeId]);
      expect(rows).toHaveLength(0);
    });

    it('creates the product and its openings together with the permission', async () => {
      const owner = await ownerWithStore(t);
      const staff = await employeeOf(t, owner, ['catalog.manage', 'inventory.receive']);
      const prefix = `OPEN${Date.now()}`;
      const body = {
        name: 'Hoodie',
        basePrice: '600',
        variants: [
          { sku: `${prefix}-M`, size: 'M', openingQuantity: 10 },
          { sku: `${prefix}-L`, size: 'L', openingQuantity: 0 },
        ],
      };
      const response = await staff.agent.post('/api/admin/products').send(body).expect(201);
      const [m, l] = (response.body as ProductDetail).variants;
      expect(m).toMatchObject({ physical: 10, available: 10, hasOpening: true, hasHistory: true });
      expect(l).toMatchObject({ physical: 0, hasOpening: false, hasHistory: false });
      expect(await movements(l.id)).toHaveLength(0);
    });
  });

  describe('US3: goods receipt', () => {
    it('records every line under one reference, with the note as reason', async () => {
      const owner = await ownerWithStore(t);
      const [m, l] = (await product(owner)).variants;
      const response = await owner.agent
        .post('/api/admin/stock/receipts')
        .send({ note: ' Supplier A #118 ', lines: [{ variantId: m.id, quantity: 5 }, { variantId: l.id, quantity: 3 }] })
        .expect(201);
      expect(response.body).toEqual({ receiptId: expect.any(String), movements: 2 });
      const [first] = await movements(m.id);
      const [second] = await movements(l.id);
      for (const [row, quantity] of [[first, 5], [second, 3]] as const) {
        expect(row).toEqual({
          movement_type: 'Receipt',
          quantity,
          reason: 'Supplier A #118',
          reference_type: 'GoodsReceipt',
          reference_id: response.body.receiptId,
        });
      }
    });

    it('uses "Goods receipt" when the note is empty', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      await owner.agent
        .post('/api/admin/stock/receipts')
        .send({ note: '', lines: [{ variantId: m.id, quantity: 1 }] })
        .expect(201);
      expect((await movements(m.id))[0].reason).toBe('Goods receipt');
    });

    it('answers 400 duplicate_variant for the same variant twice', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      const response = await owner.agent
        .post('/api/admin/stock/receipts')
        .send({ lines: [{ variantId: m.id, quantity: 1 }, { variantId: m.id, quantity: 2 }] })
        .expect(400);
      expect(response.body.fields).toMatchObject({ 'lines.1.variantId': 'duplicate_variant' });
    });

    it('answers 404 for a line with another store’s variant, and saves nothing', async () => {
      const owner = await ownerWithStore(t);
      const other = await ownerWithStore(t);
      const [mine] = (await product(owner)).variants;
      const [theirs] = (await product(other)).variants;
      await owner.agent
        .post('/api/admin/stock/receipts')
        .send({ lines: [{ variantId: mine.id, quantity: 1 }, { variantId: theirs.id, quantity: 1 }] })
        .expect(404);
      await owner.agent
        .post('/api/admin/stock/receipts')
        .send({ lines: [{ variantId: randomUUID(), quantity: 1 }] })
        .expect(404);
      expect(await movements(mine.id)).toHaveLength(0);
      expect(await movements(theirs.id)).toHaveLength(0);
    });

    it('accepts an archived variant', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      await t.db.query(`UPDATE product_variants SET status = 'Archived' WHERE id = $1`, [m.id]);
      await owner.agent
        .post('/api/admin/stock/receipts')
        .send({ lines: [{ variantId: m.id, quantity: 2 }] })
        .expect(201);
    });

    it('refuses a member without inventory.receive, on record', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      const staff = await employeeOf(t, owner, ['catalog.manage']);
      await staff.agent
        .post('/api/admin/stock/receipts')
        .send({ lines: [{ variantId: m.id, quantity: 1 }] })
        .expect(403);
      expect(await denials(owner.storeId, 'inventory.receive')).toBe(1);
    });
  });

  describe('US7: adjustment', () => {
    it('applies a signed adjustment with its reason', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 12 }).expect(201);
      const response = await owner.agent
        .post(`/api/admin/variants/${m.id}/adjustments`)
        .send({ quantity: -10, reason: 'Recount after flood' })
        .expect(201);
      const stock = response.body as VariantStock;
      expect(stock).toMatchObject({ physical: 2, available: 2 });
      expect(stock.movements.items.map((item) => [item.type, item.quantity])).toEqual([
        ['Adjustment', -10],
        ['Opening', 12],
      ]);
    });

    it.each([
      [{ quantity: 0, reason: 'Recount' }, 'quantity'],
      [{ quantity: 2 }, 'reason'],
      [{ quantity: 2, reason: 'ok' }, 'reason'],
    ])('answers 400 for %j', async (body, field) => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      const response = await owner.agent.post(`/api/admin/variants/${m.id}/adjustments`).send(body).expect(400);
      expect(Object.keys(response.body.fields)).toContain(field);
    });

    it('answers 409 below_reserved and writes nothing', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      await owner.agent.post(`/api/admin/variants/${m.id}/opening`).send({ quantity: 5 }).expect(201);
      // Reservations arrive in week 7; the owner role sets one up directly.
      await t.db.query(`UPDATE inventory SET reserved_quantity = 4 WHERE variant_id = $1`, [m.id]);
      const response = await owner.agent
        .post(`/api/admin/variants/${m.id}/adjustments`)
        .send({ quantity: -2, reason: 'Damaged in store' })
        .expect(409);
      expect(response.body).toMatchObject({ code: 'below_reserved' });
      expect(await movements(m.id)).toHaveLength(1);
    });

    it('refuses a member with inventory.receive but not inventory.adjust, on record', async () => {
      const owner = await ownerWithStore(t);
      const [m] = (await product(owner)).variants;
      const staff = await employeeOf(t, owner, ['inventory.receive']);
      await staff.agent
        .post(`/api/admin/variants/${m.id}/adjustments`)
        .send({ quantity: 1, reason: 'Found one' })
        .expect(403);
      expect(await denials(owner.storeId, 'inventory.adjust')).toBe(1);
    });
  });
});
