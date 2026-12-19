import type {
  ManualOrderQuote,
  OrderDetail,
  OrderRow,
  Page,
} from '@orderflow/shared';
import { employeeOf, ownerWithStore } from './support/accounts';
import {
  countAll,
  createBody,
  detailOf,
  editBody,
  historyOf,
  insertOrder,
  orderIdOf,
  quoteRequest,
  setStatus,
  skuOf,
  storefrontOrder,
} from './support/admin-orders';
import { bootApp, type TestApp } from './support/app';
import { handOver, packedOrder, shipmentStatusRequest, shippingVariant } from './support/shipping';
import { createProduct } from './support/storefront';

/**
 * specs/006-admin-orders: the admin orders register, detail, manual orders,
 * drafts, edits, and the phone lookup (contracts/http-api.md), against the
 * real database as orderflow_api.
 */
/** Rows in a fixed order, to compare without caring how they were written. */
const sorted = (rows: unknown[][]) =>
  rows.map((row) => JSON.stringify(row)).sort((a, b) => a.localeCompare(b));

describe('Admin orders (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  describe('list (US1, FR-001 to FR-005)', () => {
    let owner: Awaited<ReturnType<typeof ownerWithStore>>;
    let clerk: Awaited<ReturnType<typeof employeeOf>>;
    let sku: string;
    let storefrontNumber: string;
    let whatsapp: { orderNumber: string };
    let draft: { orderNumber: string };
    let lateNight: { orderNumber: string };

    const list = async (query: string) =>
      (await clerk.agent.get(`/api/admin/orders${query}`).expect(200))
        .body as Page<OrderRow>;
    const numbers = (page: Page<OrderRow>) =>
      page.items.map((row) => row.orderNumber).sort();

    beforeAll(async () => {
      owner = await ownerWithStore(t);
      clerk = await employeeOf(t, owner, []);
      const product = await createProduct(t.db, owner.storeId, {
        name: 'قميص كتان',
        basePrice: '450.00',
        variants: [
          { size: 'M', color: 'أسود', physical: 5 },
          { size: 'S', color: 'أبيض', physical: 5 },
        ],
      });
      const [black, white] = product.variantIds;
      sku = await skuOf(t.db, white);
      // 00:30 on 18 December in Cairo is 22:30 on 17 December in UTC.
      lateNight = await insertOrder(t.db, owner.storeId, {
        source: 'Instagram',
        phone: '+201112345678',
        createdAt: new Date('2026-12-17T22:30:00Z'),
        lines: [{ variantId: black, quantity: 1 }],
      });
      whatsapp = await insertOrder(t.db, owner.storeId, {
        source: 'WhatsApp',
        phone: '+201012345678',
        createdAt: new Date('2026-12-18T10:00:00Z'),
        lines: [{ variantId: white, quantity: 2 }],
      });
      draft = await insertOrder(t.db, owner.storeId, {
        source: 'Phone',
        status: 'Draft',
        phone: null,
        name: null,
        missing: ['full_name', 'phone', 'governorate', 'area', 'street'],
        createdAt: new Date('2026-12-18T11:00:00Z'),
        lines: [{ variantId: black, quantity: 1 }],
      });
      storefrontNumber = await storefrontOrder(
        t,
        owner.store.slug,
        [{ variantId: black, quantity: 1 }],
        {
          phone: '01212345678',
        },
      );
    });

    it('shows a member with no order permission the store orders, newest first, with the row fields', async () => {
      const response = await clerk.agent.get('/api/admin/orders').expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const page = response.body as Page<OrderRow>;
      expect(page).toMatchObject({ page: 1, pageSize: 25, total: 4 });
      expect(page.items.map((row) => row.orderNumber)).toEqual([
        storefrontNumber,
        draft.orderNumber,
        whatsapp.orderNumber,
        lateNight.orderNumber,
      ]);
      expect(page.items[2]).toEqual({
        id: expect.any(String),
        orderNumber: whatsapp.orderNumber,
        createdAt: '2026-12-18T10:00:00.000Z',
        customerName: 'منى أحمد',
        customerPhone: '+201012345678',
        source: 'WhatsApp',
        orderStatus: 'AwaitingConfirmation',
        badge: 'awaiting_confirmation',
        activeLineCount: 1,
        total: '900.00',
      });
      expect(page.items[1]).toMatchObject({
        orderStatus: 'Draft',
        badge: 'draft',
        customerName: null,
        customerPhone: null,
      });
      expect(page.items[0]).toMatchObject({
        source: 'Storefront',
        badge: 'awaiting_confirmation',
      });
    });

    it('searches by a part of the order number in any letter case', async () => {
      const part = whatsapp.orderNumber.slice(-9).toLowerCase();
      expect(numbers(await list(`?q=${encodeURIComponent(part)}`))).toContain(
        whatsapp.orderNumber,
      );
      expect(
        numbers(
          await list(
            `?q=${encodeURIComponent(whatsapp.orderNumber.toLowerCase())}`,
          ),
        ),
      ).toEqual([whatsapp.orderNumber]);
    });

    it('searches by phone in any accepted form', async () => {
      for (const form of ['01012345678', '+20 10 1234 5678', '٠١٠١٢٣٤٥٦٧٨']) {
        expect(numbers(await list(`?q=${encodeURIComponent(form)}`))).toEqual([
          whatsapp.orderNumber,
        ]);
      }
    });

    it('searches by a part of a SKU on any line', async () => {
      expect(
        numbers(await list(`?q=${encodeURIComponent(sku.toLowerCase())}`)),
      ).toEqual([whatsapp.orderNumber]);
    });

    it('filters by several statuses, by source, and combines them', async () => {
      expect(numbers(await list('?status=Draft'))).toEqual([draft.orderNumber]);
      expect(
        (await list('?status=Draft&status=AwaitingConfirmation')).total,
      ).toBe(4);
      expect(numbers(await list('?source=Instagram&source=Phone'))).toEqual(
        [lateNight.orderNumber, draft.orderNumber].sort(),
      );
      expect(
        numbers(await list('?source=Phone&status=AwaitingConfirmation')),
      ).toEqual([]);
    });

    it('reads dates as calendar days in the store timezone', async () => {
      const on18 = numbers(await list('?from=2026-12-18&to=2026-12-18'));
      expect(on18).toContain(lateNight.orderNumber);
      expect(on18).toContain(whatsapp.orderNumber);
      expect(numbers(await list('?to=2026-12-17'))).toEqual([]);
    });

    it('answers an empty page for an unmatched search, and 400 for a bad filter', async () => {
      expect(await list('?q=nothing-matches')).toMatchObject({
        items: [],
        total: 0,
      });
      await clerk.agent.get('/api/admin/orders?status=Shipped').expect(400);
      await clerk.agent
        .get('/api/admin/orders?from=2026-12-18&to=2026-12-01')
        .expect(400);
    });
  });

  describe('detail (US2, FR-006 to FR-008)', () => {
    let owner: Awaited<ReturnType<typeof ownerWithStore>>;
    let clerk: Awaited<ReturnType<typeof employeeOf>>;
    let orderId: string;
    let productId: string;

    beforeAll(async () => {
      owner = await ownerWithStore(t);
      clerk = await employeeOf(t, owner, []);
      const product = await createProduct(t.db, owner.storeId, {
        name: 'فستان صيفي',
        basePrice: '600.00',
        variants: [{ size: 'L', color: 'أزرق', physical: 4 }],
      });
      productId = product.id;
      const number = await storefrontOrder(t, owner.store.slug, [
        { variantId: product.variantIds[0], quantity: 2 },
      ]);
      orderId = await orderIdOf(t.db, owner.storeId, number);
    });

    it('shows a storefront order with its snapshots, money state, and timeline to any member', async () => {
      await t.db.query(
        "UPDATE products SET name = 'اسم جديد', base_price = 999 WHERE id = $1",
        [productId],
      );
      const response = await clerk.agent
        .get(`/api/admin/orders/${orderId}`)
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const detail = response.body as OrderDetail;
      expect(detail).toMatchObject({
        id: orderId,
        source: 'Storefront',
        orderStatus: 'AwaitingConfirmation',
        badge: 'awaiting_confirmation',
        missingFields: [],
        createdBy: null,
        deposit: { status: 'NotRequested', amount: null },
        collection: { status: 'Pending' },
        shipments: [],
        editable: true,
        subtotal: '1200.00',
      });
      expect(detail.lines).toEqual([
        expect.objectContaining({
          productName: 'فستان صيفي',
          size: 'L',
          color: 'أزرق',
          quantity: 2,
          catalogUnitPrice: '600.00',
          unitPrice: '600.00',
          priceReason: null,
          lineTotal: '1200.00',
          lineStatus: 'Open',
          forSale: true,
        }),
      ]);
      expect(detail.timeline[0]).toMatchObject({
        event: 'created',
        actor: { kind: 'customer' },
        from: null,
        to: 'AwaitingConfirmation',
      });
    });

    it("answers 404 order_not_found for a malformed id, an unknown id, and another store's order", async () => {
      const other = await ownerWithStore(t);
      const otherProduct = await createProduct(t.db, other.storeId, {
        name: 'حقيبة',
        basePrice: '300.00',
        variants: [{ physical: 2 }],
      });
      const otherNumber = await storefrontOrder(t, other.store.slug, [
        { variantId: otherProduct.variantIds[0], quantity: 1 },
      ]);
      const otherId = await orderIdOf(t.db, other.storeId, otherNumber);
      const before = await countAll(t.db, owner.storeId);

      for (const id of [
        'not-a-uuid',
        '00000000-0000-4000-8000-000000000000',
        otherId,
      ]) {
        const response = await clerk.agent
          .get(`/api/admin/orders/${id}`)
          .expect(404);
        expect(response.body.code).toBe('order_not_found');
      }
      expect(await countAll(t.db, owner.storeId)).toEqual(before);
      expect((await detailOf(other.agent, otherId)).orderNumber).toBe(
        otherNumber,
      );
    });
  });

  /**
   * A store with a 50 EGP fee, a 450 shirt and a 350 dress for sale, an
   * archived variant, and a product that is not published.
   */
  async function manualShop() {
    const owner = await ownerWithStore(t);
    await t.db.query('UPDATE stores SET shipping_fee = 50 WHERE id = $1', [
      owner.storeId,
    ]);
    const shirt = await createProduct(t.db, owner.storeId, {
      name: 'قميص',
      basePrice: '450.00',
      variants: [
        { size: 'M', physical: 6 },
        { size: 'L', physical: 3, status: 'Archived' },
      ],
    });
    const dress = await createProduct(t.db, owner.storeId, {
      name: 'فستان',
      basePrice: '350.00',
      variants: [{ size: 'S', physical: 2 }],
    });
    const hidden = await createProduct(t.db, owner.storeId, {
      status: 'Archived',
      variants: [{ physical: 4 }],
    });
    const moderator = await employeeOf(t, owner, ['orders.create_manual']);
    return {
      owner,
      moderator,
      shirt: shirt.variantIds[0],
      archived: shirt.variantIds[1],
      dress: dress.variantIds[0],
      unpublished: hidden.variantIds[0],
    };
  }

  async function inventoryOf(storeId: string) {
    const { rows } = await t.db.query(
      'SELECT variant_id, physical_quantity, reserved_quantity FROM inventory WHERE store_id = $1 ORDER BY variant_id',
      [storeId],
    );
    return rows;
  }

  async function denials(storeId: string) {
    const { rows } = await t.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM permission_denials WHERE store_id = $1 AND permission_key = 'orders.create_manual'",
      [storeId],
    );
    return rows[0].n;
  }

  describe('create (US3, FR-012 to FR-019)', () => {
    let shop: Awaited<ReturnType<typeof manualShop>>;

    beforeAll(async () => {
      shop = await manualShop();
    });

    it('creates a complete WhatsApp order priced by the store, with a manual price and its reason', async () => {
      const stock = await inventoryOf(shop.owner.storeId);
      const response = await shop.moderator.agent
        .post('/api/admin/orders')
        .send(
          createBody([
            { variantId: shop.shirt, quantity: 2 },
            {
              variantId: shop.dress,
              quantity: 1,
              unitPrice: '300',
              priceReason: 'عميلة دائمة',
            },
          ]),
        )
        .expect(201);
      const order = response.body as OrderDetail;
      expect(order).toMatchObject({
        source: 'WhatsApp',
        orderStatus: 'AwaitingConfirmation',
        badge: 'awaiting_confirmation',
        missingFields: [],
        createdBy: { email: shop.moderator.email },
        subtotal: '1200.00',
        shippingFee: '50.00',
        total: '1250.00',
        balanceDue: '1250.00',
        deposit: { status: 'NotRequested', amount: null },
        collection: { status: 'Pending' },
        customer: {
          fullName: 'منى أحمد',
          phone: '+201012345678',
          governorate: 'Cairo',
        },
      });
      expect(order.orderNumber).toMatch(/-\d{4}-\d{4}$/);
      expect(
        order.lines.map((line) => [
          line.productName,
          line.catalogUnitPrice,
          line.unitPrice,
          line.priceReason,
          line.lineTotal,
        ]),
      ).toEqual([
        ['قميص', '450.00', '450.00', null, '900.00'],
        ['فستان', '350.00', '300.00', 'عميلة دائمة', '300.00'],
      ]);

      const history = await historyOf(t.db, order.id);
      expect(history).toEqual([
        expect.objectContaining({
          subject: 'Order',
          field: 'status',
          old_status: null,
          new_status: 'AwaitingConfirmation',
          changed_by: shop.moderator.userId,
        }),
      ]);
      expect((await countAll(t.db, shop.owner.storeId)).reservations).toBe(0);
      expect(await inventoryOf(shop.owner.storeId)).toEqual(stock);
    });

    it('ignores a price sent equal to the catalog price, and keeps the line catalog-priced', async () => {
      const order = (
        await shop.moderator.agent
          .post('/api/admin/orders')
          .send(
            createBody(
              [
                {
                  variantId: shop.dress,
                  quantity: 1,
                  unitPrice: '350.00',
                  priceReason: 'لا شيء',
                },
              ],
              { customer: { phone: '01112223334' } },
            ),
          )
          .expect(201)
      ).body as OrderDetail;
      expect(order.lines[0]).toMatchObject({
        unitPrice: '350.00',
        catalogUnitPrice: '350.00',
        priceReason: null,
      });
    });

    it('refuses Storefront as a source and a manual price without a reason, writing nothing', async () => {
      const before = await countAll(t.db, shop.owner.storeId);
      const storefront = await shop.moderator.agent
        .post('/api/admin/orders')
        .send(
          createBody([{ variantId: shop.shirt, quantity: 1 }], {
            source: 'Storefront' as never,
          }),
        )
        .expect(400);
      expect(storefront.body.fields).toMatchObject({
        source: 'invalid_source',
      });
      const noReason = await shop.moderator.agent
        .post('/api/admin/orders')
        .send(
          createBody([
            { variantId: shop.shirt, quantity: 1, unitPrice: '300.00' },
          ]),
        )
        .expect(400);
      expect(noReason.body.fields).toMatchObject({
        'lines.0.priceReason': 'reason_required',
      });
      expect(await countAll(t.db, shop.owner.storeId)).toEqual(before);
    });

    it('answers 404 variant_not_found for an archived, unpublished, or unknown variant, writing nothing', async () => {
      const before = await countAll(t.db, shop.owner.storeId);
      for (const variantId of [
        shop.archived,
        shop.unpublished,
        '00000000-0000-4000-8000-000000000000',
      ]) {
        const response = await shop.moderator.agent
          .post('/api/admin/orders')
          .send(
            createBody([
              { variantId: shop.shirt, quantity: 1 },
              { variantId, quantity: 1 },
            ]),
          )
          .expect(404);
        expect(response.body).toMatchObject({
          code: 'variant_not_found',
          fields: { 'lines.1.variantId': 'variant_not_found' },
        });
      }
      expect(await countAll(t.db, shop.owner.storeId)).toEqual(before);
    });

    it('refuses a member without orders.create_manual with 403 and one denial row', async () => {
      const clerk = await employeeOf(t, shop.owner, []);
      const before = await countAll(t.db, shop.owner.storeId);
      const denied = await denials(shop.owner.storeId);
      await clerk.agent
        .post('/api/admin/orders')
        .send(createBody([{ variantId: shop.shirt, quantity: 1 }]))
        .expect(403);
      expect(await denials(shop.owner.storeId)).toBe(denied + 1);
      const after = await countAll(t.db, shop.owner.storeId);
      expect({ ...after, denials: before.denials }).toEqual(before);
    });

    it('makes one order of two sends with one creation key, answering 200 the second time', async () => {
      const body = createBody([{ variantId: shop.shirt, quantity: 1 }], {
        customer: { phone: '01223334445' },
      });
      const before = await countAll(t.db, shop.owner.storeId);
      const first = await shop.moderator.agent
        .post('/api/admin/orders')
        .send(body)
        .expect(201);
      const second = await shop.moderator.agent
        .post('/api/admin/orders')
        .send(body)
        .expect(200);
      expect(second.body.id).toBe(first.body.id);
      const after = await countAll(t.db, shop.owner.storeId);
      expect(after.orders).toBe(before.orders + 1);
      expect(after.history).toBe(before.history + 1);
    });

    it('makes one order of two sends with one key at the same time', async () => {
      const body = createBody([{ variantId: shop.shirt, quantity: 1 }], {
        customer: { phone: '01223334446' },
      });
      const before = await countAll(t.db, shop.owner.storeId);
      const answers = await Promise.all([
        shop.moderator.agent.post('/api/admin/orders').send(body),
        shop.moderator.agent.post('/api/admin/orders').send(body),
      ]);
      expect(answers.map((a) => a.status).sort((x, y) => x - y)).toEqual([
        200, 201,
      ]);
      expect(answers[0].body.id).toBe(answers[1].body.id);
      expect((await countAll(t.db, shop.owner.storeId)).orders).toBe(
        before.orders + 1,
      );
    });
  });

  describe('quote (US3, FR-017)', () => {
    let shop: Awaited<ReturnType<typeof manualShop>>;

    beforeAll(async () => {
      shop = await manualShop();
    });

    it('prices like the create, shows exact availability, and writes nothing', async () => {
      const before = await countAll(t.db, shop.owner.storeId);
      const quote = (
        await shop.moderator.agent
          .post('/api/admin/orders/quote')
          .send(
            quoteRequest([
              { variantId: shop.shirt, quantity: 2 },
              {
                variantId: shop.dress,
                quantity: 1,
                unitPrice: '300',
                priceReason: 'عميلة دائمة',
              },
            ]),
          )
          .expect(200)
      ).body as ManualOrderQuote;
      expect(quote).toEqual({
        lines: [
          {
            variantId: shop.shirt,
            quantity: 2,
            catalogUnitPrice: '450.00',
            unitPrice: '450.00',
            lineTotal: '900.00',
            available: 6,
            problem: null,
          },
          {
            variantId: shop.dress,
            quantity: 1,
            catalogUnitPrice: '350.00',
            unitPrice: '300.00',
            lineTotal: '300.00',
            available: 2,
            problem: null,
          },
        ],
        subtotal: '1200.00',
        shippingFee: '50.00',
        total: '1250.00',
      });
      expect(await countAll(t.db, shop.owner.storeId)).toEqual(before);
    });

    it('marks a line not for sale and leaves it out of the totals', async () => {
      const quote = (
        await shop.moderator.agent
          .post('/api/admin/orders/quote')
          .send(
            quoteRequest([
              { variantId: shop.dress, quantity: 1 },
              { variantId: shop.archived, quantity: 3 },
            ]),
          )
          .expect(200)
      ).body as ManualOrderQuote;
      expect(quote.lines[1]).toEqual({
        variantId: shop.archived,
        quantity: 3,
        catalogUnitPrice: null,
        unitPrice: null,
        lineTotal: null,
        available: null,
        problem: 'not_for_sale',
      });
      expect(quote).toMatchObject({ subtotal: '350.00', total: '400.00' });
    });

    it('needs orders.create_manual', async () => {
      const clerk = await employeeOf(t, shop.owner, []);
      await clerk.agent
        .post('/api/admin/orders/quote')
        .send(quoteRequest([]))
        .expect(403);
    });
  });

  describe('drafts (US4, FR-020 to FR-025)', () => {
    let shop: Awaited<ReturnType<typeof manualShop>>;
    const create = async (body: ReturnType<typeof createBody>) =>
      (
        await shop.moderator.agent
          .post('/api/admin/orders')
          .send(body)
          .expect(201)
      ).body as OrderDetail;
    const customersWith = async (phone: string) =>
      (
        await t.db.query(
          'SELECT id, full_name FROM customers WHERE store_id = $1 AND phone_e164 = $2',
          [shop.owner.storeId, phone],
        )
      ).rows;

    beforeAll(async () => {
      shop = await manualShop();
    });

    it('saves an order without an address as a numbered Draft with what it lacks', async () => {
      const order = await create(
        createBody([{ variantId: shop.shirt, quantity: 1 }], {
          customer: {
            phone: '01011110001',
            governorate: null,
            area: null,
            street: null,
          },
        }),
      );
      expect(order).toMatchObject({
        orderStatus: 'Draft',
        badge: 'draft',
        missingFields: ['governorate', 'area', 'street'],
      });
      expect(order.orderNumber).toMatch(/-\d{4}-\d{4}$/);
      expect(await historyOf(t.db, order.id)).toEqual([
        expect.objectContaining({
          field: 'status',
          old_status: null,
          new_status: 'Draft',
          changed_by: shop.moderator.userId,
        }),
      ]);
    });

    it('saves an order without lines as a Draft lacking lines', async () => {
      const order = await create(
        createBody([], { customer: { phone: '01011110002' } }),
      );
      expect(order).toMatchObject({
        orderStatus: 'Draft',
        missingFields: ['lines'],
        lines: [],
        subtotal: '0.00',
        total: '50.00',
      });
    });

    it("attaches a known phone to a draft without a name, and keeps that customer's name", async () => {
      await create(
        createBody([{ variantId: shop.shirt, quantity: 1 }], {
          customer: { phone: '01011110003', fullName: 'سارة' },
        }),
      );
      const draft = await create(
        createBody([], { customer: { phone: '01011110003', fullName: null } }),
      );
      expect(draft.missingFields).toEqual(['full_name', 'lines']);
      const [customer] = await customersWith('+201011110003');
      expect(customer.full_name).toBe('سارة');
      const { rows } = await t.db.query(
        'SELECT customer_id FROM orders WHERE id = $1',
        [draft.id],
      );
      expect(rows[0].customer_id).toBe(customer.id);
    });

    it('creates no customer for a draft with a new phone and no name', async () => {
      const draft = await create(
        createBody([], { customer: { phone: '01011110004', fullName: null } }),
      );
      expect(await customersWith('+201011110004')).toEqual([]);
      const { rows } = await t.db.query(
        'SELECT customer_id FROM orders WHERE id = $1',
        [draft.id],
      );
      expect(rows[0].customer_id).toBeNull();
    });

    it('refuses an invalid phone instead of counting it missing', async () => {
      const response = await shop.moderator.agent
        .post('/api/admin/orders')
        .send(createBody([], { customer: { phone: '0101' } }))
        .expect(400);
      expect(response.body.fields).toMatchObject({
        'customer.phone': 'invalid_phone',
      });
    });

    it('completes a draft into AwaitingConfirmation with one status row, keeping its number', async () => {
      const draft = await create(
        createBody([{ variantId: shop.shirt, quantity: 1 }], {
          customer: { phone: '01011110005', street: null },
        }),
      );
      const stillMissing = (
        await shop.moderator.agent
          .patch(`/api/admin/orders/${draft.id}`)
          .send(editBody(draft, { customer: { area: 'الدقي' } }))
          .expect(200)
      ).body as OrderDetail;
      expect(stillMissing).toMatchObject({
        orderStatus: 'Draft',
        missingFields: ['street'],
      });
      expect(
        (await historyOf(t.db, draft.id)).filter(
          (row) => row.field === 'status',
        ),
      ).toHaveLength(1);

      const done = (
        await shop.moderator.agent
          .patch(`/api/admin/orders/${draft.id}`)
          .send(
            editBody(stillMissing, { customer: { street: '5 شارع التحرير' } }),
          )
          .expect(200)
      ).body as OrderDetail;
      expect(done).toMatchObject({
        orderStatus: 'AwaitingConfirmation',
        missingFields: [],
        orderNumber: draft.orderNumber,
      });
      const history = await historyOf(t.db, draft.id);
      expect(history.filter((row) => row.field === 'status')).toEqual([
        expect.objectContaining({ old_status: null, new_status: 'Draft' }),
        expect.objectContaining({
          old_status: 'Draft',
          new_status: 'AwaitingConfirmation',
          changed_by: shop.moderator.userId,
        }),
      ]);
      expect(done.timeline.at(-1)).toMatchObject({
        event: 'status_changed',
        from: 'Draft',
        to: 'AwaitingConfirmation',
      });
    });
  });

  describe('edit (US5, FR-026 to FR-034)', () => {
    let shop: Awaited<ReturnType<typeof manualShop>>;
    let extra: string;
    const patch = (
      order: OrderDetail,
      changes: Parameters<typeof editBody>[1] = {},
    ) =>
      shop.moderator.agent
        .patch(`/api/admin/orders/${order.id}`)
        .send(editBody(order, changes));
    const create = async (
      lines: Parameters<typeof createBody>[0],
      phone: string,
    ) =>
      (
        await shop.moderator.agent
          .post('/api/admin/orders')
          .send(createBody(lines, { customer: { phone } }))
          .expect(201)
      ).body as OrderDetail;

    beforeAll(async () => {
      shop = await manualShop();
      const bag = await createProduct(t.db, shop.owner.storeId, {
        name: 'حقيبة',
        basePrice: '200.00',
        variants: [{ physical: 9 }],
      });
      extra = bag.variantIds[0];
    });

    it('corrects phone, street, and lines; the store reprices and writes a row per change', async () => {
      const order = await create(
        [
          { variantId: shop.shirt, quantity: 3 },
          {
            variantId: shop.dress,
            quantity: 1,
            unitPrice: '300.00',
            priceReason: 'عميلة دائمة',
          },
        ],
        '01022220001',
      );
      await t.db.query(
        'UPDATE products SET base_price = 460 WHERE id = (SELECT product_id FROM product_variants WHERE id = $1)',
        [shop.shirt],
      );
      await t.db.query('UPDATE stores SET shipping_fee = 60 WHERE id = $1', [
        shop.owner.storeId,
      ]);
      const [shirtLine] = order.lines;

      const edited = (
        await patch(order, {
          customer: { phone: '01022220002', street: '7 شارع جديد' },
          lines: [
            { id: shirtLine.id, variantId: shop.shirt, quantity: 1 },
            { id: null, variantId: extra, quantity: 2 },
          ],
        }).expect(200)
      ).body as OrderDetail;

      expect(edited.customer).toMatchObject({
        phone: '+201022220002',
        street: '7 شارع جديد',
      });
      expect(
        edited.lines.map((line) => [
          line.productName,
          line.quantity,
          line.unitPrice,
          line.lineStatus,
        ]),
      ).toEqual([
        ['قميص', 1, '460.00', 'Open'],
        ['فستان', 1, '300.00', 'Cancelled'],
        ['حقيبة', 2, '200.00', 'Open'],
      ]);
      expect(edited).toMatchObject({
        subtotal: '860.00',
        shippingFee: '60.00',
        total: '920.00',
        balanceDue: '920.00',
      });
      expect(edited.updatedAt).not.toBe(order.updatedAt);

      const { rows } = await t.db.query(
        'SELECT c.phone_e164 FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1',
        [order.id],
      );
      expect(rows[0].phone_e164).toBe('+201022220002');

      const history = (await historyOf(t.db, order.id)).slice(1);
      expect(
        sorted(
          history.map((row) => [
            row.field,
            row.old_status,
            row.new_status,
            row.reason,
          ]),
        ),
      ).toEqual(
        sorted([
          ['customer', null, 'Edited', null],
          ['address', null, 'Edited', null],
          ['status', 'Open', 'Cancelled', 'removed_before_confirmation'],
          ['quantity', '3', '1', null],
          ['status', null, 'Open', null],
        ]),
      );
      expect(JSON.stringify(history)).not.toContain('01022220002');
      expect(JSON.stringify(history)).not.toContain('7 شارع');
    });

    it('raises a quantity before confirmation (E-16) and keeps a manual price when the catalog moves', async () => {
      const order = await create(
        [
          {
            variantId: shop.dress,
            quantity: 1,
            unitPrice: '300.00',
            priceReason: 'خصم',
          },
        ],
        '01022220003',
      );
      await t.db.query(
        'UPDATE products SET base_price = 380 WHERE id = (SELECT product_id FROM product_variants WHERE id = $1)',
        [shop.dress],
      );
      const edited = (
        await patch(order, {
          lines: [{ ...editBody(order).lines![0], quantity: 4 }],
        }).expect(200)
      ).body as OrderDetail;
      expect(edited.lines[0]).toMatchObject({
        quantity: 4,
        unitPrice: '300.00',
        catalogUnitPrice: '380.00',
        priceReason: 'خصم',
        lineTotal: '1200.00',
      });
    });

    it('answers order_stale with the current order when someone saved first, writing nothing', async () => {
      const order = await create(
        [{ variantId: shop.shirt, quantity: 1 }],
        '01022220004',
      );
      await patch(order, { notes: 'أول' }).expect(200);
      const before = await countAll(t.db, shop.owner.storeId);
      const stale = await patch(order, { notes: 'ثاني' }).expect(409);
      expect(stale.body.code).toBe('order_stale');
      expect(stale.body.order).toMatchObject({ id: order.id, notes: 'أول' });
      expect(await countAll(t.db, shop.owner.storeId)).toEqual(before);
    });

    it('refuses emptying a field of an order awaiting confirmation, and removing its last line', async () => {
      const order = await create(
        [{ variantId: shop.shirt, quantity: 1 }],
        '01022220005',
      );
      const incomplete = await patch(order, {
        customer: { street: null },
      }).expect(409);
      expect(incomplete.body).toMatchObject({
        code: 'order_incomplete',
        fields: { street: 'required' },
      });
      const last = await patch(order, { lines: [] }).expect(409);
      expect(last.body.code).toBe('last_line');
    });

    it('refuses an unknown line id with 404 and a swapped variant with 400', async () => {
      const order = await create(
        [{ variantId: shop.shirt, quantity: 1 }],
        '01022220006',
      );
      const unknown = await patch(order, {
        lines: [
          {
            id: '00000000-0000-4000-8000-000000000000',
            variantId: shop.shirt,
            quantity: 1,
          },
        ],
      }).expect(404);
      expect(unknown.body).toMatchObject({
        code: 'line_not_found',
        fields: { 'lines.0.id': 'line_not_found' },
      });
      const swapped = await patch(order, {
        lines: [{ id: order.lines[0].id, variantId: shop.dress, quantity: 1 }],
      }).expect(400);
      expect(swapped.body.fields).toMatchObject({
        'lines.0.variantId': 'variant_changed',
      });
    });

    it('refuses any edit once the order is Ready, in the service and in the database', async () => {
      const order = await create(
        [{ variantId: shop.shirt, quantity: 1 }],
        '01022220007',
      );
      await setStatus(t.db, order.id, 'Ready');
      const locked = await patch(order, { notes: 'بعد التأكيد' }).expect(409);
      expect(locked.body.code).toBe('order_locked');
      await expect(
        t.db.query("UPDATE orders SET street = 'x' WHERE id = $1", [order.id]),
      ).rejects.toThrow(/order_locked/);
    });

    it('refuses the customer, address, and line edits on an InFulfillment order, as the owner too (week 9 US4)', async () => {
      const order = await create(
        [{ variantId: shop.shirt, quantity: 2 }],
        '01022220009',
      );
      await setStatus(t.db, order.id, 'InFulfillment');
      const detail = await detailOf(shop.owner.agent, order.id);
      expect(detail.editable).toBe(false);
      for (const changes of [
        { customer: { fullName: 'اسم آخر' } },
        { customer: { street: 'شارع آخر', governorate: 'Giza' as const } },
        {
          lines: [{ id: order.lines[0].id, variantId: shop.shirt, quantity: 1, unitPrice: null, priceReason: null }],
        },
      ]) {
        for (const agent of [shop.moderator.agent, shop.owner.agent]) {
          const locked = await agent.patch(`/api/admin/orders/${order.id}`).send(editBody(detail, changes)).expect(409);
          expect(locked.body.code).toBe('order_locked');
        }
      }
      await expect(
        t.db.query('UPDATE order_items SET quantity = 1 WHERE id = $1', [order.lines[0].id]),
      ).rejects.toThrow(/order_locked/);
    });

    it('refuses a member without orders.create_manual with 403 and a denial row', async () => {
      const order = await create(
        [{ variantId: shop.shirt, quantity: 1 }],
        '01022220008',
      );
      const clerk = await employeeOf(t, shop.owner, []);
      const denied = await denials(shop.owner.storeId);
      await clerk.agent
        .patch(`/api/admin/orders/${order.id}`)
        .send(editBody(order))
        .expect(403);
      expect(await denials(shop.owner.storeId)).toBe(denied + 1);
    });
  });

  describe('lookup (US6, FR-023, Clarifications Q3)', () => {
    let shop: Awaited<ReturnType<typeof manualShop>>;
    let reader: Awaited<ReturnType<typeof employeeOf>>;
    const lookup = (phone: string) =>
      reader.agent.get(
        `/api/admin/customers/lookup?phone=${encodeURIComponent(phone)}`,
      );
    const nameOf = async (phone: string) =>
      (
        await t.db.query(
          'SELECT full_name FROM customers WHERE store_id = $1 AND phone_e164 = $2',
          [shop.owner.storeId, phone],
        )
      ).rows[0]?.full_name;

    beforeAll(async () => {
      shop = await manualShop();
      reader = await employeeOf(t, shop.owner, ['customers.read']);
      for (const phone of ['01033330001', '01033330001']) {
        await shop.moderator.agent
          .post('/api/admin/orders')
          .send(
            createBody([{ variantId: shop.shirt, quantity: 1 }], {
              customer: { phone, fullName: 'هدى' },
            }),
          )
          .expect(201);
      }
    });

    it('finds the store customer by any phone form, with the name and order count only', async () => {
      for (const form of ['01033330001', '+20 103 333 0001', '٠١٠٣٣٣٣٠٠٠١']) {
        const response = await lookup(form).expect(200);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.body).toEqual({
          found: true,
          fullName: 'هدى',
          orderCount: 2,
        });
      }
    });

    it('answers found false for a new phone and 400 for one that does not normalize', async () => {
      expect((await lookup('01033339999').expect(200)).body).toEqual({
        found: false,
      });
      const bad = await lookup('0103').expect(400);
      expect(bad.body.fields).toMatchObject({ phone: 'invalid_phone' });
    });

    it('refuses a member without customers.read with 403 and a denial row', async () => {
      const { rows } = await t.db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM permission_denials WHERE store_id = $1 AND permission_key = 'customers.read'",
        [shop.owner.storeId],
      );
      await shop.moderator.agent
        .get('/api/admin/customers/lookup?phone=01033330001')
        .expect(403);
      const after = await t.db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM permission_denials WHERE store_id = $1 AND permission_key = 'customers.read'",
        [shop.owner.storeId],
      );
      expect(after.rows[0].n).toBe(rows[0].n + 1);
    });

    it('lets a staff name replace the customer name on create and on edit, never a storefront order', async () => {
      const created = (
        await shop.moderator.agent
          .post('/api/admin/orders')
          .send(
            createBody([{ variantId: shop.shirt, quantity: 1 }], {
              customer: { phone: '01033330001', fullName: 'هدى علي' },
            }),
          )
          .expect(201)
      ).body as OrderDetail;
      expect(await nameOf('+201033330001')).toBe('هدى علي');

      await shop.moderator.agent
        .patch(`/api/admin/orders/${created.id}`)
        .send(editBody(created, { customer: { fullName: 'هدى علي حسن' } }))
        .expect(200);
      expect(await nameOf('+201033330001')).toBe('هدى علي حسن');

      await storefrontOrder(
        t,
        shop.owner.store.slug,
        [{ variantId: shop.dress, quantity: 1 }],
        {
          phone: '01033330001',
          fullName: 'اسم من المتجر',
        },
      );
      expect(await nameOf('+201033330001')).toBe('هدى علي حسن');
    });
  });

  describe('shipping on the timeline (specs/010-shipping-tracking US6)', () => {
    it('lists handover, shipped lines, failure, delivery, a line cancellation, and a cancellation request', async () => {
      const owner = await ownerWithStore(t);
      const v = await shippingVariant(t, owner.storeId, 10);
      const o = await packedOrder(t, owner.agent, owner.storeId, [
        { variantId: v, quantity: 1 },
        { variantId: v, quantity: 1 },
        { variantId: v, quantity: 1 },
      ], [0, 1]);
      const first = await handOver(owner.agent, o.id, [{ orderItemId: o.lineIds[0], quantity: 1 }], {
        customerAgreementNote: 'موافق',
      });
      await shipmentStatusRequest(owner.agent, first.shipmentId, 'Failed').expect(200);
      await owner.agent
        .post(`/api/admin/orders/${o.id}/lines/${o.lineIds[2]}/cancel`)
        .send({ reason: 'نفد' })
        .expect(200);
      await handOver(owner.agent, o.id, [{ orderItemId: o.lineIds[1], quantity: 1 }]);
      const before = await detailOf(owner.agent, o.id);
      expect(before.orderStatus).toBe('OutForDelivery');
      await owner.agent
        .post(`/api/admin/orders/${o.id}/cancel`)
        .send({ reason: 'العميل لغى', expectedUpdatedAt: before.updatedAt })
        .expect(200);
      // A cancelled order's shipment still records what the courier reports.
      await shipmentStatusRequest(owner.agent, first.shipmentId, 'Delivered').expect(200);

      const { timeline } = await detailOf(owner.agent, o.id);
      const actor = { kind: 'member', email: owner.email };
      const events = timeline.map((entry) => entry.event);
      expect(events.filter((event) => event === 'handed_over')).toHaveLength(2);
      const byId = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '');
      expect(timeline.filter((entry) => entry.event === 'line_shipped').map((entry) => entry.lineId).sort(byId)).toEqual(
        [o.lineIds[0], o.lineIds[1]].sort(byId),
      );
      for (const event of ['handed_over', 'line_shipped', 'shipment_failed', 'shipment_delivered', 'cancellation_requested']) {
        const entry = timeline.find((candidate) => candidate.event === event);
        expect(entry).toMatchObject({ actor, at: expect.any(String) });
      }
      expect(events.indexOf('shipment_failed')).toBeLessThan(events.indexOf('shipment_delivered'));
      expect(
        timeline.find((entry) => entry.event === 'status_changed' && entry.lineId === o.lineIds[2]),
      ).toMatchObject({ to: 'Cancelled', actor });
      // Every shipment not yet delivered is flagged: the failed one and the one still out.
      expect(timeline.filter((entry) => entry.event === 'cancellation_requested')).toHaveLength(2);
      expect((await detailOf(owner.agent, o.id)).orderStatus).toBe('Cancelled');
    });
  });
});
