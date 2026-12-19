import type { Page, ReadyOrderRow } from '@orderflow/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { ReadyListPage } from './ready-list-page';
import { answerInTurn, result, sent, view } from './test-preparation';

afterEach(() => vi.unstubAllGlobals());

const row = (extra: Partial<ReadyOrderRow> = {}): ReadyOrderRow => ({
  id: '00000000-0000-4000-8000-000000000001',
  orderNumber: 'RUNX-2612-0001',
  customerName: 'منى أحمد',
  activeLineCount: 2,
  pieceCount: 5,
  depositStatus: 'Received',
  readyAt: '2026-12-19T08:00:00.000Z',
  ...extra,
});

const page = (items: ReadyOrderRow[]): Page<ReadyOrderRow> => ({ items, page: 1, pageSize: 25, total: items.length });

describe('ReadyListPage (specs/008-ready-list-picking US1)', () => {
  it('lists the ready orders in the order the API gives, with their counts', async () => {
    answerInTurn([200, page([row(), row({ id: '00000000-0000-4000-8000-000000000002', orderNumber: 'RUNX-2612-0002', customerName: null })])]);
    renderPage(<ReadyListPage canStart />, { path: '/fulfillment' });

    const rows = await screen.findAllByRole('row');
    expect(rows[1]).toHaveTextContent('RUNX-2612-0001');
    expect(rows[1]).toHaveTextContent('العربون مستلم');
    expect(rows[2]).toHaveTextContent('RUNX-2612-0002');
    expect(rows[2]).toHaveTextContent('بدون اسم');
    expect(screen.getByText('2 طلب')).toBeInTheDocument();
  });

  it('starts an order and opens its preparation', async () => {
    const fetch = answerInTurn([200, page([row()])], [200, result('started', view())]);
    renderPage(<ReadyListPage canStart />, { path: '/fulfillment' });

    await userEvent.click(await screen.findByRole('button', { name: 'ابدأ التجهيز' }));

    expect(await screen.findByText('navigated')).toBeInTheDocument();
    expect(sent(fetch, 1)).toMatchObject({
      method: 'POST',
      url: '/api/admin/fulfillment/orders/00000000-0000-4000-8000-000000000001/start',
    });
  });

  it('says who started first when the start is refused', async () => {
    answerInTurn([200, page([row()])], [409, { code: 'preparation_already_started', message: 'x' }]);
    renderPage(<ReadyListPage canStart />, { path: '/fulfillment' });

    await userEvent.click(await screen.findByRole('button', { name: 'ابدأ التجهيز' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('بدأ تجهيز هذا الطلب بالفعل');
  });

  it('shows the empty state, and no start button without the permission', async () => {
    answerInTurn([200, page([])]);
    renderPage(<ReadyListPage canStart={false} />, { path: '/fulfillment' });
    expect(await screen.findByText('لا توجد طلبات جاهزة للتجهيز الآن.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ابدأ التجهيز' })).toBeNull();
  });

  it('speaks English left to right when asked', async () => {
    answerInTurn([200, page([row()])]);
    renderPage(<ReadyListPage canStart />, { path: '/fulfillment', locale: 'en' });
    expect(await screen.findByRole('button', { name: 'Start preparing' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ready list' })).toBeInTheDocument();
    expect(screen.getByText('Deposit received')).toBeInTheDocument();
  });
});
