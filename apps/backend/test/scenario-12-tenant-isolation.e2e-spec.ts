import { bootApp, newAgent, type TestApp, uniqueEmail } from './support/app';
import { ownerWithStore } from './support/accounts';
import { randomUUID } from 'node:crypto';
import type { CartQuote } from '@orderflow/shared';
import { checkoutBody, countRows, quoteBody } from './support/checkout';
import { addImage, createCategory, createProduct } from './support/storefront';
import { countAll, createBody, editBody, insertOrder, skuOf } from './support/admin-orders';
import type { OrderDetail, OrderRow, Page } from '@orderflow/shared';
import { handOver, packedOrder, shippingVariant } from './support/shipping';
import { seedDashboardStore } from './support/dashboard';
import { ORDER_QUEUES, type DashboardView, type LowStockRow, type StoreSettings } from '@orderflow/shared';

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
  describe("admin orders: store A's member never reaches store B's orders, customers, or variants (specs/006 FR-035, FR-042)", () => {
    async function twoStoresWithOrders() {
      const a = await ownerWithStore(t);
      const b = await ownerWithStore(t);
      const ownA = await createProduct(t.db, a.storeId, { variants: [{ physical: 5 }] });
      const ofB = await createProduct(t.db, b.storeId, { variants: [{ physical: 5 }] });
      const orderOfB = await insertOrder(t.db, b.storeId, {
        phone: '+201512345678',
        lines: [{ variantId: ofB.variantIds[0], quantity: 1 }],
      });
      const { rows } = await t.db.query<{ id: string }>('SELECT id FROM order_items WHERE order_id = $1', [orderOfB.id]);
      return { a, b, ownA, ofB, orderOfB, lineOfB: rows[0].id };
    }

    it("the list never shows B's orders, by number, phone, or SKU (US1)", async () => {
      const { a, ofB, orderOfB } = await twoStoresWithOrders();
      const sku = await skuOf(t.db, ofB.variantIds[0]);
      for (const q of [orderOfB.orderNumber, '01512345678', sku]) {
        const page = (await a.agent.get(`/api/admin/orders?q=${encodeURIComponent(q)}`).expect(200)).body as Page<OrderRow>;
        expect(page.items).toEqual([]);
      }
    });

    it("B's order id answers 404, like an unknown id (US2)", async () => {
      const { a, orderOfB } = await twoStoresWithOrders();
      const foreign = await a.agent.get(`/api/admin/orders/${orderOfB.id}`).expect(404);
      const unknown = await a.agent.get(`/api/admin/orders/${randomUUID()}`).expect(404);
      expect(foreign.body).toEqual(unknown.body);
      expect(foreign.body.code).toBe('order_not_found');
    });

    it("quote and create naming B's variant answer 404 and write nothing (US3)", async () => {
      const { a, b, ofB } = await twoStoresWithOrders();
      const beforeA = await countAll(t.db, a.storeId);
      const beforeB = await countAll(t.db, b.storeId);
      const quote = await a.agent
        .post('/api/admin/orders/quote')
        .send({ lines: [{ variantId: ofB.variantIds[0], quantity: 1 }] })
        .expect(200);
      expect(quote.body.lines[0]).toMatchObject({ problem: 'not_for_sale', unitPrice: null });
      const created = await a.agent
        .post('/api/admin/orders')
        .send(createBody([{ variantId: ofB.variantIds[0], quantity: 1 }]))
        .expect(404);
      expect(created.body.code).toBe('variant_not_found');
      expect(await countAll(t.db, a.storeId)).toEqual(beforeA);
      expect(await countAll(t.db, b.storeId)).toEqual(beforeB);
    });

    it("an edit of B's order, or naming B's line on A's order, answers 404 and writes nothing (US5)", async () => {
      const { a, b, ownA, orderOfB, lineOfB } = await twoStoresWithOrders();
      const own = (
        await a.agent
          .post('/api/admin/orders')
          .send(createBody([{ variantId: ownA.variantIds[0], quantity: 1 }]))
          .expect(201)
      ).body as OrderDetail;
      const beforeA = await countAll(t.db, a.storeId);
      const beforeB = await countAll(t.db, b.storeId);
      await a.agent
        .patch(`/api/admin/orders/${orderOfB.id}`)
        .send(editBody(own))
        .expect(404);
      const foreignLine = await a.agent
        .patch(`/api/admin/orders/${own.id}`)
        .send(editBody(own, { lines: [{ id: lineOfB, variantId: ownA.variantIds[0], quantity: 1 }] }))
        .expect(404);
      expect(foreignLine.body.code).toBe('line_not_found');
      expect(await countAll(t.db, a.storeId)).toEqual(beforeA);
      expect(await countAll(t.db, b.storeId)).toEqual(beforeB);
    });

    it("the six week-7 actions on B's order answer 404 like an unknown id and write nothing in B (specs/007 FR-039)", async () => {
      const { a, b, orderOfB } = await twoStoresWithOrders();
      const snapshot = async () => {
        const { rows } = await t.db.query(
          `SELECT o.order_status, o.deposit_status, o.updated_at,
                  (SELECT count(*)::int FROM contact_attempts WHERE order_id = o.id) AS attempts
             FROM orders o WHERE o.id = $1`,
          [orderOfB.id],
        );
        return { row: rows[0] as unknown, counts: await countAll(t.db, b.storeId) };
      };
      const before = await snapshot();
      const expectedUpdatedAt = new Date().toISOString();
      const deposit = { amount: '10', channel: 'Cash' };
      const actions: [string, 'post' | 'put', object][] = [
        ['contact-attempts', 'post', { expectedUpdatedAt, result: 'Confirmed' }],
        ['reservation', 'post', { expectedUpdatedAt }],
        ['deposit', 'put', { expectedUpdatedAt, ...deposit }],
        ['deposit/withdraw', 'post', { expectedUpdatedAt }],
        ['deposit/receive', 'post', { expectedUpdatedAt }],
        ['cancel', 'post', { expectedUpdatedAt, reason: 'not mine' }],
      ];
      for (const [path, method, body] of actions) {
        const foreign = await a.agent[method](`/api/admin/orders/${orderOfB.id}/${path}`).send(body).expect(404);
        const unknown = await a.agent[method](`/api/admin/orders/${randomUUID()}/${path}`).send(body).expect(404);
        expect(foreign.body).toEqual(unknown.body);
        expect(foreign.body.code).toBe('order_not_found');
      }
      expect(await snapshot()).toEqual(before);
    });

    it("the five week-8 routes on B's order or line answer 404 like an unknown id and write nothing in B (specs/008 FR-019)", async () => {
      const { a, b, ownA, orderOfB, lineOfB } = await twoStoresWithOrders();
      // B's order waits on the ready list (set up as the owner role).
      await t.db.query(`UPDATE orders SET order_status = 'Ready' WHERE id = $1`, [orderOfB.id]);
      const ownOrder = await insertOrder(t.db, a.storeId, { lines: [{ variantId: ownA.variantIds[0], quantity: 1 }] });
      const snapshot = async () => {
        const { rows } = await t.db.query(
          `SELECT o.order_status, o.preparation_started_by, o.updated_at,
                  (SELECT count(*)::int FROM picking_records p JOIN order_items i ON i.id = p.order_item_id
                    WHERE i.order_id = o.id) AS picks
             FROM orders o WHERE o.id = $1`,
          [orderOfB.id],
        );
        return { row: rows[0] as unknown, counts: await countAll(t.db, b.storeId) };
      };
      const before = await snapshot();

      const ready = (await a.agent.get('/api/admin/fulfillment/ready').expect(200)).body as Page<{ id: string }>;
      expect(ready.items.map((row) => row.id)).not.toContain(orderOfB.id);

      const base = '/api/admin/fulfillment/orders';
      const routes: [string, 'get' | 'post', object | undefined][] = [
        ['', 'get', undefined],
        ['/start', 'post', {}],
        ['/takeover', 'post', {}],
      ];
      for (const [path, method, body] of routes) {
        const foreign = await a.agent[method](`${base}/${orderOfB.id}${path}`).send(body).expect(404);
        const unknown = await a.agent[method](`${base}/${randomUUID()}${path}`).send(body).expect(404);
        expect(foreign.body).toEqual(unknown.body);
        expect(foreign.body.code).toBe('order_not_found');
      }
      const pick = { pickedQuantity: 1 };
      await a.agent.post(`${base}/${orderOfB.id}/lines/${lineOfB}/pick`).send(pick).expect(404);
      const foreignLine = await a.agent.post(`${base}/${ownOrder.id}/lines/${lineOfB}/pick`).send(pick).expect(404);
      expect(foreignLine.body.code).toBe('line_not_found');
      expect(await snapshot()).toEqual(before);
    });

    it("the week-9 routes on B's order or line answer 404, its in-progress list hides B, and nothing is written in B (specs/009 FR-024)", async () => {
      const { a, b, ownA, orderOfB, lineOfB } = await twoStoresWithOrders();
      await t.db.query(`UPDATE orders SET order_status = 'InFulfillment' WHERE id = $1`, [orderOfB.id]);
      const ownOrder = await insertOrder(t.db, a.storeId, { lines: [{ variantId: ownA.variantIds[0], quantity: 1 }] });
      const snapshot = async () => {
        const { rows } = await t.db.query(
          `SELECT o.order_status, o.updated_at,
                  (SELECT count(*)::int FROM stock_discrepancies d JOIN order_items i ON i.id = d.order_item_id WHERE i.order_id = o.id) AS cases,
                  (SELECT count(*)::int FROM stock_movements m WHERE m.store_id = o.store_id) AS movements,
                  (SELECT json_agg(json_build_object('status', i.line_status, 'reviewed', i.reviewed_at, 'packed', i.packed_at)
                                   ORDER BY i.id)
                     FROM order_items i WHERE i.order_id = o.id) AS lines
             FROM orders o WHERE o.id = $1`,
          [orderOfB.id],
        );
        return { row: rows[0] as unknown, counts: await countAll(t.db, b.storeId) };
      };
      const before = await snapshot();

      const listed = (await a.agent.get('/api/admin/fulfillment/in-progress').expect(200)).body as Page<{ id: string }>;
      expect(listed.items.map((row) => row.id)).not.toContain(orderOfB.id);

      const base = '/api/admin/fulfillment/orders';
      const routes: [string, object][] = [
        ['review', {}],
        ['pack', {}],
        ['return', {}],
        ['adjust', { quantity: -1, reason: 'not mine' }],
        ['partial-shipment', { note: 'not mine' }],
        ['cancel', { reason: 'not mine' }],
      ];
      for (const [path, body] of routes) {
        const foreign = await a.agent.post(`${base}/${orderOfB.id}/lines/${lineOfB}/${path}`).send(body).expect(404);
        const unknown = await a.agent.post(`${base}/${randomUUID()}/lines/${lineOfB}/${path}`).send(body).expect(404);
        expect(foreign.body).toEqual(unknown.body);
        expect(foreign.body.code).toBe('order_not_found');
        const foreignLine = await a.agent.post(`${base}/${ownOrder.id}/lines/${lineOfB}/${path}`).send(body).expect(404);
        expect(foreignLine.body.code).toBe('line_not_found');
      }
      expect(await snapshot()).toEqual(before);
    });

    it("the week-10 routes on B's order, shipment, or line answer 404, and B's couriers never show under A (specs/010 FR-025)", async () => {
      const a = await ownerWithStore(t);
      const b = await ownerWithStore(t);
      const vb = await shippingVariant(t, b.storeId);
      const orderOfB = await packedOrder(t, b.agent, b.storeId, [
        { variantId: vb, quantity: 1 },
        { variantId: vb, quantity: 1 },
      ], [0]);
      const { shipmentId } = await handOver(b.agent, orderOfB.id, [{ orderItemId: orderOfB.lineIds[0], quantity: 1 }], {
        courier: 'B private courier',
        customerAgreementNote: 'ok',
      });
      const va = await shippingVariant(t, a.storeId);
      const ownOrder = await insertOrder(t.db, a.storeId, { lines: [{ variantId: va, quantity: 1 }] });
      const before = await countAll(t.db, b.storeId);

      const view = await a.agent.get(`/api/admin/shipments/orders/${orderOfB.id}`).expect(404);
      const unknownView = await a.agent.get(`/api/admin/shipments/orders/${randomUUID()}`).expect(404);
      expect(view.body).toEqual(unknownView.body);
      await a.agent
        .post(`/api/admin/shipments/orders/${orderOfB.id}`)
        .send({ courier: 'x', lines: [{ orderItemId: orderOfB.lineIds[1], quantity: 1 }], customerAgreementNote: 'x' })
        .expect(404);
      const status = await a.agent.post(`/api/admin/shipments/${shipmentId}/status`).send({ status: 'Delivered' }).expect(404);
      const unknownStatus = await a.agent
        .post(`/api/admin/shipments/${randomUUID()}/status`)
        .send({ status: 'Delivered' })
        .expect(404);
      expect(status.body).toEqual(unknownStatus.body);

      const cancel = await a.agent
        .post(`/api/admin/orders/${orderOfB.id}/lines/${orderOfB.lineIds[1]}/cancel`)
        .send({ reason: 'not mine' })
        .expect(404);
      expect(cancel.body.code).toBe('order_not_found');
      const foreignLine = await a.agent
        .post(`/api/admin/orders/${ownOrder.id}/lines/${orderOfB.lineIds[1]}/cancel`)
        .send({ reason: 'not mine' })
        .expect(404);
      expect(foreignLine.body.code).toBe('line_not_found');

      const couriers = await a.agent.get('/api/admin/shipments/couriers').expect(200);
      expect(couriers.body.items).not.toContain('B private courier');
      expect(await countAll(t.db, b.storeId)).toEqual(before);
      const { rows } = await t.db.query('SELECT status, cancellation_requested FROM shipments WHERE id = $1', [shipmentId]);
      expect(rows[0]).toEqual({ status: 'HandedOver', cancellation_requested: false });
    });

    it("B's customer phone looks like a new customer under A (US6)", async () => {
      const { a } = await twoStoresWithOrders();
      const lookup = await a.agent.get(`/api/admin/customers/lookup?phone=${encodeURIComponent('01512345678')}`).expect(200);
      expect(lookup.body).toEqual({ found: false });
    });
  });
  describe("week 11: store A's dashboard and settings never read or change store B (specs/011-daily-dashboard SC-006)", () => {
    it("B's orders and low variants never reach A's counters or lists", async () => {
      const a = await ownerWithStore(t);
      const b = await ownerWithStore(t);
      await seedDashboardStore(t.db, b.storeId, b.userId);

      const dashboard = (await a.agent.get('/api/admin/dashboard').expect(200)).body as DashboardView;
      expect(dashboard).toEqual({
        queues: Object.fromEntries(ORDER_QUEUES.map((queue) => [queue, 0])),
        lowStock: 0,
        lowStockThreshold: 3,
      });
      for (const queue of ORDER_QUEUES) {
        const list = await a.agent.get(`/api/admin/orders?queue=${queue}`).expect(200);
        expect((list.body as Page<OrderRow>).total).toBe(0);
      }
      const low = (await a.agent.get('/api/admin/stock/low').expect(200)).body as Page<LowStockRow>;
      expect(low.total).toBe(0);
    });

    it("A's settings change, carrying B's store id and slug, changes A only", async () => {
      const a = await ownerWithStore(t);
      const b = await ownerWithStore(t);
      const before = (await b.agent.get('/api/admin/settings').expect(200)).body as StoreSettings;

      const saved = await a.agent
        .patch('/api/admin/settings')
        .send({ shippingFee: '45', lowStockThreshold: 9, requireDifferentReviewer: true, storeId: b.storeId, slug: b.store.slug })
        .expect(200);
      expect(saved.body).toMatchObject({ shippingFee: '45.00', lowStockThreshold: 9, requireDifferentReviewer: true });

      expect((await b.agent.get('/api/admin/settings').expect(200)).body).toEqual(before);
      const { rows } = await t.db.query(
        'SELECT shipping_fee::text AS fee, low_stock_threshold AS threshold, require_different_reviewer AS reviewer FROM stores WHERE id = $1',
        [b.storeId],
      );
      expect(rows[0]).toEqual({ fee: '0.00', threshold: 3, reviewer: false });
    });
  });
});
