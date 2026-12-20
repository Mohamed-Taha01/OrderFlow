import { Controller, Get, Param, Req, Res, StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDisk, serveFile, type StorageDisk } from '@nestjs/storage';
import { PublicRoute } from '../../common/auth/no-store-required.decorator';
import { ApiError } from '../../common/errors/api-error';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * The only keys this app writes: product photos (specs/003 research.md R2)
 * and the store logo (specs/012-release-candidate R4). Anything else is not found.
 */
const SERVED_KEY = new RegExp(`^stores/${UUID}/(photos|logo)/${UUID}\\.(jpg|png|webp)$`);

export const isServedKey = (key: string): boolean => SERVED_KEY.test(key);

const notFound = () => new ApiError(404, 'not_found', 'No such file.');

/**
 * `GET /api/files/*key`: serves LocalDisk photos in development, through the
 * Vite proxy (contracts/http-api.md § Files). With STORAGE_DRIVER=s3 the photos
 * come from the bucket's own domain and this route answers 404.
 */
@Controller('files')
export class FilesController {
  constructor(
    @InjectDisk('photos') private readonly photos: StorageDisk,
    private readonly config: ConfigService,
  ) {}

  @PublicRoute()
  @Get('*key')
  async serve(
    @Param('key') segments: string | string[],
    @Req() req: unknown,
    @Res({ passthrough: true }) res: unknown,
  ): Promise<StreamableFile | undefined> {
    if (this.config.get<string>('STORAGE_DRIVER') === 's3') throw notFound();
    const key = Array.isArray(segments) ? segments.join('/') : segments;
    if (!isServedKey(key)) throw notFound();
    return serveFile(this.photos, key, {
      req,
      res,
      disposition: 'inline',
      // A key is never rewritten: a new photo gets a new key.
      cacheControl: 'public, max-age=31536000, immutable',
    });
  }
}
