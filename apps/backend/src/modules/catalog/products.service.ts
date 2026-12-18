import { HttpStatus, Injectable } from '@nestjs/common';
import type {
  AddVariants,
  CreateProduct,
  Page,
  ProductDetail,
  ProductRow,
  UpdateProduct,
  UpdateVariant,
  VariantDetail,
  VariantPick,
} from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { PermissionDenialService } from '../../common/auth/permission-denial.service';
import { ApiError, isUniqueViolation } from '../../common/errors/api-error';
import { productNotFound, taken, variantHasHistory, variantNotFound } from './catalog.errors';
import { ProductImagesService } from './product-images.service';
import { canDeleteVariant, checkVariantChange } from './variant-rules';
import { TenantService } from '../../common/tenant/tenant.service';
import { InventoryService } from '../inventory/inventory.service';
import type { Tx } from '../../common/tenant/with-tenant';
import type { Prisma } from '../../generated/prisma/client';
import {
  productDetail,
  productDetailInclude,
  productRow,
  productRowInclude,
  variantPick,
  variantPickInclude,
} from './catalog.mapping';
import { PAGE_SIZE, type ProductListQuery } from './catalog.schemas';

export { productNotFound } from './catalog.errors';

/** `%` and `_` typed in a search are letters, not wildcards (research.md R13). */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

type NewVariant = AddVariants['variants'][number];

/** What makes a variant's history (research.md R15). */
const historyCounts = { stockMovements: true, reservations: true, orderItems: true } as const;

@Injectable()
export class ProductsService {
  constructor(
    private readonly tenant: TenantService,
    private readonly inventory: InventoryService,
    private readonly denials: PermissionDenialService,
    private readonly images: ProductImagesService,
  ) {}

  async list(member: CurrentMember, query: ProductListQuery): Promise<Page<ProductRow>> {
    const where: Prisma.ProductWhereInput = {
      storeId: member.storeId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    };
    if (query.q) {
      const pattern = escapeLike(query.q);
      where.OR = [
        { name: { contains: pattern, mode: 'insensitive' } },
        { variants: { some: { sku: { contains: pattern, mode: 'insensitive' } } } },
      ];
    }
    return this.tenant.withTenant(member.storeId, async (tx) => {
      // One transaction is one connection: its queries run one after the other.
      const total = await tx.product.count({ where });
      const products = await tx.product.findMany({
        where,
        include: productRowInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      });
      return { items: products.map(productRow), page: query.page, pageSize: PAGE_SIZE, total };
    });
  }

  get(member: CurrentMember, productId: string): Promise<ProductDetail> {
    return this.tenant.withTenant(member.storeId, (tx) => this.detail(tx, member.storeId, productId));
  }

  /**
   * FR-004: the product, its variants, and their stock rows (from the
   * product_variants_inventory_row trigger), all at once or not at all.
   * Opening quantities need `inventory.receive` too (FR-021, research.md R11):
   * without it the request is refused, on record, before anything is written.
   */
  async create(member: CurrentMember, input: CreateProduct): Promise<ProductDetail> {
    await this.requireOpeningPermission(member, input.variants);
    return this.tenant.withTenant(member.storeId, async (tx) => {
      if (input.categoryId) await this.requireCategory(tx, member.storeId, input.categoryId);
      const product = await tx.product.create({
        data: {
          storeId: member.storeId,
          categoryId: input.categoryId,
          name: input.name,
          description: input.description,
          basePrice: input.basePrice,
        },
      });
      await this.insertWithOpenings(tx, member, product.id, input.variants);
      return this.detail(tx, member.storeId, product.id);
    });
  }

