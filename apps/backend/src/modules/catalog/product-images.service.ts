import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { IMAGE_RULES, type ProductImageSummary } from '@orderflow/shared';
import { InjectDisk, type StorageDisk } from '@nestjs/storage';
import * as Sentry from '@sentry/nestjs';
import type { CurrentMember } from '../../common/auth/current-member';
import { ApiError } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { PHOTOS_DISK } from '../../infrastructure/storage/storage.module';
import { imageSummary } from './catalog.mapping';
import { productNotFound } from './catalog.errors';

const imageNotFound = () => new ApiError(HttpStatus.NOT_FOUND, 'not_found', 'No such photo.');

/**
 * Product photos (US4, research.md R2). The file is already on the photos
 * disk when `attach` runs; the row is written in a transaction, and the file
 * is removed again if that fails, so no file outlives a refused request.
 */
@Injectable()
export class ProductImagesService {
  private readonly logger = new Logger(ProductImagesService.name);

  constructor(
    private readonly tenant: TenantService,
    @InjectDisk(PHOTOS_DISK) private readonly photos: StorageDisk,
  ) {}

  async attach(
    member: CurrentMember,
    productId: string,
    stored: { key: string },
    color: string | null,
  ): Promise<ProductImageSummary> {
    try {
      return await this.tenant.withTenant(member.storeId, async (tx) => {
        await this.lockProduct(tx, member.storeId, productId);
        const count = await tx.productImage.count({ where: { storeId: member.storeId, productId } });
        if (count >= IMAGE_RULES.maxPerProduct) {
          throw new ApiError(HttpStatus.CONFLICT, 'too_many_images', 'This product has 20 photos already.');
        }
        const image = await tx.productImage.create({
          data: {
            storeId: member.storeId,
            productId,
            color: await this.productColor(tx, member.storeId, productId, color),
            url: this.photos.url(stored.key),
            storageKey: stored.key,
            sortOrder: count,
          },
        });
        return imageSummary(image);
      });
    } catch (error) {
      await this.discard(stored.key);
      throw error;
    }
  }

  updateColor(member: CurrentMember, imageId: string, color: string | null): Promise<ProductImageSummary> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const image = await this.find(tx, member.storeId, imageId);
      const updated = await tx.productImage.update({
        where: { id: image.id },
        data: { color: await this.productColor(tx, member.storeId, image.productId, color) },
      });
      return imageSummary(updated);
    });
  }

  /** The new order must name every photo of the product exactly once. */
  reorder(member: CurrentMember, productId: string, ids: readonly string[]): Promise<void> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      await this.lockProduct(tx, member.storeId, productId);
      const images = await tx.productImage.findMany({
        where: { storeId: member.storeId, productId },
        select: { id: true },
      });
      const current = new Set(images.map((image) => image.id));
      if (new Set(ids).size !== ids.length || ids.length !== current.size || ids.some((id) => !current.has(id))) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'validation_failed', 'List every photo of the product once.', {
          ids: 'order_mismatch',
        });
      }
      for (const [index, id] of ids.entries()) {
        await tx.productImage.update({ where: { id }, data: { sortOrder: index } });
      }
    });
  }

  /** Removes the row, then the file. A file that will not go is logged and left behind. */
  async remove(member: CurrentMember, imageId: string): Promise<void> {
    const key = await this.tenant.withTenant(member.storeId, async (tx) => {
      const image = await this.find(tx, member.storeId, imageId);
      await tx.productImage.delete({ where: { id: image.id } });
      return image.storageKey;
    });
    await this.discard(key);
  }

  private async find(tx: Tx, storeId: string, imageId: string) {
    const image = await tx.productImage.findFirst({ where: { id: imageId, storeId } });
    if (!image) throw imageNotFound();
    return image;
  }

  private async lockProduct(tx: Tx, storeId: string, productId: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM products WHERE id = ${productId}::uuid AND store_id = ${storeId}::uuid FOR UPDATE`;
    if (rows.length === 0) throw productNotFound();
  }

  /** A photo's color is one of the product's variant colors, ignoring case, in the variant's spelling. */
  private async productColor(tx: Tx, storeId: string, productId: string, color: string | null): Promise<string | null> {
    if (color === null) return null;
    const variants = await tx.productVariant.findMany({
      where: { storeId, productId, color: { not: null } },
      select: { color: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const match = variants.find((variant) => variant.color?.toLowerCase() === color.toLowerCase());
    if (!match?.color) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'validation_failed', 'Not one of the product colors.', {
        color: 'color_unknown',
      });
    }
    return match.color;
  }

  /** Deletes photo files whose rows are gone. A file that will not go is logged and left behind. */
  async discard(keys: string | readonly string[]): Promise<void> {
    if (typeof keys !== 'string' && keys.length === 0) return;
    try {
      await this.photos.delete(keys);
    } catch (error) {
      this.logger.error('A photo file could not be deleted; it stays on the disk.');
      Sentry.captureException(error);
    }
  }
}
