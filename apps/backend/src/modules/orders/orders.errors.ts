import { HttpException, HttpStatus } from '@nestjs/common';
import type { CartChangeReason, CartChangedBody, CartQuote } from '@orderflow/shared';
import { ApiError } from '../../common/errors/api-error';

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
