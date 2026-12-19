import { HttpStatus } from '@nestjs/common';
import { confirmationRefusal, depositAboveTotalOnEdit, isOrderStale } from './order-confirmation.errors';

/** A raw-query CHECK violation, as the pg driver adapter reports a function's refusal. */
function refusal(code: string) {
  return {
    code: 'P2010',
    meta: {
      driverAdapterError: {
        cause: { originalCode: '23514', originalMessage: `order 1 refused: "${code}"`, kind: 'postgres' },
      },
    },
  };
}

const answer = (error: unknown, amountField?: string) => {
  const mapped = confirmationRefusal(error, amountField);
  return mapped ? { status: mapped.getStatus(), body: mapped.getResponse() } : null;
};

describe('confirmationRefusal (specs/007-order-confirmation contracts/database.md § Refusal codes)', () => {
  it('answers a missing order with 404 order_not_found', () => {
    expect(answer(refusal('order_not_found'))).toMatchObject({
      status: HttpStatus.NOT_FOUND,
      body: { code: 'order_not_found' },
    });
  });

  it.each([
    'order_not_awaiting_confirmation',
    'order_not_confirmed',
    'deposit_pending',
    'deposit_already_requested',
    'deposit_already_received',
    'deposit_not_awaiting_transfer',
    'order_already_cancelled',
    'order_delivered',
    'line_cancel_not_allowed',
    'line_not_open',
    'disposition_required',
    'disposition_not_allowed',
  ])('answers %s with 409 and the same code', (code) => {
    expect(answer(refusal(code))).toMatchObject({ status: HttpStatus.CONFLICT, body: { code } });
  });

  it('answers a line of another order with 404 and a cancel without a reason as a field error (week 10)', () => {
    expect(answer(refusal('line_not_found'))).toMatchObject({
      status: HttpStatus.NOT_FOUND,
      body: { code: 'line_not_found' },
    });
    expect(answer(refusal('reason_required'))).toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      body: { code: 'invalid_input', fields: { reason: 'required' } },
    });
  });

  it('answers a deposit above the total as a field error on the amount', () => {
    expect(answer(refusal('deposit_above_total'))).toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      body: { code: 'invalid_input', fields: { amount: 'above_total' } },
    });
    expect(answer(refusal('deposit_above_total'), 'deposit.amount')).toMatchObject({
      body: { fields: { 'deposit.amount': 'above_total' } },
    });
  });

  it('answers a deposit on a call that is not Confirmed as invalid input', () => {
    expect(answer(refusal('deposit_not_allowed'))).toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      body: { code: 'invalid_input', fields: { deposit: 'not_allowed' } },
    });
  });

  it('leaves order_stale to the caller, which adds the current order', () => {
    expect(answer(refusal('order_stale'))).toBeNull();
    expect(isOrderStale(refusal('order_stale'))).toBe(true);
    expect(isOrderStale(refusal('order_not_found'))).toBe(false);
  });

  it('does not match another constraint, a prefix, or another error', () => {
    expect(answer(refusal('inventory_physical_gte_reserved_check'))).toBeNull();
    expect(answer(refusal('order_not'))).toBeNull();
    expect(answer(new Error('boom'))).toBeNull();
  });
});

describe('depositAboveTotalOnEdit (week-6 edit, research.md R13)', () => {
  it('answers the week-1 deposit CHECK with 409 deposit_above_total', () => {
    const mapped = depositAboveTotalOnEdit(refusal('orders_deposit_amount_check'));
    expect(mapped?.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(mapped?.getResponse()).toMatchObject({ code: 'deposit_above_total' });
    expect(depositAboveTotalOnEdit(refusal('order_locked'))).toBeNull();
  });
});
