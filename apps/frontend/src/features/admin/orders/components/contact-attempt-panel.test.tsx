import type { PermissionKey } from '@orderflow/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { OrderDetailPage } from '../order-detail-page';
import {
  actionResult,
  answerInTurn,
  ORDER_ID,
  sent,
  testOrder,
  UPDATED_AT,
} from '../test-order';

afterEach(() => vi.unstubAllGlobals());

const CONFIRM: PermissionKey[] = ['orders.confirm'];
const BOTH: PermissionKey[] = ['orders.confirm', 'orders.deposit'];

function open(permissions: PermissionKey[]) {
  renderPage(<OrderDetailPage canEdit={false} permissions={permissions} />, {
    path: `/orders/${ORDER_ID}`,
    route: '/orders/:id',
  });
}

const panel = () => screen.findByRole('form', { name: 'التأكيد مع العميل' });

describe('ContactAttemptPanel', () => {
  it('offers the four results', async () => {
    answerInTurn([200, testOrder()]);
    open(CONFIRM);
    const form = await panel();
    for (const name of ['أكّد الطلب', 'رفض الطلب', 'لم يرد', 'رقم خاطئ'])
      expect(within(form).getByRole('radio', { name })).toBeInTheDocument();
  });

  it('sends a confirmed call with expectedUpdatedAt, then shows the ready outcome', async () => {
    const ready = testOrder({
      orderStatus: 'Ready',
      badge: 'ready',
      editable: false,
      updatedAt: '2026-12-18T10:06:00.000Z',
      contact: {
        confirmed: true,
        latest: {
          result: 'Confirmed',
          notes: null,
          at: '2026-12-18T10:06:00.000Z',
          by: { email: 'sara@example.com' },
        },
      },
    });
    const fetch = answerInTurn(
      [200, testOrder()],
      [200, actionResult('ready', ready)],
    );
    const user = userEvent.setup();
    open(CONFIRM);
    const form = await panel();
    await user.click(within(form).getByRole('radio', { name: 'أكّد الطلب' }));
    await user.click(
      within(form).getByRole('button', { name: 'تسجيل المحاولة' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent(
      'تم التأكيد وحُجز المخزون',
    );
    expect(sent(fetch, 1)).toEqual({
      method: 'POST',
      url: `/api/admin/orders/${ORDER_ID}/contact-attempts`,
      body: expect.objectContaining({
        expectedUpdatedAt: UPDATED_AT,
        result: 'Confirmed',
        deposit: null,
      }) as unknown,
    });
    // Ready: no more calls to record.
    expect(
      screen.queryByRole('form', { name: 'التأكيد مع العميل' }),
    ).not.toBeInTheDocument();
  });

  it('requires a result', async () => {
    const fetch = answerInTurn([200, testOrder()]);
    const user = userEvent.setup();
    open(CONFIRM);
    const form = await panel();
    await user.click(
      within(form).getByRole('button', { name: 'تسجيل المحاولة' }),
    );
    expect(
      await within(form).findByText('اختر نتيجة المكالمة'),
    ).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('is not rendered without orders.confirm', async () => {
    answerInTurn([200, testOrder()]);
    open([]);
    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.queryByRole('form', { name: 'التأكيد مع العميل' }),
    ).not.toBeInTheDocument();
  });

  it('offers the deposit only for "Confirmed", and only with orders.deposit', async () => {
    answerInTurn([200, testOrder()]);
    const user = userEvent.setup();
    open(BOTH);
    const form = await panel();
    await user.click(within(form).getByRole('radio', { name: 'لم يرد' }));
    expect(
      within(form).queryByText('طلب عربون قبل الحجز'),
    ).not.toBeInTheDocument();
    await user.click(within(form).getByRole('radio', { name: 'أكّد الطلب' }));
    await user.click(
      within(form).getByRole('checkbox', { name: 'طلب عربون قبل الحجز' }),
    );
    expect(within(form).getByLabelText('المبلغ')).toHaveAttribute('dir', 'ltr');
    expect(within(form).getByLabelText('وسيلة التحويل')).toBeInTheDocument();
  });

  it('hides the deposit without orders.deposit', async () => {
    answerInTurn([200, testOrder()]);
    const user = userEvent.setup();
    open(CONFIRM);
    const form = await panel();
    await user.click(within(form).getByRole('radio', { name: 'أكّد الطلب' }));
    expect(
      within(form).queryByRole('checkbox', { name: 'طلب عربون قبل الحجز' }),
    ).not.toBeInTheDocument();
  });

  it('sends the deposit with a confirmed call and shows the amount error from a 400', async () => {
    const fetch = answerInTurn(
      [200, testOrder()],
      [
        400,
        {
          code: 'invalid_input',
          message: 'x',
          fields: { 'deposit.amount': 'above_total' },
        },
      ],
    );
    const user = userEvent.setup();
    open(BOTH);
    const form = await panel();
    await user.click(within(form).getByRole('radio', { name: 'أكّد الطلب' }));
    await user.click(
      within(form).getByRole('checkbox', { name: 'طلب عربون قبل الحجز' }),
    );
    await user.type(within(form).getByLabelText('المبلغ'), '900');
    await user.type(within(form).getByLabelText('وسيلة التحويل'), 'InstaPay');
    await user.click(
      within(form).getByRole('button', { name: 'تسجيل المحاولة' }),
    );

    expect(
      await within(form).findByText('العربون أكبر من إجمالي الطلب'),
    ).toBeInTheDocument();
    expect(sent(fetch, 1).body).toMatchObject({
      result: 'Confirmed',
      deposit: { amount: '900.00', channel: 'InstaPay', reference: null },
    });
  });

  it('does not ask for a disposition on "Refused" without a received deposit', async () => {
    answerInTurn([200, testOrder()]);
    const user = userEvent.setup();
    open(BOTH);
    const form = await panel();
    await user.click(within(form).getByRole('radio', { name: 'رفض الطلب' }));
    expect(
      within(form).queryByRole('radio', { name: 'احتُفظ به' }),
    ).not.toBeInTheDocument();
  });

  it('requires the disposition on "Refused" when the deposit is received', async () => {
    const user = userEvent.setup();
    answerInTurn([
      200,
      testOrder({
        contact: { confirmed: true, latest: null },
        deposit: {
          status: 'Received',
          amount: '200.00',
          channel: 'InstaPay',
          reference: null,
          receivedBy: { email: 'sara@example.com' },
          receivedAt: UPDATED_AT,
          disposition: null,
        },
      }),
    ]);
    open(BOTH);
    const form = await panel();
    await user.click(within(form).getByRole('radio', { name: 'رفض الطلب' }));
    expect(
      within(form).getByRole('radio', { name: 'احتُفظ به' }),
    ).toBeInTheDocument();
    await user.click(
      within(form).getByRole('button', { name: 'تسجيل المحاولة' }),
    );
    expect(
      await within(form).findByText('اختر ماذا حدث للعربون المستلم'),
    ).toBeInTheDocument();
  });

  it('keeps the panel for another call after "recorded", and shows the error with a retry', async () => {
    const after = testOrder({
      updatedAt: '2026-12-18T10:06:00.000Z',
      contact: {
        confirmed: false,
        latest: {
          result: 'NoAnswer',
          notes: 'جرس بدون رد',
          at: '2026-12-18T10:06:00.000Z',
          by: { email: 'sara@example.com' },
        },
      },
    });
    const fetch = answerInTurn(
      [200, testOrder()],
      [500, { code: 'unknown', message: 'x' }],
      [200, actionResult('recorded', after)],
    );
    const user = userEvent.setup();
    open(CONFIRM);
    const form = await panel();
    await user.click(within(form).getByRole('radio', { name: 'لم يرد' }));
    await user.type(within(form).getByLabelText('ملاحظة'), 'جرس بدون رد');
    await user.click(
      within(form).getByRole('button', { name: 'تسجيل المحاولة' }),
    );

    const alert = await within(form).findByRole('alert');
    await user.click(
      within(alert).getByRole('button', { name: 'إعادة المحاولة' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent(
      'سُجّلت المحاولة',
    );
    expect(sent(fetch, 2).body).toMatchObject({
      result: 'NoAnswer',
      notes: 'جرس بدون رد',
    });
    const latest = screen.getByRole('region', { name: 'آخر محاولة' });
    expect(latest).toHaveTextContent('لم يرد');
    expect(latest).toHaveTextContent('sara@example.com');
    expect(latest).toHaveTextContent('جرس بدون رد');
    expect(await panel()).toBeInTheDocument();
  });

  it('keeps what was typed after a stale answer, says so, and retries with the newer version', async () => {
    const NEWER = '2026-12-18T10:09:00.000Z';
    const newer = testOrder({ updatedAt: NEWER, notes: 'عدّلها زميل' });
    const fetch = answerInTurn(
      [200, testOrder()],
      [409, { code: 'order_stale', message: 'x', order: newer }],
      [
        200,
        actionResult(
          'recorded',
          testOrder({ updatedAt: '2026-12-18T10:10:00.000Z' }),
        ),
      ],
    );
    const user = userEvent.setup();
    open(CONFIRM);
    const form = await panel();
    await user.click(within(form).getByRole('radio', { name: 'لم يرد' }));
    await user.type(within(form).getByLabelText('ملاحظة'), 'اتصلت مرتين');
    await user.click(
      within(form).getByRole('button', { name: 'تسجيل المحاولة' }),
    );

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'تغيّر الطلب منذ فتحته',
    );
    expect(within(form).getByLabelText('ملاحظة')).toHaveValue('اتصلت مرتين');
    expect(within(form).getByRole('radio', { name: 'لم يرد' })).toBeChecked();

    await user.click(
      within(form).getByRole('button', { name: 'تسجيل المحاولة' }),
    );
    await screen.findByRole('status');
    expect(sent(fetch, 2).body).toMatchObject({
      expectedUpdatedAt: NEWER,
      result: 'NoAnswer',
      notes: 'اتصلت مرتين',
    });
  });

  it('hides "Refused" on a received deposit without orders.deposit, and says why', async () => {
    const received = testOrder({
      contact: { confirmed: true, latest: null },
      deposit: {
        status: 'Received',
        amount: '200.00',
        channel: 'InstaPay',
        reference: null,
        receivedBy: { email: 'sara@example.com' },
        receivedAt: UPDATED_AT,
        disposition: null,
      },
    });
    answerInTurn([200, received]);
    open(CONFIRM);
    const form = await panel();
    expect(
      within(form).queryByRole('radio', { name: 'رفض الطلب' }),
    ).not.toBeInTheDocument();
    expect(within(form).getByText(/يحتاج صلاحية العربون/)).toBeInTheDocument();
    for (const name of ['أكّد الطلب', 'لم يرد', 'رقم خاطئ'])
      expect(within(form).getByRole('radio', { name })).toBeInTheDocument();
  });

  it('offers "Refused" without orders.deposit when no deposit was received', async () => {
    answerInTurn([200, testOrder()]);
    open(CONFIRM);
    const form = await panel();
    expect(
      within(form).getByRole('radio', { name: 'رفض الطلب' }),
    ).toBeInTheDocument();
    expect(
      within(form).queryByText(/يحتاج صلاحية العربون/),
    ).not.toBeInTheDocument();
  });
});
