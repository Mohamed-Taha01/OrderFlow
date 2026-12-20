import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Patch,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { type StoredUpload, uploadToDisk } from '@nestjs/storage';
import {
  IMAGE_RULES,
  type StoreLogo,
  type StoreSettings,
  type StoreSettingsUpdate,
  storeSettingsUpdateSchema,
} from '@orderflow/shared';
import { type CurrentMember, Member, type MemberRequest } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ImageUploadErrors } from '../../common/uploads/image-upload-errors';
import { PHOTOS_DISK } from '../../infrastructure/storage/storage.module';
import { StoresService } from './stores.service';

/**
 * Streams the logo to the photos disk under the caller's store, with the
 * product-photo rules. The guards have run, so the member is on the request;
 * the file's own name is never used.
 */
const logoUpload = FileInterceptor('file', {
  storage: uploadToDisk({
    disk: PHOTOS_DISK,
    contentTypes: [...IMAGE_RULES.contentTypes],
    key: (file, req: MemberRequest) => `stores/${req.member!.storeId}/logo/${randomUUID()}${file.extension}`,
  }),
  limits: { fileSize: IMAGE_RULES.maxBytes, files: 1 },
});

/**
 * `/api/admin/settings` (specs/011-daily-dashboard and
 * specs/012-release-candidate contracts/http-api.md): the store's identity,
 * its logo, and the three operating settings. Every route needs
 * `settings.manage`; anyone else gets 403 and a denial row (plan.md §10).
 * The store comes from the session, never from the request.
 */
@Controller('admin/settings')
@RequirePermission('settings.manage')
export class SettingsAdminController {
  constructor(private readonly stores: StoresService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(@Member() member: CurrentMember): Promise<StoreSettings> {
    return this.stores.settings(member);
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  update(
    @Member() member: CurrentMember,
    @Body({ schema: storeSettingsUpdateSchema }) input: StoreSettingsUpdate,
  ): Promise<StoreSettings> {
    return this.stores.updateSettings(member, input);
  }

  /** Replaces the logo (research.md R4). */
  @Put('logo')
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(ImageUploadErrors, logoUpload)
  setLogo(@Member() member: CurrentMember, @UploadedFile() file: StoredUpload | undefined): Promise<StoreLogo> {
    if (!file) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'validation_failed', 'Attach a logo.', { file: 'required' });
    }
    return this.stores.setLogo(member, file);
  }

  /** Removes the logo; 204 also when there was none. */
  @Delete('logo')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeLogo(@Member() member: CurrentMember): Promise<void> {
    return this.stores.removeLogo(member);
  }
}
