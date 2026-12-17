import { randomUUID } from 'node:crypto';
import type { CartChangedBody, CartQuote, OrderConfirmation } from '@orderflow/shared';
import { ownerWithStore } from './support/accounts';
import { bootApp, newAgent, type TestApp } from './support/app';
import {
  checkoutBody,
  countRows,
  type Line,
  quoteBody,
  setBasePrice,
  setShippingFee,
  stockSnapshot,
} from './support/checkout';
import { allKeys, createProduct, NEVER_EXPOSED, setStock } from './support/storefront';

/**
 * The storefront cart and guest checkout (specs/005-storefront-checkout,
 * contracts/http-api.md), against the real database as orderflow_api, so RLS
 * applies to every request. Every refusal is checked to write nothing.
 */
describe('Checkout (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  /** A store with Shirt (black M: 3 at 450) and Trousers (one variant at 300, 20 in stock). */
  async function shop() {
    const owner = await ownerWithStore(t);
    const shirt = await createProduct(t.db, owner.storeId, {
      name: 'Shirt',
      basePrice: '450.00',
      variants: [{ size: 'M', color: 'Black', physical: 3 }, { size: 'S', color: 'White', physical: 0 }],
    });
    const trousers = await createProduct(t.db, owner.storeId, {
      name: 'Trousers',
      variants: [{ size: null, color: null, price: '300.00', physical: 20 }],
    });
    return {
      slug: owner.store.slug,
      storeId: owner.storeId,
      shirt,
      trousers,
      blackM: shirt.variantIds[0],
      whiteS: shirt.variantIds[1],
      trouser: trousers.variantIds[0],
    };
  }

  const quote = async (slug: string, lines: Line[]) =>
    (await newAgent(t).post(`/api/public/stores/${slug}/cart`).send(quoteBody(lines)).expect(200)).body as CartQuote;

  const place = (slug: string, body: unknown, agent = newAgent(t)) =>
    agent.post(`/api/public/stores/${slug}/orders`).send(body as object);

  describe('US1: the quote', () => {
    it('prices the cart with the store fee, writes nothing, and exposes nothing private', async () => {
      const s = await shop();
      await setShippingFee(t.db, s.storeId, '50.00');
      const before = { rows: await countRows(t.db, s.storeId), stock: await stockSnapshot(t.db, s.storeId) };

      const response = await newAgent(t)
        .post(`/api/public/stores/${s.slug}/cart`)
        .send(quoteBody([{ variantId: s.blackM, quantity: 2 }, { variantId: s.trouser, quantity: 1 }]))
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const body = response.body as CartQuote;
      expect(body).toMatchObject({ subtotal: '1200.00', shippingFee: '50.00', total: '1250.00', ready: true });
      expect(body.lines[0]).toMatchObject({
        productId: s.shirt.id,
        name: 'Shirt',
        size: 'M',
        color: 'Black',
        unitPrice: '450.00',
        lineTotal: '900.00',
        stock: { state: 'low', left: 3 },
        problem: null,
      });
      const keys = allKeys(body);
      for (const key of NEVER_EXPOSED) expect(keys).not.toContain(key);

      expect(await countRows(t.db, s.storeId)).toEqual(before.rows);
      expect(await stockSnapshot(t.db, s.storeId)).toEqual(before.stock);
    });

    it('marks archived, unknown, and foreign variants unavailable, and sold out or not enough', async () => {
      const s = await shop();
      const other = await shop();
      const archived = await createProduct(t.db, s.storeId, { status: 'Archived' });
      const archivedVariant = await createProduct(t.db, s.storeId, { variants: [{ status: 'Archived' }] });

      const body = await quote(s.slug, [
        { variantId: archived.variantIds[0], quantity: 1 },
        { variantId: archivedVariant.variantIds[0], quantity: 1 },
        { variantId: randomUUID(), quantity: 1 },
        { variantId: other.trouser, quantity: 1 },
        { variantId: s.whiteS, quantity: 1 },
        { variantId: s.blackM, quantity: 4 },
      ]);
      expect(body.lines.map((line) => line.problem)).toEqual([
        'unavailable',
        'unavailable',
        'unavailable',
        'unavailable',
        'sold_out',
        'not_enough',
      ]);
      for (const line of body.lines.slice(0, 4)) {
        expect(line).toMatchObject({ productId: null, name: null, unitPrice: null, stock: null });
      }
      expect(body).toMatchObject({ subtotal: '0.00', ready: false });
    });

    it('refuses a malformed cart, and answers store_not_found for a disabled store', async () => {
      const s = await shop();
      const twice = [
        { variantId: s.blackM, quantity: 1 },
        { variantId: s.blackM, quantity: 1 },
      ];
      await newAgent(t).post(`/api/public/stores/${s.slug}/cart`).send(quoteBody(twice)).expect(400);
      const many = Array.from({ length: 21 }, () => ({ variantId: randomUUID(), quantity: 1 }));
      await newAgent(t).post(`/api/public/stores/${s.slug}/cart`).send(quoteBody(many)).expect(400);

      await t.db.query(`UPDATE stores SET status = 'Disabled' WHERE id = $1`, [s.storeId]);
      const gone = await newAgent(t)
        .post(`/api/public/stores/${s.slug}/cart`)
        .send(quoteBody([{ variantId: s.blackM, quantity: 1 }]))
        .expect(404);
      expect(gone.body.code).toBe('store_not_found');
    });
  });

  describe('US3: refusals write nothing', () => {
    async function expectNothingWritten(storeId: string, before: Awaited<ReturnType<typeof countRows>>) {
      expect(await countRows(t.db, storeId)).toEqual(before);
    }

    it('answers 400 with the fields to fix', async () => {
      const s = await shop();
      const priced = await quote(s.slug, [{ variantId: s.blackM, quantity: 1 }]);
      const before = await countRows(t.db, s.storeId);

      const cases: [Parameters<typeof checkoutBody>[1], string, string][] = [
        [{ customer: { street: '' } }, 'customer.street', 'required'],
        [{ customer: { fullName: '   ' } }, 'customer.fullName', 'required'],
        [{ customer: { phone: '0101234' } }, 'customer.phone', 'invalid_phone'],
        [{ customer: { governorate: 'Atlantis' } }, 'customer.governorate', 'invalid_governorate'],
        [{ notes: 'ن'.repeat(501) }, 'notes', 'too_long'],
      ];
      for (const [overrides, field, code] of cases) {
        const response = await place(s.slug, checkoutBody(priced, overrides)).expect(400);
        expect(response.body).toMatchObject({ code: 'invalid_input', fields: { [field]: code } });
      }
      await expectNothingWritten(s.storeId, before);
    });

    it('answers 409 cart_changed with a fresh quote for every change since the summary', async () => {
      const s = await shop();
      const lines = [
        { variantId: s.blackM, quantity: 1 },
        { variantId: s.trouser, quantity: 1 },
      ];
      const shown = await quote(s.slug, lines);
      const before = await countRows(t.db, s.storeId);

      async function expectChanged(body: unknown, reason: string) {
        const response = await place(s.slug, body).expect(409);
        const changed = response.body as CartChangedBody;
        expect(changed.code).toBe('cart_changed');
        expect(changed.reasons).toContain(reason);
        expect(changed.quote.lines).toHaveLength(2);
      }

      await setBasePrice(t.db, s.shirt.id, '500.00');
      await expectChanged(checkoutBody(shown), 'price_changed');
      await setBasePrice(t.db, s.shirt.id, '450.00');

      await setShippingFee(t.db, s.storeId, '25.00');
      await expectChanged(checkoutBody(shown), 'fee_changed');
      await setShippingFee(t.db, s.storeId, '0.00');

      await expectChanged(
        checkoutBody(shown, { lines: [{ variantId: s.blackM, quantity: 5, unitPrice: '450.00' }, { variantId: s.trouser, quantity: 1, unitPrice: '300.00' }] }),
        'not_enough',
      );

      await setStock(t.db, s.blackM, 0);
      await expectChanged(checkoutBody(shown), 'sold_out');
      await setStock(t.db, s.blackM, 3);

      await t.db.query(`UPDATE product_variants SET status = 'Archived' WHERE id = $1`, [s.trouser]);
      await expectChanged(checkoutBody(shown), 'unavailable');

      await expectNothingWritten(s.storeId, before);
    });

    it('ignores a total, status, source, or store sent by the customer (US3-7)', async () => {
      const s = await shop();
      const other = await shop();
      const shown = await quote(s.slug, [{ variantId: s.trouser, quantity: 1 }]);
      const body = { ...checkoutBody(shown), total: '1.00', status: 'Ready', source: 'WhatsApp', storeId: other.storeId };
      const placed = (await place(s.slug, body).expect(201)).body as OrderConfirmation;
      expect(placed.total).toBe('300.00');

      const { rows } = await t.db.query(
        'SELECT store_id, source, order_status, total::text FROM orders WHERE order_number = $1',
        [placed.orderNumber],
      );
      expect(rows).toEqual([{ store_id: s.storeId, source: 'Storefront', order_status: 'AwaitingConfirmation', total: '300.00' }]);
      expect((await countRows(t.db, other.storeId)).orders).toBe(0);
    });

    it('answers store_not_found for a disabled store', async () => {
      const s = await shop();
      const shown = await quote(s.slug, [{ variantId: s.trouser, quantity: 1 }]);
      await t.db.query(`UPDATE stores SET status = 'Disabled' WHERE id = $1`, [s.storeId]);
      const response = await place(s.slug, checkoutBody(shown)).expect(404);
      expect(response.body.code).toBe('store_not_found');
      expect((await countRows(t.db, s.storeId)).orders).toBe(0);
    });
  });

  describe('US4: limits (FR-024)', () => {
    it('allows 3 orders an hour from one phone, then 429 too_many_orders writing nothing', async () => {
      const s = await shop();
      const shown = await quote(s.slug, [{ variantId: s.trouser, quantity: 1 }]);
      for (let i = 0; i < 3; i += 1) await place(s.slug, checkoutBody(shown)).expect(201);
      const before = await countRows(t.db, s.storeId);

      const refused = await place(s.slug, checkoutBody(shown, { customer: { phone: '+20 10 1234 5678' } })).expect(429);
      expect(refused.body.code).toBe('too_many_orders');
      expect(await countRows(t.db, s.storeId)).toEqual(before);

      await place(s.slug, checkoutBody(shown, { customer: { phone: '01112345678' } })).expect(201);
    });

    it('does not count an order older than an hour', async () => {
      const s = await shop();
      const shown = await quote(s.slug, [{ variantId: s.trouser, quantity: 1 }]);
      for (let i = 0; i < 3; i += 1) await place(s.slug, checkoutBody(shown)).expect(201);
      await t.db.query(
        `UPDATE orders SET created_at = now() - interval '61 minutes'
          WHERE id = (SELECT id FROM orders WHERE store_id = $1 ORDER BY created_at LIMIT 1)`,
        [s.storeId],
      );
      await place(s.slug, checkoutBody(shown)).expect(201);
    });

    it('allows 30 sends per 10 minutes from one address, then 429 too_many_requests', async () => {
      const s = await shop();
      const shown = await quote(s.slug, [{ variantId: s.trouser, quantity: 1 }]);
      const agent = newAgent(t);
      for (let i = 0; i < 30; i += 1) {
        const phone = `010${20000000 + i}`;
        await place(s.slug, checkoutBody(shown, { customer: { phone } }), agent).expect(201);
      }
      const before = await countRows(t.db, s.storeId);
      const refused = await place(s.slug, checkoutBody(shown, { customer: { phone: '01599999999' } }), agent).expect(429);
      expect(refused.body.code).toBe('too_many_requests');
      expect(await countRows(t.db, s.storeId)).toEqual(before);

      await place(s.slug, checkoutBody(shown, { customer: { phone: '01599999999' } })).expect(201);
    }, 60_000);
  });

  describe('US5: one order per checkout key (FR-023)', () => {
    it('answers a repeat with 200 and the same confirmation, and creates one order', async () => {
      const s = await shop();
      const shown = await quote(s.slug, [{ variantId: s.blackM, quantity: 2 }, { variantId: s.trouser, quantity: 1 }]);
      const body = checkoutBody(shown);
      const first = await place(s.slug, body).expect(201);
      const again = await place(s.slug, body).expect(200);
      expect(again.body).toEqual(first.body);
      expect((await countRows(t.db, s.storeId)).orders).toBe(1);
    });

    it('creates one order when two sends with one key arrive together', async () => {
      const s = await shop();
      const shown = await quote(s.slug, [{ variantId: s.trouser, quantity: 1 }]);
      const body = checkoutBody(shown);
      const [a, b] = await Promise.all([place(s.slug, body), place(s.slug, body)]);
      expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 201]);
      expect(a.body.orderNumber).toBe(b.body.orderNumber);
      expect((await countRows(t.db, s.storeId)).orders).toBe(1);
    });

    it('keeps the key usable after a refusal', async () => {
      const s = await shop();
      const shown = await quote(s.slug, [{ variantId: s.trouser, quantity: 1 }]);
      const body = checkoutBody(shown, { customer: { street: '' } });
      await place(s.slug, body).expect(400);
      await place(s.slug, { ...body, customer: { ...body.customer, street: 'شارع النصر' } }).expect(201);
    });
  });
});
