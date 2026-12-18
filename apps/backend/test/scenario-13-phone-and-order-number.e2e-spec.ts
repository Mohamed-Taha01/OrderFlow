import type { CartQuote, OrderConfirmation } from '@orderflow/shared';
import { employeeOf, ownerWithStore } from './support/accounts';
import { createBody } from './support/admin-orders';
import { bootApp, newAgent, type TestApp } from './support/app';
import { checkoutBody, quoteBody } from './support/checkout';
import { createProduct } from './support/storefront';

/**
 * plan.md §17 scenario 13 through the storefront (specs/005-storefront-checkout
 * FR-034): the same phone in any accepted form is one customer in a store,
 * and orders created at the same time receive different numbers. The
 * database half (the counter itself) is in test/db/scenario-13-order-number.
 * specs/006-admin-orders FR-041 adds manual orders to both halves.
 */
describe('Scenario 13: phone and order number, through checkout (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  const owners = new Map<string, Awaited<ReturnType<typeof ownerWithStore>>>();

  /** A member of the store with `orders.create_manual`. */
  const moderatorOf = (storeId: string) => employeeOf(t, owners.get(storeId)!, ['orders.create_manual']);

  async function shop(stock = 1000) {
    const owner = await ownerWithStore(t);
    const product = await createProduct(t.db, owner.storeId, { variants: [{ physical: stock }] });
    const shown = (
      await newAgent(t)
        .post(`/api/public/stores/${owner.store.slug}/cart`)
        .send(quoteBody([{ variantId: product.variantIds[0], quantity: 1 }]))
        .expect(200)
    ).body as CartQuote;
    owners.set(owner.storeId, owner);
    return { slug: owner.store.slug, storeId: owner.storeId, shown };
  }

  const send = (slug: string, body: unknown) =>
    newAgent(t).post(`/api/public/stores/${slug}/orders`).send(body as object);

  async function customers(storeId: string) {
    const { rows } = await t.db.query<{ full_name: string; phone_e164: string; orders: number }>(
      `SELECT c.full_name, c.phone_e164, count(o.id)::int AS orders
         FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
        WHERE c.store_id = $1 GROUP BY c.id`,
      [storeId],
    );
    return rows;
  }

  describe('US4: one customer per phone in a store', () => {
    it('matches 01012345678, +20 10 1234 5678, and Arabic-Indic digits to one customer, keeping its name', async () => {
      const a = await shop();
      await send(a.slug, checkoutBody(a.shown, { customer: { phone: '01012345678', fullName: 'منى أحمد' } })).expect(201);
      await send(a.slug, checkoutBody(a.shown, { customer: { phone: '+20 10 1234 5678', fullName: 'Mona A.' } })).expect(201);
      await send(a.slug, checkoutBody(a.shown, { customer: { phone: '٠١٠١٢٣٤٥٦٧٨' } })).expect(201);

      expect(await customers(a.storeId)).toEqual([{ full_name: 'منى أحمد', phone_e164: '+201012345678', orders: 3 }]);
      const { rows } = await t.db.query('SELECT customer_name FROM orders WHERE store_id = $1 ORDER BY created_at', [
        a.storeId,
      ]);
      expect(rows.map((row) => row.customer_name)).toEqual(['منى أحمد', 'Mona A.', 'منى أحمد']);
    });

    it('gives each store its own customer for the same phone', async () => {
      const a = await shop();
      const b = await shop();
      await send(a.slug, checkoutBody(a.shown)).expect(201);
      await send(b.slug, checkoutBody(b.shown, { customer: { fullName: 'Another name' } })).expect(201);
      expect(await customers(a.storeId)).toHaveLength(1);
      expect(await customers(b.storeId)).toEqual([{ full_name: 'Another name', phone_e164: '+201012345678', orders: 1 }]);
    });

    it('ends two concurrent first orders from one new phone with one customer', async () => {
      const a = await shop();
      const results = await Promise.all([send(a.slug, checkoutBody(a.shown)), send(a.slug, checkoutBody(a.shown))]);
      expect(results.map((r) => r.status)).toEqual([201, 201]);
      expect(await customers(a.storeId)).toEqual([expect.objectContaining({ orders: 2 })]);
    });
  });

  describe('US5: distinct numbers', () => {
    it('gives 50 concurrent orders 50 distinct consecutive numbers (SC-004)', async () => {
      const a = await shop();
      // Each send has its own phone and, through newAgent, its own address,
      // so neither limit is reached (research.md R7).
      const responses = await Promise.all(
        Array.from({ length: 50 }, (_, i) =>
          send(a.slug, checkoutBody(a.shown, { customer: { phone: `011${30000000 + i}` } })),
        ),
      );
      expect(responses.map((r) => r.status)).toEqual(Array(50).fill(201));
      const numbers = responses.map((r) => (r.body as OrderConfirmation).orderNumber);
      expect(new Set(numbers).size).toBe(50);
      const sequences = numbers.map((n) => Number(n.split('-')[2])).sort((x, y) => x - y);
      expect(sequences).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    }, 60_000);

    it('spends no number on a refused send', async () => {
      const a = await shop();
      const first = (await send(a.slug, checkoutBody(a.shown)).expect(201)).body as OrderConfirmation;
      await send(a.slug, checkoutBody(a.shown, { customer: { phone: '0101234' } })).expect(400);
      await send(a.slug, checkoutBody(a.shown, { shippingFee: '99.00' })).expect(409);
      const second = (await send(a.slug, checkoutBody(a.shown, { customer: { phone: '01112345678' } })).expect(201))
        .body as OrderConfirmation;
      expect(Number(second.orderNumber.split('-')[2])).toBe(Number(first.orderNumber.split('-')[2]) + 1);
    });
  });

  describe('specs/006 manual orders: the same rules as checkout (FR-022, FR-041)', () => {
    it('attaches manual orders typed with one phone in two forms to one customer', async () => {
      const a = await shop();
      const variantId = a.shown.lines[0].variantId;
      const moderator = await moderatorOf(a.storeId);
      for (const phone of ['01012345678', '+20 10 1234 5678']) {
        await moderator.agent
          .post('/api/admin/orders')
          .send(createBody([{ variantId, quantity: 1 }], { customer: { phone } }))
          .expect(201);
      }
      expect(await customers(a.storeId)).toEqual([
        { full_name: 'منى أحمد', phone_e164: '+201012345678', orders: 2 },
      ]);
    });

    it('ends two manual orders sent at once with one new phone with one customer', async () => {
      const a = await shop();
      const variantId = a.shown.lines[0].variantId;
      const moderator = await moderatorOf(a.storeId);
      const answers = await Promise.all(
        [1, 2].map(() =>
          moderator.agent
            .post('/api/admin/orders')
            .send(createBody([{ variantId, quantity: 1 }], { customer: { phone: '01098765432' } })),
        ),
      );
      expect(answers.map((r) => r.status)).toEqual([201, 201]);
      expect(await customers(a.storeId)).toEqual([
        { full_name: 'منى أحمد', phone_e164: '+201098765432', orders: 2 },
      ]);
    });

    it('gives 20 manual and 20 storefront orders sent at once 40 different numbers', async () => {
      const a = await shop();
      const variantId = a.shown.lines[0].variantId;
      const moderator = await moderatorOf(a.storeId);
      const responses = await Promise.all([
        ...Array.from({ length: 20 }, (_, i) =>
          send(a.slug, checkoutBody(a.shown, { customer: { phone: `011${40000000 + i}` } })),
        ),
        ...Array.from({ length: 20 }, (_, i) =>
          moderator.agent
            .post('/api/admin/orders')
            .send(createBody([{ variantId, quantity: 1 }], { customer: { phone: `012${40000000 + i}` } })),
        ),
      ]);
      expect(responses.map((r) => r.status)).toEqual(Array(40).fill(201));
      const numbers = responses.map((r) => (r.body as { orderNumber: string }).orderNumber);
      expect(new Set(numbers).size).toBe(40);
    }, 60_000);
  });
});
