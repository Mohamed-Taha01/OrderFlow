import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { answerInTurn, line, ORDER_ID, result, sent, view } from '../test-preparation';
import { PickLineForm } from './pick-line-form';

afterEach(() => vi.unstubAllGlobals());

const open = () => renderPage(<PickLineForm orderId={ORDER_ID} line={line()} />, { path: '/pick' });
const quantity = () => screen.getByLabelText('الكمية الموجودة على الرف');

describe('PickLineForm (specs/008-ready-list-picking US2, US3)', () => {
  it('records the full line quantity by default', async () => {
    const fetch = answerInTurn([200, result('picked', view())]);
    open();
    expect(quantity()).toHaveValue(3);
    expect(screen.queryByLabelText('سبب النقص')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'تسجيل التجهيز' }));

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0)).toEqual({
      method: 'POST',
      url: `/api/admin/fulfillment/orders/${ORDER_ID}/lines/l1/pick`,
      body: { pickedQuantity: 3, reason: null },
    });
  });

  it('asks for a reason below the line quantity before sending', async () => {
    const fetch = answerInTurn([200, result('held', view())]);
    open();
    await userEvent.clear(quantity());
    await userEvent.type(quantity(), '1');
    expect(screen.getByLabelText('سبب النقص')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'تسجيل التجهيز' }));
    expect(await screen.findByText('هذا الحقل مطلوب')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('سبب النقص'), 'قطعة واحدة');
    await userEvent.click(screen.getByRole('button', { name: 'تسجيل التجهيز' }));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0).body).toEqual({ pickedQuantity: 1, reason: 'قطعة واحدة' });
  });

  it('refuses more than the line quantity, and shows the server refusal on the field', async () => {
    answerInTurn([400, { code: 'invalid_input', message: 'x', fields: { reason: 'required' } }]);
    open();
    await userEvent.clear(quantity());
    await userEvent.type(quantity(), '4');
    await userEvent.click(screen.getByRole('button', { name: 'تسجيل التجهيز' }));
    expect(await screen.findByText('الكمية أكبر من المطلوب في السطر')).toBeInTheDocument();

    await userEvent.clear(quantity());
    await userEvent.type(quantity(), '0');
    await userEvent.type(screen.getByLabelText('سبب النقص'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'تسجيل التجهيز' }));
    expect(await screen.findByText('هذا الحقل مطلوب')).toBeInTheDocument();
  });
});
