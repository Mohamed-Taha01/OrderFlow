import type { CartQuote, OrderConfirmation, OrderDetail, OrderRow, Page } from '@orderflow/shared';
import { ownerWithStore } from './support/accounts';
import { bootApp, newAgent, type TestApp } from './support/app';
import { checkoutBody, CUSTOMER, quoteBody, setShippingFee, stockSnapshot } from './support/checkout';
import { allKeys, createProduct } from './support/storefront';

/**
 * plan.md §17 scenario 1, up to the stored order (specs/005-storefront-checkout
 * FR-033): a guest orders from the storefront; the phone is stored as `+20`,
 * the order has its public number and the variant snapshot, and no
 * reservation exists. The admin half (specs/006-admin-orders FR-039): the
 * order appears in the admin list and detail with its number and snapshot.
 */
describe('Scenario 01: successful storefront order (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  async function order(fee: string) {
    const owner = await ownerWithStore(t);
    await setShippingFee(t.db, owner.storeId, fee);
    const product = await createProduct(t.db, owner.storeId, {
      name: 'قميص كتان',
      basePrice: '450.00',
      variants: [{ size: 'M', color: 'أسود', physical: 3 }],
    });
    const [variantId] = product.variantIds;
    const before = await stockSnapshot(t.db, owner.storeId);
    const shown = (
      await newAgent(t)
        .post(`/api/public/stores/${owner.store.slug}/cart`)
        .send(quoteBody([{ variantId, quantity: 2 }]))
        .expect(200)
    ).body as CartQuote;
    const response = await newAgent(t)
      .post(`/api/public/stores/${owner.store.slug}/orders`)
      .send(checkoutBody(shown))
      .expect(201);
    return { owner, variantId, before, confirmation: response.body as OrderConfirmation };
  }

  it('stores the order complete, priced by the store, with history and no reservation', async () => {
    const { owner, variantId, before, confirmation } = await order('50.00');
    const { rows: stores } = await t.db.query<{ store_code: string }>('SELECT store_code FROM stores WHERE id = $1', [
      owner.storeId,
    ]);
    expect(confirmation.orderNumber).toMatch(new RegExp(`^${stores[0].store_code}-\\d{4}-0001$`));
    expect(confirmation).toMatchObject({ subtotal: '900.00', shippingFee: '50.00', total: '950.00', paymentMethod: 'Cod' });
    // The confirmation carries no personal data and no id (FR-031).
    const keys = allKeys(confirmation);
    for (const key of ['id', 'customerId', 'storeId', 'phone', 'customerName', 'street', 'governorate']) {
      expect(keys).not.toContain(key);
    }
    expect(JSON.stringify(confirmation)).not.toContain('201012345678');

    const { rows: orders } = await t.db.query(
      `SELECT o.id, o.order_number, o.source, o.order_status, o.missing_fields, o.payment_method,
              o.deposit_status, o.collection_status, o.subtotal::text, o.shipping_fee::text,
              o.total::text, o.balance_due::text, o.notes, o.customer_name, o.customer_phone,
              o.governorate, o.area, o.street, o.landmark, o.created_by, c.phone_e164, c.full_name
         FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.store_id = $1`,
      [owner.storeId],
    );
    expect(orders).toHaveLength(1);
    const [stored] = orders;
    expect(stored).toMatchObject({
      order_number: confirmation.orderNumber,
      source: 'Storefront',
      order_status: 'AwaitingConfirmation',
      missing_fields: [],
      payment_method: 'Cod',
      deposit_status: 'NotRequested',
      collection_status: 'Pending',
      subtotal: '900.00',
      shipping_fee: '50.00',
      total: '950.00',
      balance_due: '950.00',
      notes: 'الاتصال بعد الخامسة',
      customer_name: CUSTOMER.fullName,
      customer_phone: '+201012345678',
      governorate: 'Cairo',
      area: CUSTOMER.area,
      street: CUSTOMER.street,
      landmark: CUSTOMER.landmark,
      created_by: null,
      phone_e164: '+201012345678',
      full_name: CUSTOMER.fullName,
    });

    const { rows: items } = await t.db.query(
      `SELECT i.variant_id, i.product_name, i.sku, i.size, i.color, i.catalog_unit_price::text,
              i.unit_price::text, i.price_override_reason, i.quantity, i.line_total::text, i.line_status,
              v.sku AS variant_sku
         FROM order_items i JOIN product_variants v ON v.id = i.variant_id
        WHERE i.order_id = $1`,
      [stored.id],
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      variant_id: variantId,
      product_name: 'قميص كتان',
      size: 'M',
      color: 'أسود',
      catalog_unit_price: '450.00',
      unit_price: '450.00',
      price_override_reason: null,
      quantity: 2,
      line_total: '900.00',
      line_status: 'Open',
    });
    expect(items[0].sku).toBe(items[0].variant_sku);

    const { rows: history } = await t.db.query(
      `SELECT subject, subject_id, field, old_status, new_status, changed_by
         FROM order_status_history WHERE order_id = $1`,
      [stored.id],
    );
    expect(history).toEqual([
      {
        subject: 'Order',
        subject_id: stored.id,
        field: 'status',
        old_status: null,
        new_status: 'AwaitingConfirmation',
        changed_by: null,
      },
    ]);

    // No reservation, and no stock change (plan.md §9 rule 3).
    expect(await stockSnapshot(t.db, owner.storeId)).toEqual(before);
  });

  it('keeps the snapshot when the catalog changes later', async () => {
    const { owner } = await order('0.00');
    await t.db.query(`UPDATE products SET name = 'Renamed', base_price = 999 WHERE store_id = $1`, [owner.storeId]);
    const { rows } = await t.db.query(
      'SELECT product_name, unit_price::text FROM order_items WHERE store_id = $1',
      [owner.storeId],
    );
    expect(rows).toEqual([{ product_name: 'قميص كتان', unit_price: '450.00' }]);
  });

  it('charges no shipping when the store fee is zero', async () => {
    const { confirmation } = await order('0.00');
    expect(confirmation).toMatchObject({ subtotal: '900.00', shippingFee: '0.00', total: '900.00' });
  });
  it('appears in the admin list and detail with its number and the variant snapshot (specs/006 FR-039)', async () => {
    const { owner, variantId, confirmation } = await order('50.00');
    const { rows: skus } = await t.db.query<{ sku: string }>('SELECT sku FROM product_variants WHERE id = $1', [variantId]);
    // The catalog changes after the order: the admin still sees the snapshot.
    await t.db.query(`UPDATE products SET name = 'Renamed', base_price = 999 WHERE store_id = $1`, [owner.storeId]);

    const page = (await owner.agent.get('/api/admin/orders').expect(200)).body as Page<OrderRow>;
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      orderNumber: confirmation.orderNumber,
      source: 'Storefront',
      orderStatus: 'AwaitingConfirmation',
      badge: 'awaiting_confirmation',
      customerPhone: '+201012345678',
      total: '950.00',
    });

    const detail = (await owner.agent.get(`/api/admin/orders/${page.items[0].id}`).expect(200)).body as OrderDetail;
    expect(detail).toMatchObject({
      orderNumber: confirmation.orderNumber,
      source: 'Storefront',
      createdBy: null,
      customer: { fullName: CUSTOMER.fullName, phone: '+201012345678', governorate: CUSTOMER.governorate },
      subtotal: '900.00',
      shippingFee: '50.00',
      total: '950.00',
      deposit: { status: 'NotRequested', amount: null },
      collection: { status: 'Pending' },
      shipments: [],
    });
    expect(detail.lines).toEqual([
      expect.objectContaining({
        variantId,
        productName: 'قميص كتان',
        sku: skus[0].sku,
        size: 'M',
        color: 'أسود',
        unitPrice: '450.00',
        quantity: 2,
        lineStatus: 'Open',
      }),
    ]);
    expect(detail.timeline[0]).toMatchObject({ event: 'created', actor: { kind: 'customer' }, to: 'AwaitingConfirmation' });
    const { rows: reservations } = await t.db.query('SELECT 1 FROM inventory_reservations WHERE store_id = $1', [owner.storeId]);
    expect(reservations).toEqual([]);
  });
});
