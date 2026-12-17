import { randomUUID } from 'node:crypto';
import {
  type CallHandler,
  Body,
  Controller,
  Delete,
  type ExecutionContext,
  HttpCode,
  HttpException,
  HttpStatus,
  Injectable,
  type NestInterceptor,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { type StoredUpload, uploadToDisk } from '@nestjs/storage';
import { IMAGE_RULES, type ProductImageSummary } from '@orderflow/shared';
import { catchError, type Observable, throwError } from 'rxjs';
import { type CurrentMember, Member, type MemberRequest } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiError } from '../../common/errors/api-error';
import { PHOTOS_DISK } from '../../infrastructure/storage/storage.module';
import { type ImageColor, imageColorSchema, type ImageOrder, imageOrderSchema } from './catalog.schemas';
import { ProductImagesService } from './product-images.service';

const Id = () => new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND });

/** The upload engine's 413 and 415 in this API's codes (contracts/http-api.md § Errors). */
@Injectable()
class ImageUploadErrors implements NestInterceptor {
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

/**
 * Streams one photo to the photos disk, under the caller's store. The guards
 * have run, so the member is on the request; the file's own name is never used.
 */
const photoUpload = FileInterceptor('file', {
  storage: uploadToDisk({
    disk: PHOTOS_DISK,
    contentTypes: [...IMAGE_RULES.contentTypes],
    key: (file, req: MemberRequest) => `stores/${req.member!.storeId}/photos/${randomUUID()}${file.extension}`,
  }),
  limits: { fileSize: IMAGE_RULES.maxBytes, files: 1 },
});

/** Product photos (contracts/http-api.md § Photos). Every route needs `catalog.manage`. */
@Controller('admin')
@RequirePermission('catalog.manage')
export class ProductImagesAdminController {
  constructor(private readonly images: ProductImagesService) {}

  @Post('products/:id/images')
  @UseInterceptors(ImageUploadErrors, photoUpload)
  upload(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @UploadedFile() file: StoredUpload | undefined,
    @Body({ schema: imageColorSchema }) input: ImageColor,
  ): Promise<ProductImageSummary> {
    if (!file) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'validation_failed', 'Attach a photo.', { file: 'required' });
    }
    return this.images.attach(member, id, file, input.color);
  }

  @Patch('images/:id')
  updateColor(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Body({ schema: imageColorSchema }) input: ImageColor,
  ): Promise<ProductImageSummary> {
    return this.images.updateColor(member, id, input.color);
  }

  @Put('products/:id/images/order')
  @HttpCode(HttpStatus.NO_CONTENT)
  reorder(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Body({ schema: imageOrderSchema }) input: ImageOrder,
  ): Promise<void> {
    return this.images.reorder(member, id, input.ids);
  }

  @Delete('images/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Member() member: CurrentMember, @Param('id', Id()) id: string): Promise<void> {
    return this.images.remove(member, id);
  }
}
