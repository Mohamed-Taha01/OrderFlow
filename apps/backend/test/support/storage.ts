import { InMemoryDisk, STORAGE_MODULE_OPTIONS } from '@nestjs/storage';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { PHOTOS_DISK } from '../../src/infrastructure/storage/storage.module';

/** The public address photos get in e2e tests. */
export const TEST_PHOTOS_URL = 'http://files.test';

/**
 * Replaces the photos disk with one that keeps files in memory, so no e2e
 * test touches the filesystem (research.md R1). The disk is returned for
 * assertions: `photos.keys()` lists what was stored.
 */
export function withInMemoryStorage(builder: TestingModuleBuilder): {
  builder: TestingModuleBuilder;
  photos: InMemoryDisk;
} {
  const photos = new InMemoryDisk({ publicUrl: TEST_PHOTOS_URL });
  return {
    builder: builder
      .overrideProvider(STORAGE_MODULE_OPTIONS)
      .useValue({ default: PHOTOS_DISK, disks: { [PHOTOS_DISK]: photos } }),
    photos,
  };
}
