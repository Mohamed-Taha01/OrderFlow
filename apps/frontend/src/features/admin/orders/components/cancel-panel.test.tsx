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

const CANCEL: PermissionKey[] = ['orders.cancel'];

const received = testOrder({
  orderStatus: 'Ready',
  badge: 'ready',
  editable: false,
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

function open(permissions: PermissionKey[]) {
  renderPage(<OrderDetailPage canEdit={false} permissions={permissions} />, {
    path: `/orders/${ORDER_ID}`,
    route: '/orders/:id',
  });
}

async function openForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'إلغاء الطلب' }));
  return screen.getByRole('form', { name: 'إلغاء الطلب' });
}

describe('CancelPanel', () => {
  it('requires a reason', async () => {
    const fetch = answerInTurn([200, testOrder()]);
    const user = userEvent.setup();
    open(CANCEL);
    const form = await openForm(user);
    await user.click(
      within(form).getByRole('button', { name: 'تأكيد الإلغاء' }),
    );
    expect(await within(form).findByLabelText('سبب الإلغاء')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('cancels with the reason and shows the outcome', async () => {
    const fetch = answerInTurn(
      [200, testOrder()],
      [
        200,
        actionResult(
          'cancelled',
          testOrder({
            orderStatus: 'Cancelled',
            badge: 'cancelled',
            editable: false,
          }),
        ),
      ],
    );
    const user = userEvent.setup();
    open(CANCEL);
    const form = await openForm(user);
    expect(within(form).queryByRole('radio')).not.toBeInTheDocument();
    await user.type(
      within(form).getByLabelText('سبب الإلغاء'),
      'العميل غيّر رأيه',
    );
    await user.click(
      within(form).getByRole('button', { name: 'تأكيد الإلغاء' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent('أُلغي الطلب');
    expect(sent(fetch, 1)).toEqual({
      method: 'POST',
      url: `/api/admin/orders/${ORDER_ID}/cancel`,
      body: {
        expectedUpdatedAt: UPDATED_AT,
        reason: 'العميل غيّر رأيه',
        disposition: null,
        dispositionNote: null,
      },
    });
    expect(
      screen.queryByRole('button', { name: 'إلغاء الطلب' }),
    ).not.toBeInTheDocument();
  });

  it('asks for the disposition of a received deposit, and requires it', async () => {
    const fetch = answerInTurn(
      [200, received],
      [
        200,
        actionResult(
          'cancelled',
          testOrder({
            ...received,
            orderStatus: 'Cancelled',
            badge: 'cancelled',
            deposit: { ...received.deposit, disposition: 'MovedToNewOrder' },
          }),
        ),
      ],
    );
    const user = userEvent.setup();
    open(['orders.cancel', 'orders.deposit']);
    const form = await openForm(user);
    await user.type(within(form).getByLabelText('سبب الإلغاء'), 'طلب جديد');
    await user.click(
      within(form).getByRole('button', { name: 'تأكيد الإلغاء' }),
    );
    expect(
      await within(form).findByText('اختر ماذا حدث للعربون المستلم'),
    ).toBeInTheDocument();

    await user.click(
      within(form).getByRole('radio', { name: 'نُقل إلى طلب جديد' }),
    );
    await user.click(
      within(form).getByRole('button', { name: 'تأكيد الإلغاء' }),
    );
    await screen.findByRole('status');
    expect(sent(fetch, 1).body).toMatchObject({
      disposition: 'MovedToNewOrder',
    });
    expect(screen.getByRole('region', { name: 'العربون' })).toHaveTextContent(
      'نُقل إلى طلب جديد',
    );
  });

  it('is hidden without orders.cancel', async () => {
    answerInTurn([200, testOrder()]);
    open(['orders.confirm']);
    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.queryByRole('button', { name: 'إلغاء الطلب' }),
    ).not.toBeInTheDocument();
  });

  it('is hidden when orderActions does not offer cancel: a shipment was delivered (E-21)', async () => {
    answerInTurn([
      200,
      testOrder({
        hasShipment: true,
        hasDeliveredShipment: true,
        orderStatus: 'InFulfillment',
        badge: 'partially_shipped',
        editable: false,
      }),
    ]);
    open(CANCEL);
    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.queryByRole('button', { name: 'إلغاء الطلب' }),
    ).not.toBeInTheDocument();
  });

  it('is hidden on a received deposit without orders.deposit', async () => {
    answerInTurn([200, received]);
    open(CANCEL);
    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.queryByRole('button', { name: 'إلغاء الطلب' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the reason after a stale answer and says the order changed', async () => {
    answerInTurn(
      [200, testOrder()],
      [
        409,
        {
          code: 'order_stale',
          message: 'x',
          order: testOrder({ updatedAt: '2026-12-18T10:09:00.000Z' }),
        },
      ],
    );
    const user = userEvent.setup();
    open(CANCEL);
    const form = await openForm(user);
    await user.type(within(form).getByLabelText('سبب الإلغاء'), 'طلب مكرر');
    await user.click(
      within(form).getByRole('button', { name: 'تأكيد الإلغاء' }),
    );
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'تغيّر الطلب منذ فتحته',
    );
    expect(within(form).getByLabelText('سبب الإلغاء')).toHaveValue('طلب مكرر');
  });
});
