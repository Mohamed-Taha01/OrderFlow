import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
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
import { type CurrentMember, Member, type MemberRequest } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ImageUploadErrors } from '../../common/uploads/image-upload-errors';
import { PHOTOS_DISK } from '../../infrastructure/storage/storage.module';
import { type ImageColor, imageColorSchema, type ImageOrder, imageOrderSchema } from './catalog.schemas';
import { ProductImagesService } from './product-images.service';

const Id = () => new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND });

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
