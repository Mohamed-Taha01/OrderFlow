import { HttpStatus } from '@nestjs/common';
import { ApiError, isCheckViolation } from '../../common/errors/api-error';
import { orderNotFound } from './orders.errors';

/**
 * The refusals of the week-7 database functions as API answers
 * (specs/007-order-confirmation contracts/database.md § Refusal codes,
 * contracts/http-api.md). Each function raises a check violation named after
 * its code (research.md R14).
 */

const CONFLICTS: Readonly<Record<string, string>> = {
  order_not_awaiting_confirmation: 'This order is not awaiting confirmation.',
  order_not_confirmed: 'The customer has not confirmed this order yet.',
  deposit_pending: 'This order is waiting for its deposit.',
  deposit_already_requested: 'A deposit is already requested on this order.',
  deposit_already_received: 'The deposit of this order is already received.',
  deposit_not_awaiting_transfer: 'This order has no deposit awaiting transfer.',
  order_already_cancelled: 'This order is already cancelled.',
  // Week 10 (specs/010-shipping-tracking research.md R8, R9).
  order_delivered: 'Part of this order has reached the customer: cancel the remaining lines instead.',
  line_cancel_not_allowed: 'A line can be cancelled on its own only while the order is ready or being prepared.',
  line_not_open: 'This line has already shipped or been cancelled.',
  disposition_required: 'Say what happens to the received deposit.',
  disposition_not_allowed: 'A deposit disposition does not apply here.',
};

/** Whether a function refused because the member saw an older order (research.md R12). */
export const isOrderStale = (error: unknown): boolean => isCheckViolation(error, 'order_stale');

/**
 * The API answer for a function's refusal, or null for anything else
 * (`order_stale` included: the caller answers it with the current order).
 * `amountField` names the deposit amount in the request body.
 */
export function confirmationRefusal(error: unknown, amountField = 'amount'): ApiError | null {
  if (isCheckViolation(error, 'order_not_found')) return orderNotFound();
  if (isCheckViolation(error, 'line_not_found')) {
    return new ApiError(HttpStatus.NOT_FOUND, 'line_not_found', 'This line is not on the order.');
  }
  if (isCheckViolation(error, 'reason_required')) {
    return new ApiError(HttpStatus.BAD_REQUEST, 'invalid_input', 'A cancellation needs a reason.', {
      reason: 'required',
    });
  }
  if (isCheckViolation(error, 'deposit_above_total')) {
    return new ApiError(
      HttpStatus.BAD_REQUEST,
      'invalid_input',
      'The deposit must be more than zero and at most the order total.',
      { [amountField]: 'above_total' },
    );
  }
  if (isCheckViolation(error, 'deposit_not_allowed')) {
    return new ApiError(
      HttpStatus.BAD_REQUEST,
      'invalid_input',
      'A deposit goes only with a confirmed call.',
      { deposit: 'not_allowed' },
    );
  }
  for (const [code, message] of Object.entries(CONFLICTS)) {
    if (isCheckViolation(error, code)) return new ApiError(HttpStatus.CONFLICT, code, message);
  }
  return null;
}

/**
 * A week-6 edit that would lower the total below a requested or received
 * deposit (the week-1 `orders_deposit_amount_check`, or the week-7 balance
 * rule) as 409 `deposit_above_total`, else null (research.md R13).
 */
export function depositAboveTotalOnEdit(error: unknown): ApiError | null {
  return isCheckViolation(error, 'orders_deposit_amount_check') ||
    isCheckViolation(error, 'orders_balance_due_check')
    ? new ApiError(
        HttpStatus.CONFLICT,
        'deposit_above_total',
        'The order total would fall below its deposit. Lower or withdraw the deposit first.',
      )
    : null;
}
