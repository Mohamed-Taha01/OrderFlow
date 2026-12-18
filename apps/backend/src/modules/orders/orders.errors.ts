import { HttpException, HttpStatus } from '@nestjs/common';
import type { CartChangeReason, CartChangedBody, CartQuote, MissingField, OrderDetail } from '@orderflow/shared';
import { ApiError, isCheckViolation } from '../../common/errors/api-error';
import type { RuleError } from './manual-order-rules';

/**
 * 409 `cart_changed` with the reasons and the fresh quote
 * (specs/005-storefront-checkout contracts/http-api.md). The error filter
 * passes the body through as it is, so the browser can replace its summary.
 */
export function cartChanged(reasons: CartChangeReason[], quote: CartQuote): HttpException {
  const body: CartChangedBody = {
    code: 'cart_changed',
    message: 'The cart changed since it was shown. Review it and send again.',
    reasons,
    quote,
  };
  return new HttpException(body, HttpStatus.CONFLICT);
}

/** 429 `too_many_orders`: 3 storefront orders in the last hour from this phone (research.md R7). */
export const tooManyOrders = () =>
  new ApiError(
    HttpStatus.TOO_MANY_REQUESTS,
    'too_many_orders',
    'Too many orders from this phone in the last hour.',
  );

// ---------------------------------------------------------------------------
// Admin orders (specs/006-admin-orders contracts/http-api.md)
// ---------------------------------------------------------------------------

/** 404: unknown, malformed, or another store's order: the same answer for each (FR-035). */
export const orderNotFound = () => new ApiError(HttpStatus.NOT_FOUND, 'order_not_found', 'Order not found.');

/** 404: a line id that is not an open line of this order. */
export const lineNotFound = (index: number) =>
  new ApiError(HttpStatus.NOT_FOUND, 'line_not_found', 'This line is not on the order.', {
    [`lines.${index}.id`]: 'line_not_found',
  });

/** 404: a variant that is not for sale, unknown, or another store's (FR-015). */
export const variantNotFound = (index: number) =>
  new ApiError(HttpStatus.NOT_FOUND, 'variant_not_found', 'This variant is not for sale.', {
    [`lines.${index}.variantId`]: 'variant_not_found',
  });

/** 400: an existing line cannot change its variant; remove it and add another. */
export const variantChanged = (index: number) =>
  new ApiError(HttpStatus.BAD_REQUEST, 'invalid_input', 'A line cannot change its variant.', {
    [`lines.${index}.variantId`]: 'variant_changed',
  });

/** 409: the order is past `AwaitingConfirmation` (BR-07, research.md R5). */
export const orderLocked = () =>
  new ApiError(HttpStatus.CONFLICT, 'order_locked', 'This order can no longer be changed.');

/** 409: an order awaiting confirmation would miss these items; it never goes back to Draft. */
export const orderIncomplete = (fields: readonly MissingField[]) =>
  new ApiError(
    HttpStatus.CONFLICT,
    'order_incomplete',
    'An order awaiting confirmation must stay complete.',
    Object.fromEntries(fields.map((field) => [field, 'required'])),
  );

/** 409: the last open line of an order awaiting confirmation cannot be removed (research.md R4). */
export const lastLine = () =>
  new ApiError(HttpStatus.CONFLICT, 'last_line', 'The last line of this order cannot be removed.');

/** 409 `order_stale` with the current order, so the screen can show it (research.md R6). */
export function orderStale(order: OrderDetail): HttpException {
  return new HttpException(
    { code: 'order_stale', message: 'The order changed since it was opened.', order },
    HttpStatus.CONFLICT,
  );
}

/** The answer for a broken rule from manual-order-rules.ts. */
export function ruleToApiError(error: RuleError): ApiError {
  const index = error.index ?? 0;
  switch (error.code) {
    case 'variant_not_found':
      return variantNotFound(index);
    case 'variant_changed':
      return variantChanged(index);
    case 'line_not_found':
      return lineNotFound(index);
    case 'last_line':
      return lastLine();
    case 'order_incomplete':
      return orderIncomplete(error.fields);
    case 'order_locked':
      return orderLocked();
  }
}

/** The triggers' refusal (`order_locked`, data-model.md § Migration) as 409, else null. */
export function lockedByDatabase(error: unknown): ApiError | null {
  return isCheckViolation(error, 'order_locked') ? orderLocked() : null;
}
