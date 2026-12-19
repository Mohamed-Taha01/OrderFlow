import type {
  OrderDetail,
  OrderLineView,
  PermissionKey,
} from '@orderflow/shared';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '@/lib/format';
import { answerFetch, renderPage } from '@/test/render';
import { testShipment } from '@/test/shipment';
import { OrderDetailPage } from './order-detail-page';
import {
  actionResult,
  answerInTurn,
  ORDER_ID,
  sent,
  testLine,
  testOrder,
  UPDATED_AT,
} from './test-order';

afterEach(() => vi.unstubAllGlobals());

const ID = '00000000-0000-4000-8000-000000000001';

const line = (extra: Partial<OrderLineView> = {}): OrderLineView => ({
  id: 'l1',
  variantId: 'v1',
  imageUrl: null,
  productName: 'قميص كتان',
  sku: 'SHIRT-M-BLK',
  size: 'M',
  color: 'أسود',
  quantity: 2,
  catalogUnitPrice: '350.00',
  unitPrice: '350.00',
  priceReason: null,
  lineTotal: '700.00',
  lineStatus: 'Open',
  forSale: true,
  available: null,
  reviewed: false,
  packed: false,
  cancellable: false,
  ...extra,
});

const detail = (extra: Partial<OrderDetail> = {}): OrderDetail => ({
  id: ID,
  orderNumber: 'RUNX-2612-0042',
  source: 'WhatsApp',
  orderStatus: 'AwaitingConfirmation',
  badge: 'awaiting_confirmation',
  missingFields: [],
  createdAt: '2026-12-18T10:00:00.000Z',
  updatedAt: '2026-12-18T10:05:00.000Z',
  createdBy: { email: 'mona@example.com' },
  customer: {
    fullName: 'منى أحمد',
    phone: '+201012345678',
    governorate: 'Cairo',
    area: 'مدينة نصر',
    street: '12 شارع مكرم عبيد',
    landmark: null,
  },
  notes: null,
  preparation: null,
  lines: [
    line(),
    line({
      id: 'l2',
      variantId: 'v2',
      sku: 'SHIRT-S-WHT',
      size: 'S',
      color: 'أبيض',
      quantity: 1,
      unitPrice: '300.00',
      priceReason: 'عميل دائم',
      lineTotal: '300.00',
    }),
  ],
  subtotal: '1000.00',
  shippingFee: '50.00',
  total: '1050.00',
  balanceDue: '1050.00',
  deposit: {
    status: 'NotRequested',
    amount: null,
    channel: null,
    reference: null,
    receivedBy: null,
    receivedAt: null,
    disposition: null,
  },
  contact: { confirmed: false, latest: null },
  hasShipment: false,
  hasDeliveredShipment: false,
  collection: { status: 'Pending' },
  shipments: [],
  timeline: [
    {
      at: '2026-12-18T10:00:00.000Z',
      actor: { kind: 'member', email: 'mona@example.com' },
      event: 'created',
      lineId: null,
      from: null,
      to: 'Draft',
      reason: null,
    },
    {
      at: '2026-12-18T10:05:00.000Z',
      actor: { kind: 'member', email: 'sara@example.com' },
      event: 'line_added',
      lineId: 'l2',
      from: null,
      to: 'Open',
      reason: null,
    },
    {
      at: '2026-12-18T10:05:00.000Z',
      actor: { kind: 'member', email: 'sara@example.com' },
      event: 'status_changed',
      lineId: null,
      from: 'Draft',
      to: 'AwaitingConfirmation',
      reason: null,
    },
  ],
  editable: true,
  ...extra,
});

const open = (
  body: OrderDetail,
  canEdit = true,
  locale: 'ar' | 'en' = 'ar',
) => {
  answerFetch(200, body);
  renderPage(<OrderDetailPage canEdit={canEdit} />, {
    path: `/orders/${ID}`,
    route: '/orders/:id',
    locale,
  });
};

