import { HttpStatus } from '@nestjs/common';
import { ApiError, isCheckViolation, isDatabaseUniqueViolation } from '../../common/errors/api-error';

/**
 * The refusals of the week-10 shipping functions as API answers
 * (specs/010-shipping-tracking contracts/database.md § Refusal codes,
 * research.md R16). Each function raises a check violation named after its
 * code; `order_stale` is answered by the service with the current view.
 */

const NOT_FOUND: Readonly<Record<string, string>> = {
  order_not_found: 'Order not found.',
  line_not_found: 'This line is not on the order.',
  shipment_not_found: 'Shipment not found.',
};

/** Input the database refused, as `invalid_input` with the field and its code. */
const FIELDS: Readonly<Record<string, [field: string, fieldCode: string, message: string]>> = {
  courier_required: ['courier', 'required', 'Name the courier.'],
  shipment_lines_invalid: ['lines', 'invalid', 'Choose each line once.'],
  shipment_quantity_mismatch: ['lines', 'quantity_mismatch', 'A line leaves whole, with its full quantity.'],
  agreement_required: [
    'customerAgreementNote',
    'required',
    'Lines stay behind: record that the customer agreed to a partial shipment.',
  ],
  agreement_not_needed: ['customerAgreementNote', 'not_needed', 'Every remaining line leaves: no agreement is needed.'],
};

const CONFLICTS: Readonly<Record<string, string>> = {
  order_not_in_fulfillment: 'This order is not being prepared.',
  line_not_open: 'This line is not open.',
  line_not_reviewed: 'Review this line before it ships.',
  line_not_packed: 'Pack this line before it ships.',
  reservation_missing: 'This line has no active reservation.',
  shipment_status_not_allowed: 'This shipment cannot move to that status.',
};

/** Triggers and indexes a concurrent writer can reach after the function's own check. */
const TRIGGERS: Readonly<Record<string, string>> = {
  shipments_record_rules: 'shipment_status_not_allowed',
  shipment_items_line_quantity: 'line_not_open',
};
const INDEXES: Readonly<Record<string, string>> = {
  shipment_items_store_id_order_item_id_key: 'line_not_open',
};

export const shipmentNotFound = () =>
  new ApiError(HttpStatus.NOT_FOUND, 'shipment_not_found', NOT_FOUND.shipment_not_found);

/** Whether a function refused because the member saw an older order. */
export const isShippingStale = (error: unknown): boolean => isCheckViolation(error, 'order_stale');

/** The API answer for a shipping function's refusal, or null for anything else. */
export function shippingRefusal(error: unknown): ApiError | null {
  for (const [code, message] of Object.entries(NOT_FOUND)) {
    if (isCheckViolation(error, code)) return new ApiError(HttpStatus.NOT_FOUND, code, message);
  }
  for (const [code, [field, fieldCode, message]] of Object.entries(FIELDS)) {
    if (isCheckViolation(error, code)) {
      return new ApiError(HttpStatus.BAD_REQUEST, 'invalid_input', message, { [field]: fieldCode });
    }
  }
  for (const [code, message] of Object.entries(CONFLICTS)) {
    if (isCheckViolation(error, code)) return new ApiError(HttpStatus.CONFLICT, code, message);
  }
  for (const [trigger, code] of Object.entries(TRIGGERS)) {
    if (isCheckViolation(error, trigger)) return new ApiError(HttpStatus.CONFLICT, code, CONFLICTS[code]);
  }
  for (const [index, code] of Object.entries(INDEXES)) {
    if (isDatabaseUniqueViolation(error, index)) return new ApiError(HttpStatus.CONFLICT, code, CONFLICTS[code]);
  }
  return null;
}
