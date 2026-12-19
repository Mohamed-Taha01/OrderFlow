import type { DepositView, PermissionKey } from '@orderflow/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '@/lib/format';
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

const DEPOSIT: PermissionKey[] = ['orders.deposit'];

const awaiting: DepositView = {
  status: 'AwaitingTransfer',
  amount: '250.00',
  channel: 'Vodafone Cash',
  reference: 'TX-991',
  receivedBy: null,
  receivedAt: null,
  disposition: null,
};

const confirmed = { confirmed: true, latest: null };

function open(permissions: PermissionKey[]) {
  renderPage(<OrderDetailPage canEdit={false} permissions={permissions} />, {
    path: `/orders/${ORDER_ID}`,
    route: '/orders/:id',
  });
}

const panel = () => screen.findByRole('region', { name: 'العربون' });

describe('DepositPanel', () => {
  it('requests a deposit with an amount and a channel', async () => {
    const after = testOrder({
      contact: confirmed,
      deposit: { ...awaiting, reference: null },
      updatedAt: '2026-12-18T10:06:00.000Z',
    });
    const fetch = answerInTurn(
      [200, testOrder({ contact: confirmed })],
      [200, actionResult('updated', after)],
    );
    const user = userEvent.setup();
    open(DEPOSIT);
    const region = await panel();
    await user.click(within(region).getByRole('button', { name: 'طلب عربون' }));
    await user.type(within(region).getByLabelText('المبلغ'), '250');
    await user.type(
      within(region).getByLabelText('وسيلة التحويل'),
      'Vodafone Cash',
    );
    await user.click(
      within(region).getByRole('button', { name: 'حفظ العربون' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent('حُفظ العربون');
    expect(sent(fetch, 1)).toEqual({
      method: 'PUT',
      url: `/api/admin/orders/${ORDER_ID}/deposit`,
      body: {
        expectedUpdatedAt: UPDATED_AT,
        amount: '250.00',
        channel: 'Vodafone Cash',
        reference: null,
      },
    });
    expect(await panel()).toHaveTextContent('بانتظار التحويل');
  });

  it('shows an amount above the total as the field error from the 400', async () => {
    answerInTurn(
      [200, testOrder({ contact: confirmed })],
      [
        400,
        {
          code: 'invalid_input',
          message: 'x',
          fields: { amount: 'above_total' },
        },
      ],
    );
    const user = userEvent.setup();
    open(DEPOSIT);
    const region = await panel();
    await user.click(within(region).getByRole('button', { name: 'طلب عربون' }));
    await user.type(within(region).getByLabelText('المبلغ'), '9000');
    await user.type(within(region).getByLabelText('وسيلة التحويل'), 'InstaPay');
    await user.click(
      within(region).getByRole('button', { name: 'حفظ العربون' }),
    );
    expect(
      await within(region).findByText('العربون أكبر من إجمالي الطلب'),
    ).toBeInTheDocument();
    expect(within(region).getByLabelText('المبلغ')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('offers correct, withdraw, and receive only while awaiting transfer', async () => {
    answerInTurn([200, testOrder({ contact: confirmed, deposit: awaiting })]);
    open(DEPOSIT);
    const region = await panel();
    expect(region).toHaveTextContent('Vodafone Cash');
    expect(within(region).getByText('TX-991')).toHaveAttribute('dir', 'ltr');
    const amount = within(region)
      .getAllByText(
        (_, node) => node?.textContent === formatMoney('250.00', 'ar'),
      )
      .find((node) => node.tagName === 'SPAN');
    expect(amount).toHaveAttribute('dir', 'ltr');
    for (const name of [
      'تصحيح العربون',
      'سحب طلب العربون',
      'تم استلام العربون',
    ])
      expect(within(region).getByRole('button', { name })).toBeInTheDocument();
  });

  it('receives the deposit and shows who received it', async () => {
    const received = testOrder({
      orderStatus: 'Ready',
      badge: 'ready',
      editable: false,
      contact: confirmed,
      balanceDue: '500.00',
      deposit: {
        ...awaiting,
        status: 'Received',
        receivedBy: { email: 'sara@example.com' },
        receivedAt: '2026-12-18T10:07:00.000Z',
      },
      updatedAt: '2026-12-18T10:07:00.000Z',
    });
    const fetch = answerInTurn(
      [200, testOrder({ contact: confirmed, deposit: awaiting })],
      [200, actionResult('ready', received)],
    );
    const user = userEvent.setup();
    open(DEPOSIT);
    const region = await panel();
    await user.click(
      within(region).getByRole('button', { name: 'تم استلام العربون' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent('جاهز للتجهيز');
    expect(sent(fetch, 1)).toEqual({
      method: 'POST',
      url: `/api/admin/orders/${ORDER_ID}/deposit/receive`,
      body: { expectedUpdatedAt: UPDATED_AT },
    });
    const after = await panel();
    expect(after).toHaveTextContent('sara@example.com');
    expect(after.textContent).toContain(formatMoney('500.00', 'ar'));
    expect(within(after).queryByRole('button')).not.toBeInTheDocument();
  });

  it('withdraws the request', async () => {
    const fetch = answerInTurn(
      [200, testOrder({ contact: confirmed, deposit: awaiting })],
      [
        200,
        actionResult(
          'ready',
          testOrder({
            orderStatus: 'Ready',
            badge: 'ready',
            contact: confirmed,
          }),
        ),
      ],
    );
    const user = userEvent.setup();
    open(DEPOSIT);
    await user.click(
      within(await panel()).getByRole('button', { name: 'سحب طلب العربون' }),
    );
    await screen.findByRole('status');
    expect(sent(fetch, 1).url).toBe(
      `/api/admin/orders/${ORDER_ID}/deposit/withdraw`,
    );
  });

  it('shows the deposit read-only without orders.deposit', async () => {
    answerInTurn([200, testOrder({ contact: confirmed, deposit: awaiting })]);
    open(['orders.confirm']);
    const region = await panel();
    expect(region).toHaveTextContent('بانتظار التحويل');
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
  });

  it('says the order changed when receiving meets a newer version', async () => {
    answerInTurn(
      [200, testOrder({ contact: confirmed, deposit: awaiting })],
      [
        409,
        {
          code: 'order_stale',
          message: 'x',
          order: testOrder({
            contact: confirmed,
            deposit: awaiting,
            updatedAt: '2026-12-18T10:09:00.000Z',
          }),
        },
      ],
    );
    const user = userEvent.setup();
    open(DEPOSIT);
    const region = await panel();
    await user.click(
      within(region).getByRole('button', { name: 'تم استلام العربون' }),
    );
    expect(await within(region).findByRole('alert')).toHaveTextContent(
      'تغيّر الطلب منذ فتحته',
    );
  });
});
