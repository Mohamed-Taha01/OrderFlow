import {
  STOREFRONT_PAGE_SIZE,
  type Page,
  type StorefrontCategory,
  type StorefrontImage,
  type StorefrontProduct,
  type StorefrontProductCard,
  type StorefrontStock,
} from '@orderflow/shared';

/**
 * What the storefront shows, as pure functions over one store's for-sale
 * catalog (specs/004-storefront research.md R3–R8). The service loads the
 * rows; everything decided about them is here, with fast unit tests.
 */

/** A money value as Prisma's Decimal gives it; only `toFixed` is used. */
export interface Money {
  toFixed(decimalPlaces: number): string;
}

/** One for-sale variant, with its stock rows (data-model.md `inventory`). */
export interface StorefrontVariantRow {
  id: string;
  /** Selected only for the cart (specs/005-storefront-checkout): the order line's snapshot. */
  sku?: string;
  size: string | null;
  color: string | null;
  priceOverride: Money | null;
  createdAt: Date;
  inventory: readonly { physicalQuantity: number; reservedQuantity: number }[];
}

/**
 * One published product with only its for-sale variants, as
 * `StorefrontService` loads it (research.md R4). A row with no variant is
 * never shown.
 */
export interface StorefrontRow {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  basePrice: Money;
  createdAt: Date;
  variants: readonly StorefrontVariantRow[];
  images: readonly { id: string; url: string; color: string | null; sortOrder: number }[];
}

export interface CategoryRow {
  id: string;
  name: string;
  status: string;
  sortOrder: number;
}

/** A card with what the grid filters and sorts on, which never leaves the API. */
export interface CardEntry {
  card: StorefrontProductCard;
  categoryId: string | null;
  createdAt: Date;
  searchName: string;
}

// ---------------------------------------------------------------------------
// Price and stock (R5, R6)
// ---------------------------------------------------------------------------

/** `priceOverride ?? basePrice`, two decimals (FR-008). */
export function variantPrice(product: { basePrice: Money }, variant: { priceOverride: Money | null }): string {
  return (variant.priceOverride ?? product.basePrice).toFixed(2);
}

/** `"350.00"` → 35000n: prices compare as whole piastres, never as floats. */
function piastres(price: string): bigint {
  return BigInt(price.replace('.', ''));
}

/** Physical minus reserved over the variant's stock rows, never below zero; no row is zero (FR-010). */
export function available(variant: Pick<StorefrontVariantRow, 'inventory'>): number {
  const physical = variant.inventory.reduce((sum, row) => sum + row.physicalQuantity, 0);
  const reserved = variant.inventory.reduce((sum, row) => sum + row.reservedQuantity, 0);
  return Math.max(0, physical - reserved);
}

/**
 * The label a customer sees (clarification, FR-012): the exact number only at
 * or below the store's low-stock threshold.
 */
export function stockLabel(quantity: number, threshold: number): StorefrontStock {
  if (quantity <= 0) return { state: 'sold_out' };
  if (quantity <= threshold) return { state: 'low', left: quantity };
  return { state: 'in_stock' };
}

// ---------------------------------------------------------------------------
// Photos (R8)
// ---------------------------------------------------------------------------

const optionKey = (value: string) => value.toLowerCase();

/** Distinct values in variant creation order, as the variant spells them. */
function distinct(values: readonly (string | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value || seen.has(optionKey(value))) continue;
    seen.add(optionKey(value));
    out.push(value);
  }
  return out;
}

function byCreation<T extends { createdAt: Date; id: string }>(a: T, b: T): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
}

function orderedVariants(row: StorefrontRow): StorefrontVariantRow[] {
  return [...row.variants].sort(byCreation);
}

/**
 * General photos first, then each for-sale color's photos in the colors'
 * order, each group by sort order. A photo's color is re-spelled like the
 * variants'; a photo of a color no for-sale variant has is left out.
 */
export function orderedImages(row: StorefrontRow): StorefrontImage[] {
  const colors = distinct(orderedVariants(row).map((variant) => variant.color));
  const sorted = [...row.images].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const general = sorted
    .filter((image) => !image.color)
    .map((image) => ({ id: image.id, url: image.url, color: null }));
  const colored = colors.flatMap((color) =>
    sorted
      .filter((image) => image.color && optionKey(image.color) === optionKey(color))
      .map((image) => ({ id: image.id, url: image.url, color })),
  );
  return [...general, ...colored];
}

// ---------------------------------------------------------------------------
// The grid (R3, R7)
// ---------------------------------------------------------------------------

