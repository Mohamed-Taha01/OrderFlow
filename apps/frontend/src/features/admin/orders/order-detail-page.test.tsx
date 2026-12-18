import type { OrderDetail, OrderLineView } from '@orderflow/shared';
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '@/lib/format';
import { answerFetch, renderPage } from '@/test/render';
import { OrderDetailPage } from './order-detail-page';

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
  deposit: { status: 'NotRequested', amount: null },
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
