import {
  isForSale,
  type ProductDetail,
  type ProductImageSummary,
  type ProductRow,
  type VariantDetail,
  type VariantPick,
} from '@orderflow/shared';
import type { Prisma } from '../../generated/prisma/client';
import { hasHistory } from './variant-rules';

/**
 * Prisma rows → the response types of contracts/http-api.md. Money leaves as
 * a string with two decimals (research.md R10); available is physical minus
 * reserved, computed here and never stored.
 */

export function money(value: Prisma.Decimal): string {
  return value.toFixed(2);
}

/** What a product read selects: variants with their balance and history counts, photos in order. */
export const productDetailInclude = {
  variants: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      inventory: { select: { physicalQuantity: true, reservedQuantity: true } },
      _count: { select: { stockMovements: true, orderItems: true, reservations: true } },
    },
  },
  images: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.ProductInclude;

export type ProductWithDetail = Prisma.ProductGetPayload<{ include: typeof productDetailInclude }>;
type VariantWithDetail = ProductWithDetail['variants'][number];

function balance(variant: { inventory: { physicalQuantity: number; reservedQuantity: number }[] }) {
  const physical = variant.inventory.reduce((sum, row) => sum + row.physicalQuantity, 0);
  const reserved = variant.inventory.reduce((sum, row) => sum + row.reservedQuantity, 0);
  return { physical, reserved, available: physical - reserved };
}

export function imageSummary(image: {
  id: string;
  url: string;
  color: string | null;
  sortOrder: number;
}): ProductImageSummary {
  return { id: image.id, url: image.url, color: image.color, sortOrder: image.sortOrder };
}

export function variantDetail(
  product: { basePrice: Prisma.Decimal; status: string },
  variant: VariantWithDetail,
  openings: ReadonlySet<string>,
): VariantDetail {
  const counts = variant._count;
  return {
    id: variant.id,
    sku: variant.sku,
    size: variant.size,
    color: variant.color,
    priceOverride: variant.priceOverride ? money(variant.priceOverride) : null,
    price: money(variant.priceOverride ?? product.basePrice),
    status: variant.status,
    forSale: isForSale(product, variant),
    ...balance(variant),
    hasHistory: hasHistory(counts),
    hasOpening: openings.has(variant.id),
  };
}

/** The product's colors in the order their variants were added, each flagged without a photo (FR-017). */
export function productColors(
  variants: readonly { color: string | null }[],
  images: readonly { color: string | null }[],
): { color: string; hasImage: boolean }[] {
  const pictured = new Set(images.flatMap((image) => (image.color ? [image.color.toLowerCase()] : [])));
  const seen = new Set<string>();
  const colors: { color: string; hasImage: boolean }[] = [];
  for (const { color } of variants) {
    if (!color || seen.has(color.toLowerCase())) continue;
    seen.add(color.toLowerCase());
    colors.push({ color, hasImage: pictured.has(color.toLowerCase()) });
  }
  return colors;
}

export function productDetail(product: ProductWithDetail, openings: ReadonlySet<string>): ProductDetail {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    categoryId: product.categoryId,
    basePrice: money(product.basePrice),
    status: product.status,
    colors: productColors(product.variants, product.images),
    variants: product.variants.map((variant) => variantDetail(product, variant, openings)),
    images: product.images.map(imageSummary),
  };
}

/** What a list row selects. */
export const productRowInclude = {
  category: { select: { name: true } },
  variants: {
    select: {
      priceOverride: true,
      inventory: { select: { physicalQuantity: true, reservedQuantity: true } },
    },
  },
  images: {
    select: { url: true, color: true },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  },
} as const satisfies Prisma.ProductInclude;

type ProductWithRow = Prisma.ProductGetPayload<{ include: typeof productRowInclude }>;

export function productRow(product: ProductWithRow): ProductRow {
  const prices = product.variants.map((v) => v.priceOverride ?? product.basePrice);
  const sorted = [...prices].sort((a, b) => a.comparedTo(b));
  const general = product.images.find((image) => image.color === null) ?? product.images[0];
  return {
    id: product.id,
    name: product.name,
    status: product.status,
    categoryName: product.category?.name ?? null,
    imageUrl: general?.url ?? null,
    minPrice: money(sorted[0] ?? product.basePrice),
    maxPrice: money(sorted[sorted.length - 1] ?? product.basePrice),
    variantCount: product.variants.length,
    available: product.variants.reduce((sum, v) => sum + balance(v).available, 0),
  };
}

export const variantPickInclude = {
  product: { select: { name: true, basePrice: true } },
  inventory: { select: { physicalQuantity: true, reservedQuantity: true } },
} as const satisfies Prisma.ProductVariantInclude;

type VariantWithPick = Prisma.ProductVariantGetPayload<{ include: typeof variantPickInclude }>;

export function variantPick(variant: VariantWithPick): VariantPick {
  return {
    id: variant.id,
    sku: variant.sku,
    productName: variant.product.name,
    size: variant.size,
    color: variant.color,
    physical: balance(variant).physical,
    status: variant.status,
    unitPrice: (variant.priceOverride ?? variant.product.basePrice).toFixed(2),
    available: balance(variant).available,
  };
}
