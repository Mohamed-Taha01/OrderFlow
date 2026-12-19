import type { InProgressOrderRow, Page } from '@orderflow/shared';
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { InProgressPage } from './in-progress-page';
import { answerInTurn, sent } from './test-preparation';

afterEach(() => vi.unstubAllGlobals());

const row = (extra: Partial<InProgressOrderRow> = {}): InProgressOrderRow => ({
  id: 'o1',
  orderNumber: 'RUNX-2612-0008',
  customerName: 'منى أحمد',
  orderStatus: 'InFulfillment',
  badge: 'on_hold',
  preparer: { email: 'ali@example.com' },
  since: '2026-12-19T09:00:00.000Z',
  toPick: 0,
  toReview: 2,
  toPack: 1,
  toShip: 0,
  openCases: 1,
  ...extra,
});

const page = (items: InProgressOrderRow[]): Page<InProgressOrderRow> => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
});

const open = (locale: 'ar' | 'en' = 'ar') => renderPage(<InProgressPage />, { path: '/preparation', locale });

describe('InProgressPage (specs/009-fulfillment-close FR-032)', () => {
  it('lists each order with its badge, preparer, and what waits on each step', async () => {
    const fetch = answerInTurn([
      200,
      page([
        row(),
        row({ id: 'o2', orderNumber: 'RUNX-2612-0009', orderStatus: 'Cancelled', badge: 'cancelled', preparer: null, toReview: 0, toPack: 0 }),
      ]),
    ]);
    open();
    const first = (await screen.findByRole('link', { name: 'RUNX-2612-0008' })).closest('tr')!;
    expect(sent(fetch, 0).url).toBe('/api/admin/fulfillment/in-progress');
    expect(within(first).getByRole('link')).toHaveAttribute('href', '/fulfillment/orders/o1');
    expect(first).toHaveTextContent('معلّق');
    expect(first).toHaveTextContent('ali@example.com');
    expect(within(first).getByText('١ فرق مفتوح')).toBeInTheDocument();
    expect(within(first).getByText('٢ للمراجعة')).toBeInTheDocument();
    expect(within(first).getByText('١ للتغليف')).toBeInTheDocument();
    expect(within(first).queryByText(/للتجهيز$/)).toBeNull();

    const second = screen.getByRole('link', { name: 'RUNX-2612-0009' }).closest('tr')!;
    expect(second).toHaveTextContent('ملغي');
    expect(second).toHaveTextContent('١ فرق مفتوح');
  });

  it('says when nothing is in preparation', async () => {
    answerInTurn([200, page([])]);
    open();
    expect(await screen.findByText('لا توجد طلبات قيد التجهيز الآن.')).toBeInTheDocument();
  });

  it('reads in English', async () => {
    answerInTurn([200, page([row()])]);
    open('en');
    expect(await screen.findByRole('heading', { name: 'In preparation' })).toBeInTheDocument();
    expect(await screen.findByText('2 to review')).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
  });
});
