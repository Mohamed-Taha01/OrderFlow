import { HttpStatus } from '@nestjs/common';
import { ApiError, isCheckViolation, isDatabaseUniqueViolation } from '../../common/errors/api-error';

/**
 * The refusals of the week-8 database functions as API answers
 * (specs/008-ready-list-picking contracts/database.md § Refusal codes,
 * research.md R13). `preparation_already_started` is answered by the service,
 * which adds the current preparer to the body.
 */

const CONFLICTS: Readonly<Record<string, string>> = {
  order_not_ready: 'This order is not ready for preparation.',
  preparation_already_started: 'This order is already being prepared.',
  order_not_in_fulfillment: 'This order is not being prepared.',
  already_current_preparer: 'You are already preparing this order.',
  not_current_preparer: 'Someone else is preparing this order. Take it over first.',
  line_not_open: 'This line is not open.',
  line_already_picked: 'This line is already picked.',
};

/** A unique index the functions check first; reaching it means a concurrent writer won. */
const INDEXES: Readonly<Record<string, string>> = {
  picking_records_one_picked: 'line_already_picked',
  stock_discrepancies_one_open: 'line_not_open',
};

export const lineNotFound = () =>
  new ApiError(HttpStatus.NOT_FOUND, 'line_not_found', 'This line is not on the order.');

/** The API answer for a function's refusal, or null for anything else. */
export function preparationRefusal(error: unknown): ApiError | null {
  if (isCheckViolation(error, 'order_not_found')) {
    return new ApiError(HttpStatus.NOT_FOUND, 'order_not_found', 'Order not found.');
  }
  if (isCheckViolation(error, 'line_not_found')) return lineNotFound();
  if (isCheckViolation(error, 'picked_above_quantity')) {
    return new ApiError(HttpStatus.BAD_REQUEST, 'invalid_input', 'At most the line quantity can be picked.', {
      pickedQuantity: 'above_quantity',
    });
  }
  if (isCheckViolation(error, 'reason_required')) {
    return new ApiError(HttpStatus.BAD_REQUEST, 'invalid_input', 'A short pick needs a reason.', {
      reason: 'required',
    });
  }
  for (const [code, message] of Object.entries(CONFLICTS)) {
    if (isCheckViolation(error, code)) return new ApiError(HttpStatus.CONFLICT, code, message);
  }
  for (const [index, code] of Object.entries(INDEXES)) {
    if (isDatabaseUniqueViolation(error, index)) return new ApiError(HttpStatus.CONFLICT, code, CONFLICTS[code]);
  }
  return null;
}
