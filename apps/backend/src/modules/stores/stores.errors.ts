import { HttpStatus } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error';

/** An unknown, malformed, or disabled store: the same 404 (specs/002 FR-025, specs/004 FR-002). */
export const storeNotFound = () => new ApiError(HttpStatus.NOT_FOUND, 'store_not_found', 'No such store.');
