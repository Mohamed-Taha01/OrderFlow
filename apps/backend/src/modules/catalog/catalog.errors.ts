import { HttpStatus } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error';

/** Another store's product, or none: the same 404 (FR-028). */
export const productNotFound = () => new ApiError(HttpStatus.NOT_FOUND, 'not_found', 'No such product.');

/**
 * The storefront's product 404 (specs/004-storefront contracts/http-api.md):
 * missing, archived, not for sale, or another store's all answer the same.
 */
export const storefrontProductNotFound = () =>
  new ApiError(HttpStatus.NOT_FOUND, 'product_not_found', 'No such product.');

export const variantNotFound = () => new ApiError(HttpStatus.NOT_FOUND, 'not_found', 'No such variant.');

/** A field marked `taken` on 409, the shape the forms read (contracts/http-api.md). */
export function taken(field: string): ApiError {
  return new ApiError(HttpStatus.CONFLICT, 'taken', `This ${field} is already taken.`, { [field]: 'taken' });
}

export const variantHasHistory = () =>
  new ApiError(
    HttpStatus.CONFLICT,
    'variant_has_history',
    'Stock movements, reservations, or orders refer to this variant. Archive it instead.',
  );
