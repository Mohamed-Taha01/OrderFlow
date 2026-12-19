import type { PermissionKey } from '@orderflow/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { PreparationPage } from './preparation-page';
import { answerInTurn, lineState, ME, ORDER_ID, OTHER, result, sent, view } from './test-preparation';

afterEach(() => vi.unstubAllGlobals());

const PICK: PermissionKey[] = ['fulfillment.pick'];

function open(permissions = PICK, locale: 'ar' | 'en' = 'ar') {
  renderPage(<PreparationPage me={ME} permissions={permissions} />, {
    path: `/fulfillment/orders/${ORDER_ID}`,
    route: '/fulfillment/orders/:id',
    locale,
  });
}

const someoneElse = { preparation: { by: { id: OTHER, email: 'other@example.com' }, since: '2026-12-19T09:00:00.000Z' } };

describe('PreparationPage (specs/008-ready-list-picking US1–US5)', () => {
  it('shows the current preparer and a pick form on each pickable line', async () => {
    answerInTurn([200, view()]);
    open();
    expect(await screen.findByText('me@example.com')).toBeInTheDocument();
    expect(screen.getByRole('form', { name: /تسجيل التجهيز/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'استلام التجهيز' })).toBeNull();
  });

  it('announces a start made from the ready list', async () => {
    answerInTurn([200, view()]);
    renderPage(<PreparationPage me={ME} permissions={PICK} />, {
      path: `/fulfillment/orders/${ORDER_ID}`,
      route: '/fulfillment/orders/:id',
      state: { outcome: 'started' },
    });
    expect(await screen.findByText('me@example.com')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('بدأ التجهيز.');
  });

  it('announces nothing when opened directly', async () => {
    answerInTurn([200, view()]);
    open();
    expect(await screen.findByText('me@example.com')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows a picked line with its last pick and no form', async () => {
    answerInTurn([
      200,
      view({}, [
        lineState({
          picked: true,
          latestPick: {
            status: 'Picked',
            expectedQuantity: 3,
            pickedQuantity: 3,
            by: { email: 'me@example.com' },
            at: '2026-12-19T09:05:00.000Z',
          },
        }),
      ]),
    ]);
    open();
    expect(await screen.findByText(/تم التجهيز/)).toBeInTheDocument();
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('shows a held line with its open case', async () => {
    answerInTurn([
      200,
      view({ badge: 'on_hold', lines: [{ ...view().order.lines[0], lineStatus: 'Held' }] }, [
        lineState({
          openDiscrepancy: {
            expectedQuantity: 3,
            actualQuantity: 1,
            reason: 'قطعة واحدة على الرف',
            reportedBy: { email: 'me@example.com' },
            reportedAt: '2026-12-19T09:05:00.000Z',
          },
        }),
      ]),
    ]);
    open();
    expect(await screen.findByText('فرق مخزون مفتوح')).toBeInTheDocument();
    expect(screen.getByText(/قطعة واحدة على الرف/)).toBeInTheDocument();
    expect(screen.getAllByText('معلّق').length).toBeGreaterThan(0);
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('offers a takeover to a colleague, with a confirmation naming the preparer', async () => {
    const fetch = answerInTurn([200, view(someoneElse)], [200, result('taken_over', view())]);
    open();

    expect(await screen.findByText('شخص آخر يجهّز هذا الطلب. استلم التجهيز لتكمل.')).toBeInTheDocument();
    expect(screen.queryByRole('form')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'استلام التجهيز' }));
    expect(screen.getByText(/بدلًا من other@example.com/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'تأكيد' }));

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(sent(fetch, 1)).toMatchObject({ method: 'POST', url: `/api/admin/fulfillment/orders/${ORDER_ID}/takeover` });
    expect(await screen.findByRole('form', { name: /تسجيل التجهيز/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('أصبح التجهيز باسمك.');
  });

  it('offers start on a Ready order', async () => {
    answerInTurn([200, view({ orderStatus: 'Ready', badge: 'ready', preparation: null })]);
    open();
    expect(await screen.findByRole('button', { name: 'ابدأ التجهيز' })).toBeInTheDocument();
  });

  it('offers no action without the permission', async () => {
    answerInTurn([200, view(someoneElse)]);
    open([]);
    const header = await screen.findByRole('region', { name: 'المجهِّز الحالي' });
    expect(within(header).queryByRole('button')).toBeNull();
  });

  it('speaks English when asked', async () => {
    answerInTurn([200, view()]);
    open(PICK, 'en');
    expect(await screen.findByText('Current preparer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record pick' })).toBeInTheDocument();
  });
});
