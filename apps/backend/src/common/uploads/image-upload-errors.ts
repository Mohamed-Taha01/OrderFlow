import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, type Observable, throwError } from 'rxjs';
import { ApiError } from '../errors/api-error';

/**
 * The upload engine's 413 and 415 in this API's codes, for every route that
 * takes an image: product photos (specs/003-product-catalog contracts/http-api.md
 * § Errors) and the store logo (specs/012-release-candidate research.md R4).
 */
@Injectable()
export class ImageUploadErrors implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpException && !(error instanceof ApiError)) {
          if (error.getStatus() === HttpStatus.PAYLOAD_TOO_LARGE) {
            return throwError(() => new ApiError(HttpStatus.PAYLOAD_TOO_LARGE, 'image_too_large', 'At most 5 MB.'));
          }
          if (error.getStatus() === HttpStatus.UNSUPPORTED_MEDIA_TYPE) {
            return throwError(
              () => new ApiError(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'image_type_invalid', 'JPEG, PNG, or WebP only.'),
            );
          }
        }
        return throwError(() => error);
      }),
    );
  }
}