describe('OrderDetailPage', () => {
  it('shows the customer, lines with the catalog price and reason beside a manual price, and the money', async () => {
    open(detail());
    expect(
      await screen.findByRole('heading', { level: 1, name: 'RUNX-2612-0042' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('بانتظار التأكيد').length).toBeGreaterThan(0);
    expect(screen.getByText('واتساب')).toBeInTheDocument();
    expect(screen.getByText('منى أحمد')).toBeInTheDocument();
    expect(screen.getByText('+201012345678')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('القاهرة', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('SHIRT-S-WHT')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText(/سعر الكتالوج/).textContent).toContain(
      formatMoney('350.00', 'ar'),
    );
    expect(screen.getByText('عميل دائم', { exact: false })).toBeInTheDocument();
    const money = screen.getByRole('region', { name: 'الحساب' });
    expect(money.textContent).toContain(formatMoney('1050.00', 'ar'));
  });

  it('shows deposit and collection read-only, and no shipments yet', async () => {
    open(detail());
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByText('غير مطلوب')).toBeInTheDocument();
    expect(screen.getByText('معلّق')).toBeInTheDocument();
    expect(screen.getByText('لا توجد شحنات بعد.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /عربون|تحصيل/ }),
    ).not.toBeInTheDocument();
  });

  it('lists what a draft still lacks', async () => {
    open(
      detail({
        orderStatus: 'Draft',
        badge: 'draft',
        missingFields: ['phone', 'street'],
      }),
    );
    const missing = await screen.findByRole('region', {
      name: 'ناقص لإكمال الطلب',
    });
    expect(within(missing).getByText('رقم الموبايل')).toBeInTheDocument();
    expect(within(missing).getByText('الشارع')).toBeInTheDocument();
  });

  it('shows the timeline in order with its authors', async () => {
    open(detail());
    const timeline = await screen.findByRole('region', { name: 'سجل الطلب' });
    const items = within(timeline).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('أُنشئ الطلب: مسودة');
    expect(items[0]).toHaveTextContent('mona@example.com');
    expect(items[1]).toHaveTextContent('أُضيف بند: قميص كتان');
    expect(items[2]).toHaveTextContent(
      'تغيّرت الحالة من مسودة إلى بانتظار التأكيد',
    );
    expect(items[2]).toHaveTextContent('sara@example.com');
  });

  it('credits a storefront creation to the customer', async () => {
    open(
      detail({
        source: 'Storefront',
        createdBy: null,
        timeline: [
          {
            at: '2026-12-18T10:00:00.000Z',
            actor: { kind: 'customer' },
            event: 'created',
            lineId: null,
            from: null,
            to: 'AwaitingConfirmation',
            reason: null,
          },
        ],
      }),
    );
    const timeline = await screen.findByRole('region', { name: 'سجل الطلب' });
    expect(within(timeline).getByRole('listitem')).toHaveTextContent('العميل');
  });

  it('offers edit only when the order is editable and the member may edit', async () => {
    open(detail());
    expect(await screen.findByRole('link', { name: 'تعديل' })).toHaveAttribute(
      'href',
      `/orders/${ID}/edit`,
    );
  });

  it('hides edit after confirmation and says why', async () => {
    open(detail({ orderStatus: 'Ready', badge: 'ready', editable: false }));
    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.queryByRole('link', { name: 'تعديل' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/لا يمكن تعديل بيانات العميل/)).toBeInTheDocument();
  });

  it('hides edit on an order in preparation and says a correction is a cancellation plus a new order', async () => {
    open(
      detail({
        orderStatus: 'InFulfillment',
        badge: 'in_fulfillment',
        editable: false,
      }),
    );
    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.queryByRole('link', { name: 'تعديل' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/للتصحيح ألغِ الطلب وأنشئ طلبًا جديدًا/),
    ).toBeInTheDocument();
  });

  it('hides edit from a member without orders.create_manual', async () => {
    open(detail(), false);
    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.queryByRole('link', { name: 'تعديل' }),
    ).not.toBeInTheDocument();
  });

  it('shows loading, then an error with retry', async () => {
    answerFetch(500, { code: 'unknown' });
    renderPage(<OrderDetailPage canEdit />, {
      path: `/orders/${ID}`,
      route: '/orders/:id',
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    // The query client retries once, a second later.
    expect(
      await screen.findByRole('alert', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'إعادة المحاولة' }),
    ).toBeInTheDocument();
  });

  it('reads in English', async () => {
    open(detail(), true, 'en');
    expect(
      await screen.findByText('Cairo', { exact: false }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Awaiting confirmation').length).toBeGreaterThan(
      0,
    );
    expect(screen.getByRole('link', { name: 'Edit' })).toBeInTheDocument();
  });

  it('tells every timeline event in English, with the line it concerns', async () => {
    const at = '2026-12-18T10:05:00.000Z';
    const actor = { kind: 'member' as const, email: 'sara@example.com' };
    open(
      detail({
        timeline: [
          {
            at,
            actor: { kind: 'customer' },
            event: 'created',
            lineId: null,
            from: null,
            to: 'Draft',
            reason: null,
          },
          {
            at,
            actor,
            event: 'customer_edited',
            lineId: null,
            from: null,
            to: 'Edited',
            reason: null,
          },
          {
            at,
            actor,
            event: 'address_edited',
            lineId: null,
            from: null,
            to: 'Edited',
            reason: null,
          },
          {
            at,
            actor,
            event: 'notes_edited',
            lineId: null,
            from: null,
            to: 'Edited',
            reason: null,
          },
          {
            at,
            actor,
            event: 'line_added',
            lineId: 'l2',
            from: null,
            to: 'Open',
            reason: null,
          },
          {
            at,
            actor,
            event: 'line_removed',
            lineId: 'l1',
            from: 'Open',
            to: 'Cancelled',
            reason: 'removed_before_confirmation',
          },
          {
            at,
            actor,
            event: 'line_quantity_changed',
            lineId: 'l2',
            from: '3',
            to: '1',
            reason: null,
          },
          {
            at,
            actor,
            event: 'line_price_changed',
            lineId: 'l2',
            from: '350.00',
            to: '300.00',
            reason: 'regular',
          },
          {
            at,
            actor,
            event: 'status_changed',
            lineId: null,
            from: 'Draft',
            to: 'AwaitingConfirmation',
            reason: null,
          },
        ],
      }),
      true,
      'en',
    );
    const timeline = await screen.findByRole('region', { name: 'Timeline' });
    const items = within(timeline)
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '');
    expect(items).toHaveLength(9);
    expect(items[0]).toContain('Customer');
    expect(items[1]).toMatch(/customer/i);
    expect(items[2]).toMatch(/address/i);
    expect(items[3]).toMatch(/notes/i);
    expect(items[4]).toContain('قميص كتان (S / أبيض)');
    expect(items[5]).toContain('قميص كتان (M / أسود)');
    expect(items[6]).toMatch(/3.*1/);
    expect(items[7]).toContain('regular');
    expect(items[8]).toContain('Awaiting confirmation');
    expect(items.join(' ')).not.toMatch(/_edited|line_|status_changed/);
  });
});

describe('OrderDetailPage, week 7', () => {
  const page = (
    _order: OrderDetail,
    permissions: PermissionKey[] = [],
    locale: 'ar' | 'en' = 'ar',
  ) =>
    renderPage(<OrderDetailPage canEdit={false} permissions={permissions} />, {
      path: `/orders/${ORDER_ID}`,
      route: '/orders/:id',
      locale,
    });
  const at = '2026-12-18T10:06:00.000Z';
  const member = { kind: 'member' as const, email: 'sara@example.com' };

  it('shows the week-7 timeline events', async () => {
    answerFetch(
      200,
      testOrder({
        timeline: [
          {
            at,
            actor: member,
            event: 'contact_attempt',
            lineId: null,
            from: null,
            to: 'NoAnswer',
            reason: 'جرس',
          },
          {
            at,
            actor: member,
            event: 'reservation_refused',
            lineId: 'l1',
            from: '2',
            to: 'Shortage',
            reason: '1',
          },
          {
            at,
            actor: member,
            event: 'deposit_requested',
            lineId: null,
            from: 'NotRequested',
            to: 'AwaitingTransfer',
            reason: '250.00',
          },
          {
            at,
            actor: member,
            event: 'deposit_received',
            lineId: null,
            from: 'AwaitingTransfer',
            to: 'Received',
            reason: '250.00',
          },
          {
            at,
            actor: member,
            event: 'reserved',
            lineId: 'l1',
            from: null,
            to: 'Active',
            reason: null,
          },
          {
            at,
            actor: member,
            event: 'released',
            lineId: 'l1',
            from: 'Active',
            to: 'Released',
            reason: null,
          },
          {
            at,
            actor: member,
            event: 'status_changed',
            lineId: null,
            from: 'Ready',
            to: 'Cancelled',
            reason: 'customer_refused',
          },
          {
            at,
            actor: member,
            event: 'deposit_disposition',
            lineId: null,
            from: null,
            to: 'Kept',
            reason: 'اتفاق',
          },
        ],
      }),
    );
    page(testOrder());
    const timeline = await screen.findByRole('region', { name: 'سجل الطلب' });
    const items = within(timeline).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('محاولة تواصل: لم يرد');
    expect(items[0]).toHaveTextContent('جرس');
    expect(items[1]).toHaveTextContent(
      'لم يُحجز قميص كتان (M / أسود): مطلوب ٢، المتاح ١',
    );
    expect(items[2].textContent).toContain(
      `طُلب عربون ${formatMoney('250.00', 'ar')}`,
    );
    expect(items[3].textContent).toContain('استُلم العربون');
    expect(items[4]).toHaveTextContent('حُجز المخزون: قميص كتان');
    expect(items[5]).toHaveTextContent('حُرّر المخزون: قميص كتان');
    expect(items[6]).toHaveTextContent('العميل رفض');
    expect(items[7]).toHaveTextContent('العربون: احتُفظ به');
  });

  it('marks a line short of stock and offers to reserve again', async () => {
    const short = testOrder({
      contact: { confirmed: true, latest: null },
      lines: [
        testLine({ quantity: 1, available: 1 }),
        testLine({
          id: 'l2',
          quantity: 1,
          available: 1,
          unitPrice: '300.00',
          priceReason: 'خصم',
        }),
        testLine({
          id: 'l3',
          variantId: 'v3',
          sku: 'PANTS',
          quantity: 1,
          available: 4,
        }),
      ],
    });
    const fetch = answerInTurn(
      [200, short],
      [
        200,
        actionResult('shortage', short, [
          { orderItemId: 'l1', wanted: 2, available: 1 },
        ]),
      ],
    );
    const user = userEvent.setup();
    page(short, ['orders.confirm']);
    const lines = await screen.findByRole('region', { name: 'البنود' });
    // One variant on two lines: 2 wanted, 1 available, both lines marked.
    expect(within(lines).getAllByText('المتاح ١ فقط')).toHaveLength(2);

    await user.click(
      screen.getByRole('button', { name: 'حاول الحجز مرة أخرى' }),
    );
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('المخزون لا يكفي');
    expect(
      within(status).getByRole('list', { name: 'بنود لا يكفيها المخزون' }),
    ).toHaveTextContent('قميص كتان (M / أسود): مطلوب ٢، المتاح ١');
    expect(sent(fetch, 1)).toEqual({
      method: 'POST',
      url: `/api/admin/orders/${ORDER_ID}/reservation`,
      body: { expectedUpdatedAt: UPDATED_AT },
    });
  });

  it('does not offer to reserve again before a confirmed call', async () => {
    answerFetch(200, testOrder());
    page(testOrder(), ['orders.confirm']);
    await screen.findByRole('region', { name: 'آخر محاولة' });
    expect(
      screen.queryByRole('button', { name: 'حاول الحجز مرة أخرى' }),
    ).not.toBeInTheDocument();
  });

  it('shows the latest attempt at the top', async () => {
    answerFetch(
      200,
      testOrder({
        contact: {
          confirmed: false,
          latest: {
            result: 'WrongNumber',
            notes: 'الرقم ناقص',
            at,
            by: { email: 'sara@example.com' },
          },
        },
      }),
    );
    page(testOrder());
    const latest = await screen.findByRole('region', { name: 'آخر محاولة' });
    expect(latest).toHaveTextContent('رقم خاطئ');
    expect(latest).toHaveTextContent('الرقم ناقص');
    expect(within(latest).getByText('sara@example.com')).toHaveAttribute(
      'dir',
      'ltr',
    );
  });

  it('says the order changed when the action meets a newer version', async () => {
    const newer = testOrder({
      updatedAt: at,
      contact: { confirmed: true, latest: null },
    });
    answerInTurn(
      [200, testOrder({ contact: { confirmed: true, latest: null } })],
      [409, { code: 'order_stale', message: 'x', order: newer }],
    );
    const user = userEvent.setup();
    page(testOrder(), ['orders.confirm']);
    await user.click(
      await screen.findByRole('button', { name: 'حاول الحجز مرة أخرى' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'تغيّر الطلب منذ فتحته',
    );
  });

  it('follows the locale in English: direction, texts, and ltr amounts', async () => {
    answerFetch(
      200,
      testOrder({
        contact: { confirmed: true, latest: null },
        deposit: {
          status: 'AwaitingTransfer',
          amount: '250.00',
          channel: 'InstaPay',
          reference: 'TX-7',
          receivedBy: null,
          receivedAt: null,
          disposition: null,
        },
      }),
    );
    page(
      testOrder(),
      ['orders.confirm', 'orders.deposit', 'orders.cancel'],
      'en',
    );
    expect(
      await screen.findByRole('form', { name: 'Customer confirmation' }),
    ).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    const deposit = screen.getByRole('region', { name: 'Deposit' });
    expect(within(deposit).getByText('TX-7')).toHaveAttribute('dir', 'ltr');
    expect(
      within(deposit).getByRole('button', { name: 'Deposit received' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Cancel order' }),
    ).toBeInTheDocument();
  });
});

describe('OrderDetailPage, week 8 (specs/008-ready-list-picking)', () => {
  const at = '2026-12-19T09:05:00.000Z';
  const member = { kind: 'member' as const, email: 'sara@example.com' };
  const open = (locale: 'ar' | 'en' = 'ar', permissions: PermissionKey[] = ['fulfillment.pick']) =>
    renderPage(<OrderDetailPage canEdit={false} permissions={permissions} />, {
      path: `/orders/${ORDER_ID}`,
      route: '/orders/:id',
      locale,
    });
  const inFulfillment = (extra: Partial<OrderDetail> = {}) =>
    testOrder({
      orderStatus: 'InFulfillment',
      badge: 'in_fulfillment',
      editable: false,
      contact: { confirmed: true, latest: null },
      preparation: { by: { id: 'u2', email: 'ali@example.com' }, since: at },
      timeline: [
        { at, actor: member, event: 'preparation_taken_over', lineId: null, from: 'sara@example.com', to: 'ali@example.com', reason: null },
        { at, actor: member, event: 'line_picked', lineId: 'l1', from: '2', to: 'Picked', reason: '2' },
        { at, actor: member, event: 'line_short', lineId: 'l1', from: '2', to: 'Short', reason: '1' },
        { at, actor: member, event: 'line_held', lineId: 'l1', from: 'Open', to: 'Held', reason: 'short_pick' },
      ],
      ...extra,
    });

  it('shows the preparer, a link to the preparation screen, and the preparation events', async () => {
    answerFetch(200, inFulfillment());
    open();
    expect(await screen.findByText('ali@example.com')).toBeInTheDocument();
    expect(screen.getByText(/يجهّزه/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'شاشة التجهيز' })).toHaveAttribute(
      'href',
      `/fulfillment/orders/${ORDER_ID}`,
    );
    const timeline = screen.getByRole('region', { name: 'سجل الطلب' });
    const items = within(timeline).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('انتقل التجهيز من sara@example.com إلى ali@example.com');
    expect(items[1]).toHaveTextContent(/جُهّز قميص كتان.*: ٢ من ٢/);
    expect(items[2]).toHaveTextContent(/نقص في قميص كتان.*: الموجود ١ من ٢/);
    expect(items[3]).toHaveTextContent('عُلّق بند: قميص كتان');
  });

  it('offers no preparation link before the order is Ready', async () => {
    answerFetch(200, testOrder());
    open();
    expect(await screen.findByRole('region', { name: 'سجل الطلب' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'شاشة التجهيز' })).toBeNull();
    expect(screen.queryByText(/يجهّزه/)).toBeNull();
  });

  it('tells the same in English', async () => {
    answerFetch(200, inFulfillment());
    open('en');
    expect(await screen.findByRole('link', { name: 'Preparation' })).toBeInTheDocument();
    expect(screen.getByText(/Prepared by/)).toBeInTheDocument();
    const timeline = screen.getByRole('region', { name: 'Timeline' });
    const items = within(timeline).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Preparation moved from sara@example.com to ali@example.com');
    expect(items[1]).toHaveTextContent(/picked: 2 of 2/);
    expect(items[2]).toHaveTextContent(/short: found 1 of 2/);
    expect(items[3]).toHaveTextContent(/Line held: /);
  });
});

describe('OrderDetailPage, week 9 (specs/009-fulfillment-close US5)', () => {
  const at = '2026-12-19T10:00:00.000Z';
  const member = { kind: 'member' as const, email: 'sara@example.com' };
  const open = (permissions: PermissionKey[], locale: 'ar' | 'en' = 'ar') =>
    renderPage(<OrderDetailPage canEdit={false} permissions={permissions} />, {
      path: `/orders/${ORDER_ID}`,
      route: '/orders/:id',
      locale,
    });
  const closing = (extra: Partial<OrderDetail> = {}) =>
    testOrder({
      orderStatus: 'InFulfillment',
      badge: 'in_fulfillment',
      editable: false,
      contact: { confirmed: true, latest: null },
      preparation: { by: { id: 'u2', email: 'ali@example.com' }, since: at },
      timeline: [
        { at, actor: member, event: 'stock_adjusted', lineId: 'l1', from: null, to: '-1', reason: null },
        { at, actor: member, event: 'discrepancy_resolved', lineId: 'l1', from: 'Open', to: 'Adjusted', reason: null },
        { at, actor: member, event: 'line_reviewed', lineId: 'l1', from: null, to: 'Passed', reason: null },
        { at, actor: member, event: 'line_packed', lineId: 'l1', from: null, to: 'Packed', reason: null },
      ],
      ...extra,
    });

  it('lists adjustment, resolution, review, and packing, and links a reviewer to the preparation', async () => {
    answerFetch(200, closing());
    open(['fulfillment.review']);
    const timeline = await screen.findByRole('region', { name: 'سجل الطلب' });
    const items = within(timeline).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent(/تسوية مخزون قميص كتان.*-١/);
    expect(items[1]).toHaveTextContent(/حُسم فرق قميص كتان.*: تسوية المخزون/);
    expect(items[2]).toHaveTextContent(/رُوجع قميص كتان.*: سليم/);
    expect(items[3]).toHaveTextContent(/غُلّف قميص كتان/);
    expect(screen.getByRole('link', { name: 'شاشة التجهيز' })).toHaveAttribute(
      'href',
      `/fulfillment/orders/${ORDER_ID}`,
    );
  });

  it('offers no preparation link to a member without a preparation key', async () => {
    answerFetch(200, closing());
    open(['orders.confirm']);
    expect(await screen.findByRole('region', { name: 'سجل الطلب' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'شاشة التجهيز' })).toBeNull();
  });

  it('links a cancelled order with a held line, so its case can be closed', async () => {
    answerFetch(
      200,
      closing({
        orderStatus: 'Cancelled',
        badge: 'cancelled',
        timeline: [
          { at, actor: member, event: 'line_held', lineId: 'l1', from: 'Open', to: 'Held', reason: 'short_pick' },
        ],
      }),
    );
    open(['inventory.resolve_discrepancy']);
    expect(await screen.findByRole('link', { name: 'شاشة التجهيز' })).toBeInTheDocument();
  });

  it('tells the same in English', async () => {
    answerFetch(200, closing());
    open(['fulfillment.pack'], 'en');
    const timeline = await screen.findByRole('region', { name: 'Timeline' });
    const items = within(timeline).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent(/Stock adjusted for .*: -1/);
    expect(items[1]).toHaveTextContent(/resolved: Stock adjusted/);
    expect(items[2]).toHaveTextContent(/reviewed: passed/);
    expect(items[3]).toHaveTextContent(/packed/);
  });
});

describe('OrderDetailPage, week 10 (specs/010-shipping-tracking US4, US6)', () => {
  const at = '2026-12-20T10:00:00.000Z';
  const member = { kind: 'member' as const, email: 'sara@example.com' };
  const L2 = '00000000-0000-4000-8000-0000000000b2';
  const open = (permissions: PermissionKey[], locale: 'ar' | 'en' = 'ar') =>
    renderPage(<OrderDetailPage canEdit={false} permissions={permissions} />, {
      path: `/orders/${ORDER_ID}`,
      route: '/orders/:id',
      locale,
    });
  const shipped = (extra: Partial<OrderDetail> = {}) =>
    testOrder({
      orderStatus: 'InFulfillment',
      badge: 'partially_shipped',
      editable: false,
      contact: { confirmed: true, latest: null },
      lines: [
        testLine({ lineStatus: 'Shipped', available: null }),
        testLine({ id: L2, productName: 'بنطلون', lineStatus: 'Open', available: null, cancellable: true }),
      ],
      shipments: [testShipment({ cancellationRequested: false })],
      hasShipment: true,
      timeline: [
        { at, actor: member, event: 'handed_over', lineId: null, from: null, to: 'HandedOver', reason: null },
        { at, actor: member, event: 'line_shipped', lineId: 'l1', from: 'Open', to: 'Shipped', reason: null },
        { at, actor: member, event: 'shipment_failed', lineId: null, from: 'HandedOver', to: 'Failed', reason: null },
        { at, actor: member, event: 'shipment_delivered', lineId: null, from: 'Failed', to: 'Delivered', reason: null },
        { at, actor: member, event: 'cancellation_requested', lineId: null, from: 'false', to: 'true', reason: null },
      ],
      ...extra,
    });

  it('offers Cancel after handover, and hides it once a shipment is delivered', async () => {
    answerFetch(200, shipped());
    open(['orders.cancel']);
    expect(await screen.findByRole('button', { name: 'إلغاء الطلب' })).toBeInTheDocument();

    cleanup();
    answerFetch(200, shipped({ orderStatus: 'OutForDelivery', badge: 'out_for_delivery' }));
    open(['orders.cancel']);
    expect(await screen.findByRole('button', { name: 'إلغاء الطلب' })).toBeInTheDocument();

    cleanup();
    answerFetch(200, shipped({ hasDeliveredShipment: true, shipments: [testShipment({ status: 'Delivered' })] }));
    open(['orders.cancel']);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'إلغاء الطلب' })).not.toBeInTheDocument();
  });

  it('offers "Cancel line" only on a cancellable line with orders.cancel, and asks for a reason', async () => {
    const after = shipped({
      orderStatus: 'OutForDelivery',
      badge: 'out_for_delivery',
      lines: [testLine({ lineStatus: 'Shipped' }), testLine({ id: L2, productName: 'بنطلون', lineStatus: 'Cancelled' })],
    });
    const fetch = answerInTurn([200, shipped()], [200, actionResult('line_cancelled', after)]);
    open(['orders.cancel']);
    await screen.findByRole('heading', { level: 1 });
    const buttons = screen.getAllByRole('button', { name: /^إلغاء البند/ });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName('إلغاء البند: بنطلون');

    await userEvent.click(buttons[0]);
    const form = screen.getByRole('form', { name: /إلغاء بنطلون/ });
    await userEvent.click(within(form).getByRole('button', { name: 'تأكيد إلغاء البند' }));
    expect(fetch).toHaveBeenCalledTimes(1);

    await userEvent.type(within(form).getByLabelText('سبب الإلغاء'), 'نفد');
    await userEvent.click(within(form).getByRole('button', { name: 'تأكيد إلغاء البند' }));
    expect(await screen.findByText('أُلغي البند وحُرّر حجزه.')).toBeInTheDocument();
    expect(sent(fetch, 1)).toMatchObject({
      method: 'POST',
      url: `/api/admin/orders/${ORDER_ID}/lines/${L2}/cancel`,
      body: { reason: 'نفد', disposition: null, dispositionNote: null },
    });

    cleanup();
    answerFetch(200, shipped());
    open(['orders.confirm']);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: /^إلغاء البند/ })).not.toBeInTheDocument();
  });

  it('shows each shipment as its courier record with the cancellation mark, and links to the shipping page', async () => {
    answerFetch(200, shipped({ shipments: [testShipment({ cancellationRequested: true, trackingNumber: 'BST-9' })] }));
    open(['shipping.update']);
    const shipments = await screen.findByRole('region', { name: 'الشحنات' });
    const record = within(shipments).getByRole('article', { name: 'بوسطة' });
    expect(record).toHaveTextContent('مع شركة الشحن');
    expect(record).toHaveTextContent('مطلوب إلغاؤها');
    expect(within(record).getByText('BST-9')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('link', { name: 'شاشة الشحن' })).toHaveAttribute('href', `/shipments/orders/${ORDER_ID}`);
  });

  it('tells the shipping events in Arabic and English', async () => {
    answerFetch(200, shipped());
    open(['orders.confirm']);
    let items = within(await screen.findByRole('region', { name: 'سجل الطلب' })).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('سُلّمت شحنة لشركة الشحن');
    expect(items[1]).toHaveTextContent(/خرج قميص كتان.*مع شركة الشحن/);
    expect(items[2]).toHaveTextContent('فشل توصيل شحنة');
    expect(items[3]).toHaveTextContent('سُلّمت شحنة للعميل');
    expect(items[4]).toHaveTextContent('طُلب إلغاء شحنة خرجت');
    expect(screen.queryByRole('link', { name: 'شاشة الشحن' })).toBeNull();

    cleanup();
    answerFetch(200, shipped());
    open(['orders.confirm'], 'en');
    items = within(await screen.findByRole('region', { name: 'Timeline' })).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('A shipment was handed to the courier');
    expect(items[1]).toHaveTextContent(/left with the courier/);
    expect(items[2]).toHaveTextContent('A shipment’s delivery failed');
    expect(items[3]).toHaveTextContent('A shipment was delivered');
    expect(items[4]).toHaveTextContent('Cancellation requested for a shipment that left');
  });
});
