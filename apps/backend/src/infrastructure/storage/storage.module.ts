import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LocalDisk, S3Disk, StorageModule as NestStorageModule } from '@nestjs/storage';
import { FilesController } from './files.controller';

/** The one disk this app has: product photos, public by nature (research.md R1). */
export const PHOTOS_DISK = 'photos';

/**
 * Product photo storage. `STORAGE_DRIVER=local`: apps/backend/var/uploads,
 * served by FilesController at `/api/files`. `s3`: a public Cloudflare R2
 * bucket, served by its own domain. E2E tests swap in an InMemoryDisk through
 * STORAGE_MODULE_OPTIONS (test/support/storage.ts).
 */
@Module({
  imports: [
    NestStorageModule.forRootAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        if (config.get<string>('STORAGE_DRIVER') === 's3') {
          return {
            default: PHOTOS_DISK,
            disks: {
              [PHOTOS_DISK]: new S3Disk({
                bucket: config.getOrThrow<string>('S3_BUCKET'),
                endpoint: config.getOrThrow<string>('S3_ENDPOINT'),
                region: config.get<string>('S3_REGION') ?? 'auto',
                publicUrl: config.getOrThrow<string>('PHOTOS_PUBLIC_URL'),
              }),
            },
          };
        }
        const publicUrl =
          config.get<string>('PHOTOS_PUBLIC_URL') ??
          `${config.getOrThrow<string>('APP_URL')}/api/files`;
        return {
          default: PHOTOS_DISK,
          disks: {
            [PHOTOS_DISK]: new LocalDisk({ root: resolve(process.cwd(), 'var/uploads'), publicUrl }),
          },
        };
      },
    }),
  ],
  controllers: [FilesController],
})
export class StorageModule {}