  /** US1 scenario 6: new pairs next to the existing variants, which keep their SKUs, stock, and history. */
  async addVariants(member: CurrentMember, productId: string, input: AddVariants): Promise<ProductDetail> {
    await this.requireOpeningPermission(member, input.variants);
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, storeId: member.storeId },
        select: { id: true },
      });
      if (!product) throw productNotFound();
      await this.insertWithOpenings(tx, member, product.id, input.variants);
      return this.detail(tx, member.storeId, product.id);
    });
  }

  /** The receipt form's picker (research.md R13): up to 20 variants matching a SKU or a product name. */
  /**
   * For each variant of `variantIds` in the store, whatever its status: its
   * photo (its color's first, else a general photo, else the product's
   * first) and whether it is for sale now, a published variant of a
   * published product (specs/006-admin-orders research.md R7).
   */
  async variantPhotos(
    tx: Tx,
    storeId: string,
    variantIds: readonly string[],
  ): Promise<Map<string, { imageUrl: string | null; forSale: boolean }>> {
    if (variantIds.length === 0) return new Map();
    const variants = await tx.productVariant.findMany({
      where: { storeId, id: { in: [...new Set(variantIds)] } },
      select: {
        id: true,
        color: true,
        status: true,
        product: {
          select: {
            status: true,
            images: { select: { url: true, color: true, sortOrder: true, id: true } },
          },
        },
      },
    });
    const key = (value: string) => value.toLowerCase();
    return new Map(
      variants.map((variant) => {
        const images = [...variant.product.images].sort(
          (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
        );
        const own = variant.color
          ? images.find((image) => image.color && key(image.color) === key(variant.color!))
          : undefined;
        const photo = own ?? images.find((image) => !image.color) ?? images[0];
        return [
          variant.id,
          {
            imageUrl: photo?.url ?? null,
            forSale: variant.status === 'Published' && variant.product.status === 'Published',
          },
        ];
      }),
    );
  }

  async searchVariants(member: CurrentMember, q: string, forSale = false): Promise<VariantPick[]> {
    const pattern = escapeLike(q);
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const variants = await tx.productVariant.findMany({
        where: {
          storeId: member.storeId,
          ...(forSale ? { status: 'Published' as const, product: { status: 'Published' as const } } : {}),
          ...(q
            ? {
                OR: [
                  { sku: { contains: pattern, mode: 'insensitive' } },
                  { product: { name: { contains: pattern, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        include: variantPickInclude,
        orderBy: [{ sku: 'asc' }],
        take: PAGE_SIZE,
      });
      return variants.map(variantPick);
    });
  }

  /** FR-021: an opening quantity above 0 needs `inventory.receive`, checked and logged before any write. */
  private async requireOpeningPermission(member: CurrentMember, variants: readonly NewVariant[]): Promise<void> {
    if (variants.some((variant) => (variant.openingQuantity ?? 0) > 0)) {
      await this.denials.require(member, 'inventory.receive');
    }
  }

  /** The variants, then their opening balances, in the caller's transaction (research.md R12). */
  private async insertWithOpenings(
    tx: Tx,
    member: CurrentMember,
    productId: string,
    variants: readonly NewVariant[],
  ): Promise<void> {
    const ids = await this.insertVariants(tx, member.storeId, productId, variants);
    await this.inventory.recordOpenings(
      tx,
      member,
      variants.map((variant, index) => ({ variantId: ids[index], quantity: variant.openingQuantity ?? 0 })),
    );
  }

  // -------------------------------------------------------------------------
  // US6: edit, archive, restore, delete
  // -------------------------------------------------------------------------

  /** Name, text, category, base price, and Published or Archived. Stock is never touched. */
  update(member: CurrentMember, productId: string, input: UpdateProduct): Promise<ProductDetail> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const product = await tx.product.findFirst({ where: { id: productId, storeId: member.storeId }, select: { id: true } });
      if (!product) throw productNotFound();
      if (input.categoryId) await this.requireCategory(tx, member.storeId, input.categoryId);
      await tx.product.update({ where: { id: product.id }, data: input });
      return this.detail(tx, member.storeId, product.id);
    });
  }

  /**
   * SKU, own price, and status always; size and color only before any history
   * (FR-010). The row is locked so the history count holds while it is checked.
   */
  updateVariant(member: CurrentMember, variantId: string, input: UpdateVariant): Promise<VariantDetail> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const variant = await this.lockVariant(tx, member.storeId, variantId);
      if (checkVariantChange(variant, input, variant._count)) {
        throw new ApiError(HttpStatus.CONFLICT, 'variant_frozen', 'Size and color are fixed once a variant has history.');
      }
      try {
        await tx.productVariant.update({ where: { id: variant.id }, data: input });
      } catch (error) {
        if (isUniqueViolation(error, 'product_variants_store_id_sku_key')) throw taken('sku');
        if (isUniqueViolation(error, 'product_variants_pair_uq')) throw taken('size');
        throw error;
      }
      const product = await this.detail(tx, member.storeId, variant.productId);
      return product.variants.find((row) => row.id === variant.id)!;
    });
  }

  /** Only a variant nothing refers to; its zero balance row goes with it (research.md R15). */
  removeVariant(member: CurrentMember, variantId: string): Promise<void> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const variant = await this.lockVariant(tx, member.storeId, variantId);
      if (!canDeleteVariant(variant._count)) throw variantHasHistory();
      await tx.inventory.deleteMany({ where: { storeId: member.storeId, variantId: variant.id } });
      await tx.productVariant.delete({ where: { id: variant.id } });
    });
  }

  /**
   * Only when every variant can go. Variants, balance rows, and photo rows go
   * in the transaction; the photo files after it commits (research.md R2, R15).
   */
  async removeProduct(member: CurrentMember, productId: string): Promise<void> {
    const keys = await this.tenant.withTenant(member.storeId, async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM products WHERE id = ${productId}::uuid AND store_id = ${member.storeId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw productNotFound();
      const variants = await tx.productVariant.findMany({
        where: { storeId: member.storeId, productId },
        select: { id: true, _count: { select: historyCounts } },
      });
      if (variants.some((variant) => !canDeleteVariant(variant._count))) throw variantHasHistory();
      const ids = variants.map((variant) => variant.id);
      const images = await tx.productImage.findMany({
        where: { storeId: member.storeId, productId },
        select: { storageKey: true },
      });
      await tx.inventory.deleteMany({ where: { storeId: member.storeId, variantId: { in: ids } } });
      await tx.productVariant.deleteMany({ where: { storeId: member.storeId, id: { in: ids } } });
      await tx.productImage.deleteMany({ where: { storeId: member.storeId, productId } });
      await tx.product.delete({ where: { id: productId } });
      return images.map((image) => image.storageKey);
    });
    await this.images.discard(keys);
  }

  private async lockVariant(tx: Tx, storeId: string, variantId: string) {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM product_variants WHERE id = ${variantId}::uuid AND store_id = ${storeId}::uuid FOR UPDATE`;
    if (locked.length === 0) throw variantNotFound();
    return tx.productVariant.findFirstOrThrow({
      where: { id: variantId, storeId },
      select: { id: true, productId: true, size: true, color: true, _count: { select: historyCounts } },
    });
  }

  /** Reads one product of the store, or 404 (FR-028). */
  async detail(tx: Tx, storeId: string, productId: string): Promise<ProductDetail> {
    const product = await tx.product.findFirst({
      where: { id: productId, storeId },
      include: productDetailInclude,
    });
    if (!product) throw productNotFound();
    const openings = await tx.stockMovement.findMany({
      where: { storeId, movementType: 'Opening', variantId: { in: product.variants.map((v) => v.id) } },
      select: { variantId: true },
    });
    return productDetail(product, new Set(openings.map((o) => o.variantId)));
  }

  async requireCategory(tx: Tx, storeId: string, categoryId: string): Promise<void> {
    const category = await tx.category.findFirst({ where: { id: categoryId, storeId }, select: { id: true } });
    if (!category) throw new ApiError(HttpStatus.NOT_FOUND, 'not_found', 'No such category.');
  }

  /**
   * One insert per row, in order, so a unique violation names its row
   * (research.md R8). Each row is stamped a millisecond apart: rows written
   * in one transaction share `now()`, and the order staff entered them is the
   * order the screens show.
   */
  async insertVariants(
    tx: Tx,
    storeId: string,
    productId: string,
    variants: readonly NewVariant[],
  ): Promise<string[]> {
    const start = Date.now();
    const ids: string[] = [];
    for (const [index, variant] of variants.entries()) {
      try {
        const created = await tx.productVariant.create({
          data: {
            storeId,
            productId,
            sku: variant.sku,
            size: variant.size,
            color: variant.color,
            priceOverride: variant.priceOverride,
            createdAt: new Date(start + index),
          },
          select: { id: true },
        });
        ids.push(created.id);
      } catch (error) {
        if (isUniqueViolation(error, 'product_variants_store_id_sku_key')) {
          throw taken(`variants.${index}.sku`);
        }
        if (isUniqueViolation(error, 'product_variants_pair_uq')) {
          throw taken(`variants.${index}.size`);
        }
        throw error;
      }
    }
    return ids;
  }
}
