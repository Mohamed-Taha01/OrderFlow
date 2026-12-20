import type { OrderRow, Page } from '@orderflow/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerFetch, renderPage } from '@/test/render';
import { OrdersPage } from './orders-page';

afterEach(() => vi.unstubAllGlobals());

const row = (extra: Partial<OrderRow> = {}): OrderRow => ({
  id: '00000000-0000-4000-8000-000000000001',
  orderNumber: 'RUNX-2612-0042',
  createdAt: '2026-12-18T10:00:00.000Z',
  customerName: 'منى أحمد',
  customerPhone: '+201012345678',
  source: 'WhatsApp',
  orderStatus: 'AwaitingConfirmation',
  badge: 'awaiting_confirmation',
  activeLineCount: 2,
  total: '1250.00',
  ...extra,
});

const page = (items: OrderRow[]): Page<OrderRow> => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
});

const urls = (fetch: ReturnType<typeof answerFetch>) =>
  fetch.mock.calls.map(([url]) => String(url));

describe('OrdersPage', () => {
  it('lists orders with the number, customer, source, total, and badge in Arabic', async () => {
    answerFetch(
      200,
      page([
        row(),
        row({
          id: 'x2',
          orderNumber: 'RUNX-2612-0043',
          badge: 'draft',
          orderStatus: 'Draft',
          customerName: null,
          customerPhone: null,
          source: 'Instagram',
        }),
      ]),
    );
    renderPage(<OrdersPage canCreate />, { path: '/orders' });

    expect(
      await screen.findByRole('link', { name: 'RUNX-2612-0042' }),
    ).toHaveAttribute('href', '/orders/00000000-0000-4000-8000-000000000001');
    expect(screen.getAllByText('منى أحمد').length).toBeGreaterThan(0);
    expect(screen.getAllByText('واتساب').length).toBeGreaterThan(0);
    expect(screen.getAllByText('بانتظار التأكيد').length).toBeGreaterThan(0);
    expect(screen.getAllByText('مسودة').length).toBeGreaterThan(0);
    expect(screen.getAllByText('بدون اسم').length).toBeGreaterThan(0);
    const phone = screen.getAllByText('+201012345678')[0];
    expect(phone).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('link', { name: 'طلب جديد' })).toHaveAttribute(
      'href',
      '/orders/new',
    );
  });

  it('reads the search and filters from the address and sends them', async () => {
    const fetch = answerFetch(200, page([row()]));
    renderPage(<OrdersPage canCreate />, {
      path: '/orders?q=RUNX&status=Draft&source=Phone&from=2026-12-01&to=2026-12-18',
    });
    await screen.findByRole('link', { name: 'RUNX-2612-0042' });
    expect(urls(fetch)).toContain(
      '/api/admin/orders?q=RUNX&status=Draft&source=Phone&from=2026-12-01&to=2026-12-18',
    );
    expect(screen.getByRole('searchbox')).toHaveValue('RUNX');
  });

  it('writes a typed search and a chosen filter to the request', async () => {
    const fetch = answerFetch(200, page([row()]));
    const user = userEvent.setup();
    renderPage(<OrdersPage canCreate />, { path: '/orders' });
    await screen.findByRole('link', { name: 'RUNX-2612-0042' });

    await user.type(screen.getByRole('searchbox'), '0101');
    await waitFor(() =>
      expect(urls(fetch)).toContain('/api/admin/orders?q=0101'),
    );
    await user.selectOptions(screen.getByLabelText('المصدر'), 'WhatsApp');
    await waitFor(() =>
      expect(urls(fetch)).toContain('/api/admin/orders?q=0101&source=WhatsApp'),
    );
    await user.click(screen.getByRole('button', { name: 'المسودات' }));
    await waitFor(() =>
      expect(urls(fetch)).toContain(
        '/api/admin/orders?q=0101&status=Draft&source=WhatsApp',
      ),
    );
  });

  it('shows an empty state, and a clear action when filtered', async () => {
    answerFetch(200, page([]));
    const user = userEvent.setup();
    renderPage(<OrdersPage canCreate />, { path: '/orders?q=nothing' });
    expect(
      await screen.findByText('لا توجد طلبات تطابق البحث.'),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'مسح البحث والفلاتر' }),
    );
    expect(await screen.findByText(/لا توجد طلبات بعد/)).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('opens on a dashboard queue, shows it as a chip, keeps it with a status filter, and removes it (specs/011 R13)', async () => {
    const fetch = answerFetch(200, page([row()]));
    const user = userEvent.setup();
    renderPage(<OrdersPage canCreate />, { path: '/orders?queue=on_hold' });
    await screen.findByRole('link', { name: 'RUNX-2612-0042' });

    expect(urls(fetch)).toContain('/api/admin/orders?queue=on_hold');
    const chip = screen.getByRole('status', { name: 'قائمة من لوحة التحكم' });
    expect(chip).toHaveTextContent('معلّق');

    await user.click(screen.getByRole('button', { name: 'المسودات' }));
    await waitFor(() =>
      expect(urls(fetch)).toContain('/api/admin/orders?status=Draft&queue=on_hold'),
    );

    await user.click(screen.getByRole('button', { name: 'إزالة: معلّق' }));
    await waitFor(() =>
      expect(urls(fetch)).toContain('/api/admin/orders?status=Draft'),
    );
    expect(screen.queryByRole('status', { name: 'قائمة من لوحة التحكم' })).not.toBeInTheDocument();
  });

  it('drops an unknown queue from the address', async () => {
    const fetch = answerFetch(200, page([row()]));
    renderPage(<OrdersPage canCreate />, { path: '/orders?queue=shipped' });
    await screen.findByRole('link', { name: 'RUNX-2612-0042' });
    expect(urls(fetch)).toContain('/api/admin/orders');
    expect(urls(fetch).some((url) => url.includes('queue='))).toBe(false);
  });

  it('shows loading, then an error with retry', async () => {
    answerFetch(500, { code: 'unknown' });
    renderPage(<OrdersPage canCreate />, { path: '/orders' });
    expect(screen.getByRole('status')).toBeInTheDocument();
    // The query client retries once, a second later.
    expect(
      await screen.findByRole('alert', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'إعادة المحاولة' }),
    ).toBeInTheDocument();
  });

  it('hides "new order" from a member without orders.create_manual', async () => {
    answerFetch(200, page([row()]));
    renderPage(<OrdersPage canCreate={false} />, { path: '/orders' });
    await screen.findByRole('link', { name: 'RUNX-2612-0042' });
    expect(
      screen.queryByRole('link', { name: 'طلب جديد' }),
    ).not.toBeInTheDocument();
  });

  it('reads in English, left to right text for the badge and source', async () => {
    answerFetch(200, page([row()]));
    renderPage(<OrdersPage canCreate />, { path: '/orders', locale: 'en' });
    await screen.findByRole('link', { name: 'RUNX-2612-0042' });
    expect(screen.getAllByText('Awaiting confirmation').length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText('WhatsApp').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'New order' })).toBeInTheDocument();
  });

  it('names every badge and source in both languages, and keeps numbers left to right', async () => {
    const badges = [
      'draft',
      'awaiting_confirmation',
      'awaiting_deposit',
      'ready',
      'in_fulfillment',
      'partially_shipped',
      'out_for_delivery',
      'delivered',
      'delivery_failed',
      'on_hold',
      'cancelled',
    ] as const;
    const sources = [
      'Storefront',
      'WhatsApp',
      'Instagram',
      'Facebook',
      'Phone',
      'Other',
    ] as const;
    const rows = badges.map((badge, i) =>
      row({
        id: `id-${i}`,
        orderNumber: `RUNX-2612-00${10 + i}`,
        badge,
        source: sources[i % sources.length],
      }),
    );
    const expected = {
      ar: {
        badges: [
          'مسودة',
          'بانتظار التأكيد',
          'بانتظار العربون',
          'جاهز للتجهيز',
          'جاري التجهيز',
          'شُحن جزئيًا',
          'خرج للتوصيل',
          'تم التسليم',
          'فشل التوصيل',
          'معلّق',
          'ملغي',
        ],
        sources: [
          'المتجر',
          'واتساب',
          'إنستجرام',
          'فيسبوك',
          'مكالمة هاتفية',
          'أخرى',
        ],
      },
      en: {
        badges: [
          'Draft',
          'Awaiting confirmation',
          'Awaiting deposit',
          'Ready for fulfillment',
          'In fulfillment',
          'Partially shipped',
          'Out for delivery',
          'Delivered',
          'Delivery failed',
          'On hold',
          'Cancelled',
        ],
        sources: [
          'Storefront',
          'WhatsApp',
          'Instagram',
          'Facebook',
          'Phone call',
          'Other',
        ],
      },
    };
    for (const locale of ['ar', 'en'] as const) {
      answerFetch(200, page(rows));
      const { unmount } = renderPage(<OrdersPage canCreate />, {
        path: '/orders',
        locale,
      });
      const link = await screen.findByRole('link', { name: 'RUNX-2612-0010' });
      expect(link).toHaveAttribute('dir', 'ltr');
      for (const text of [
        ...expected[locale].badges,
        ...expected[locale].sources,
      ]) {
        expect(screen.getAllByText(text).length).toBeGreaterThan(0);
      }
      expect(document.body.textContent).not.toMatch(
        /awaiting_|in_fulfillment|on_hold/,
      );
      unmount();
    }
  });
});
