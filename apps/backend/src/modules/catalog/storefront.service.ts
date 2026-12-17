import { Injectable } from '@nestjs/common';
import type {
  Page,
  StorefrontCategory,
  StorefrontProduct,
  StorefrontProductCard,
  StorefrontQuery,
} from '@orderflow/shared';
import type { Prisma } from '../../generated/prisma/client';
import { TenantService } from '../../common/tenant/tenant.service';
import { type Tx } from '../../common/tenant/with-tenant';
import { storeNotFound } from '../stores/stores.errors';
import { StoresService } from '../stores/stores.service';
import { storefrontProductNotFound } from './catalog.errors';
import {
  type CartVariant,
  filterCards,
  listedCategories,
  pageOf,
  sortCards,
  type StorefrontRow,
  toCard,
  toCartVariants,
  toProduct,
} from './storefront-rules';

export type { CartVariant } from './storefront-rules';

/**
 * What a customer may see of a store, found by its address
 * (specs/004-storefront research.md R1–R4). The slug only picks the store;
 * every read then runs in `withTenant(store.id)`, so RLS limits it to that
 * store exactly as it limits the admin. Only the columns in data-model.md
 * § Tables read are selected: never a SKU, a storage key, or a status.
 */
@Injectable()
export class StorefrontService {
  constructor(
    private readonly stores: StoresService,
    private readonly tenant: TenantService,
  ) {}

  async listProducts(slug: string, query: StorefrontQuery): Promise<Page<StorefrontProductCard>> {
    const { rows } = await this.read(slug, (tx, storeId) => this.forSale(tx, storeId));
    const cards = sortCards(filterCards(rows.map(toCard), query));
    const page = pageOf(cards, query.page);
    return { ...page, items: page.items.map((entry) => entry.card) };
  }

  async listCategories(slug: string): Promise<StorefrontCategory[]> {
    const { rows } = await this.read(slug, async (tx, storeId) => {
      const [products, categories] = await Promise.all([
        tx.product.findMany({ where: forSaleWhere(storeId), select: { categoryId: true } }),
        tx.category.findMany({
          where: { storeId, status: 'Active' },
          select: { id: true, name: true, status: true, sortOrder: true },
        }),
      ]);
      return { products, categories };
    });
    return listedCategories(rows.categories, rows.products);
  }

  async getProduct(slug: string, productId: string): Promise<StorefrontProduct> {
    const { rows, threshold } = await this.read(slug, (tx, storeId) =>
      this.forSale(tx, storeId, productId),
    );
    const row = rows[0];
    // Missing, archived, nothing for sale, or another store's: one answer (FR-023).
    if (!row) throw storefrontProductNotFound();
    return toProduct(row, threshold);
  }

  /**
   * The for-sale variants among `variantIds`, read inside the caller's
   * transaction (specs/005-storefront-checkout research.md R1): the orders
   * module prices a cart and an order with the catalog's own rules, without
   * reading the catalog's tables. An id that is not for sale here, or is
   * another store's, is simply absent.
   */
  async cartVariants(
    tx: Tx,
    storeId: string,
    variantIds: readonly string[],
    threshold: number,
  ): Promise<CartVariant[]> {
    if (variantIds.length === 0) return [];
    const rows = await tx.product.findMany({
      where: {
        storeId,
        status: 'Published',
        variants: { some: { id: { in: [...variantIds] }, status: 'Published' } },
      },
      select: {
        id: true,
        name: true,
        description: true,
        categoryId: true,
        basePrice: true,
        createdAt: true,
        variants: {
          where: { status: 'Published' },
          select: {
            id: true,
            sku: true,
            size: true,
            color: true,
            priceOverride: true,
            createdAt: true,
            inventory: { select: { physicalQuantity: true, reservedQuantity: true } },
          },
        },
        images: { select: { id: true, url: true, color: true, sortOrder: true } },
      },
    });
    const wanted = new Set(variantIds);
    return toCartVariants(rows, threshold).filter((variant) => wanted.has(variant.variantId));
  }

  /** Resolves the active store, then reads inside its tenant transaction. */
  private async read<T>(
    slug: string,
    fn: (tx: Tx, storeId: string) => Promise<T>,
  ): Promise<{ rows: T; threshold: number }> {
    const store = await this.stores.resolvePublic(slug);
    if (!store) throw storeNotFound();
    const rows = await this.tenant.withTenant(store.id, (tx) => fn(tx, store.id));
    return { rows, threshold: store.lowStockThreshold };
  }

  /** Published products with at least one published variant, with only those variants (research.md R4). */
  private forSale(tx: Tx, storeId: string, productId?: string): Promise<StorefrontRow[]> {
    return tx.product.findMany({
      where: { ...forSaleWhere(storeId), ...(productId ? { id: productId } : {}) },
      select: {
        id: true,
        name: true,
        description: true,
        categoryId: true,
        basePrice: true,
        createdAt: true,
        variants: {
          where: { status: 'Published' },
          select: {
            id: true,
            size: true,
            color: true,
            priceOverride: true,
            createdAt: true,
            inventory: { select: { physicalQuantity: true, reservedQuantity: true } },
          },
        },
        images: { select: { id: true, url: true, color: true, sortOrder: true } },
      },
    });
  }
}

/**
 * data-model.md `products.status` and `product_variants.status`: the shared
 * `isForSale` rule (both `Published`), as a query. The store's own id is
 * named as well as enforced by RLS.
 */
function forSaleWhere(storeId: string): Prisma.ProductWhereInput {
  return { storeId, status: 'Published', variants: { some: { status: 'Published' } } };
}