/** One product's card (FR-009, FR-011, FR-013). */
export function toCard(row: StorefrontRow): CardEntry {
  const prices = row.variants.map((variant) => variantPrice(row, variant));
  const lowest = prices.reduce((min, price) => (piastres(price) < piastres(min) ? price : min));
  return {
    card: {
      id: row.id,
      name: row.name,
      imageUrl: orderedImages(row)[0]?.url ?? null,
      price: lowest,
      priceFrom: new Set(prices.map(piastres)).size > 1,
      soldOut: row.variants.every((variant) => available(variant) === 0),
    },
    categoryId: row.categoryId,
    createdAt: row.createdAt,
    searchName: normalizeForSearch(row.name),
  };
}

/** Products with stock first, newest first; then sold out, newest first (FR-014). */
export function sortCards(entries: readonly CardEntry[]): CardEntry[] {
  return [...entries].sort(
    (a, b) =>
      Number(a.card.soldOut) - Number(b.card.soldOut) ||
      b.createdAt.getTime() - a.createdAt.getTime() ||
      b.card.id.localeCompare(a.card.id),
  );
}

const ALEF_FORMS = /[أإآٱ]/g;
const DIACRITICS_AND_TATWEEL = /[ً-ْـ]/g;

/**
 * Folds what Egyptian customers type inconsistently (FR-015): case, hamza on
 * alef, taa marbuta, alef maqsura, diacritics, tatweel, and repeated spaces.
 */
export function normalizeForSearch(text: string): string {
  return text
    .toLocaleLowerCase('en')
    .replace(DIACRITICS_AND_TATWEEL, '')
    .replace(ALEF_FORMS, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/** One category and a search on the name; either may be absent. */
export function filterCards(
  entries: readonly CardEntry[],
  { category, q }: { category?: string; q?: string },
): CardEntry[] {
  const needle = q ? normalizeForSearch(q) : '';
  return entries.filter(
    (entry) =>
      (!category || entry.categoryId === category) && (!needle || entry.searchName.includes(needle)),
  );
}

/** A page of 24. A page past the end is empty, with the real total. */
export function pageOf<T>(items: readonly T[], page: number): Page<T> {
  const start = (page - 1) * STOREFRONT_PAGE_SIZE;
  return {
    items: items.slice(start, start + STOREFRONT_PAGE_SIZE),
    page,
    pageSize: STOREFRONT_PAGE_SIZE,
    total: items.length,
  };
}

/** `Active` categories that hold a shown product, by display order then name (FR-007). */
export function listedCategories(
  categories: readonly CategoryRow[],
  rows: readonly Pick<StorefrontRow, 'categoryId'>[],
): StorefrontCategory[] {
  const used = new Set(rows.map((row) => row.categoryId));
  return categories
    .filter((category) => category.status === 'Active' && used.has(category.id))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((category) => ({ id: category.id, name: category.name }));
}

// ---------------------------------------------------------------------------
// The product page (R5, R8)
// ---------------------------------------------------------------------------

export function toProduct(row: StorefrontRow, threshold: number): StorefrontProduct {
  const variants = orderedVariants(row);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    categoryId: row.categoryId,
    sizes: distinct(variants.map((variant) => variant.size)),
    colors: distinct(variants.map((variant) => variant.color)),
    variants: variants.map((variant) => ({
      id: variant.id,
      size: variant.size,
      color: variant.color,
      price: variantPrice(row, variant),
      stock: stockLabel(available(variant), threshold),
    })),
    images: orderedImages(row),
    soldOut: variants.every((variant) => available(variant) === 0),
  };
}

// ---------------------------------------------------------------------------
// Cart lines (specs/005-storefront-checkout research.md R1)
// ---------------------------------------------------------------------------

/**
 * What a cart line and an order line need of one for-sale variant: the
 * price and availability by the same rules as the product page, and the
 * snapshot fields. Never sent to the browser as is: `available` stays in the
 * API (research.md R4).
 */
export interface CartVariant {
  variantId: string;
  productId: string;
  name: string;
  sku: string;
  size: string | null;
  color: string | null;
  imageUrl: string | null;
  unitPrice: string;
  available: number;
  /** What the customer may see of `available` (specs/004-storefront FR-012). */
  stock: StorefrontStock;
}

/** The variant's photo: its color's first, else the first general photo, else the product's first. */
function variantPhoto(row: StorefrontRow, color: string | null): string | null {
  const images = orderedImages(row);
  const own = color ? images.find((image) => image.color && optionKey(image.color) === optionKey(color)) : undefined;
  return (own ?? images.find((image) => !image.color) ?? images[0])?.url ?? null;
}

/** Each for-sale variant of the rows as a cart variant. */
export function toCartVariants(rows: readonly StorefrontRow[], threshold: number): CartVariant[] {
  return rows.flatMap((row) =>
    row.variants.map((variant) => ({
      variantId: variant.id,
      productId: row.id,
      name: row.name,
      sku: variant.sku ?? '',
      size: variant.size,
      color: variant.color,
      imageUrl: variantPhoto(row, variant.color),
      unitPrice: variantPrice(row, variant),
      available: available(variant),
      stock: stockLabel(available(variant), threshold),
    })),
  );
}
