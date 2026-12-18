import { z } from 'zod';
import { stockQuantitySchema } from './inventory';

/**
 * Catalog rules shared by the API and the admin forms
 * (specs/003-product-catalog/contracts/shared.md). Messages are codes the
 * screens translate. The database keeps the same rules as constraints
 * (data-model.md § Changes).
 */

// ---------------------------------------------------------------------------
// Value sets. Each equals the Prisma enum of the same name (enum-parity.spec.ts).
// ---------------------------------------------------------------------------

export const PRODUCT_STATUSES = ['Published', 'Archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export const productStatusSchema = z.enum(PRODUCT_STATUSES);

/** Variants use the same two values as products. */
export const VARIANT_STATUSES = PRODUCT_STATUSES;
export type VariantStatus = ProductStatus;
export const variantStatusSchema = productStatusSchema;

export const CATEGORY_STATUSES = ['Active', 'Hidden'] as const;
export type CategoryStatus = (typeof CATEGORY_STATUSES)[number];
export const categoryStatusSchema = z.enum(CATEGORY_STATUSES);

// ---------------------------------------------------------------------------
// Money (research.md R10)
// ---------------------------------------------------------------------------

const MONEY_PATTERN = /^(\d+)(?:\.(\d+))?$/;
const MONEY_MAX_INTEGER_DIGITS = 10; // numeric(12,2)

/**
 * A price as a string with two decimals: `"120"`, `"120.5"` and `120.5` all
 * become `"120.50"`. Zero or more, at most two decimals, at most 10 integer
 * digits. Money never travels as a JSON number from the API.
 */
export const moneySchema = z
  .union([z.string(), z.number()])
  .transform((raw, ctx) => {
    const text = typeof raw === 'number' ? String(raw) : raw.trim();
    if (text.startsWith('-')) {
      ctx.addIssue({ code: 'custom', message: 'money_negative' });
      return z.NEVER;
    }
    const match = MONEY_PATTERN.exec(text);
    if (!match || match[1].length > MONEY_MAX_INTEGER_DIGITS + 2) {
      ctx.addIssue({ code: 'custom', message: 'money_invalid' });
      return z.NEVER;
    }
    const [, integer, fraction = ''] = match;
    const whole = String(Number(integer));
    if (whole.length > MONEY_MAX_INTEGER_DIGITS) {
      ctx.addIssue({ code: 'custom', message: 'money_invalid' });
      return z.NEVER;
    }
    if (fraction.length > 2) {
      ctx.addIssue({ code: 'custom', message: 'money_too_many_decimals' });
      return z.NEVER;
    }
    return `${whole}.${fraction.padEnd(2, '0')}`;
  });

// ---------------------------------------------------------------------------
// Variants (research.md R8, R9)
// ---------------------------------------------------------------------------

/** Trimmed and uppercased; 1–40 of A–Z, 0–9, `-`, `_`, `.`. */
export const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, { message: 'required' })
  .max(40, { message: 'sku_too_long' })
  .regex(/^[A-Z0-9._-]+$/, { message: 'sku_invalid' });

/** A size or a color: trimmed, up to 40 characters. Empty means none (`null`). */
export const variantOptionSchema = z
  .string()
  .trim()
  .max(40, { message: 'option_too_long' })
  .nullish()
  .transform((value) => (value ? value : null));

type Pair = { size: string | null; color: string | null };

/** Size and color compared as the database compares them: case-insensitive. */
export function pairKey(pair: Pair): string {
  return `${(pair.size ?? '').toLowerCase()}\u0000${(pair.color ?? '').toLowerCase()}`;
}

function distinctOptions(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of values) {
    const value = raw.trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    kept.push(value);
  }
  return kept;
}

/**
 * Every size × color pair, sizes first. An empty side means the product has
 * none of it; both empty gives the one variant of a plain product (US1).
 */
export function variantPairs(
  sizes: readonly string[],
  colors: readonly string[],
): Pair[] {
  const sizeList: (string | null)[] = distinctOptions(sizes);
  const colorList: (string | null)[] = distinctOptions(colors);
  if (sizeList.length === 0) sizeList.push(null);
  if (colorList.length === 0) colorList.push(null);
  return sizeList.flatMap((size) =>
    colorList.map((color) => ({ size, color })),
  );
}

/** Arabic letters and digits in Latin, so an Arabic name or color still gives a readable SKU part. */
const ARABIC_TO_LATIN: Record<string, string> = {
  ا: 'A',
  أ: 'A',
  إ: 'I',
  آ: 'A',
  ء: '',
  ئ: 'Y',
  ؤ: 'W',
  ب: 'B',
  ت: 'T',
  ث: 'TH',
  ج: 'G',
  ح: 'H',
  خ: 'KH',
  د: 'D',
  ذ: 'Z',
  ر: 'R',
  ز: 'Z',
  س: 'S',
  ش: 'SH',
  ص: 'S',
  ض: 'D',
  ط: 'T',
  ظ: 'Z',
  ع: 'A',
  غ: 'GH',
  ف: 'F',
  ق: 'Q',
  ك: 'K',
  ل: 'L',
  م: 'M',
  ن: 'N',
  ه: 'H',
  ة: 'A',
  و: 'W',
  ي: 'Y',
  ى: 'A',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

function asciiPart(text: string, max: number): string {
  return Array.from(text, (char) => ARABIC_TO_LATIN[char] ?? char)
    .join('')
    .normalize('NFKD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, max);
}

/**
 * A suggested SKU per pair: the name (8), the color (3), and the size, joined
 * by dashes, with Arabic written in Latin letters (`قميص` → `QMYS`). A part
 * with nothing left, such as an emoji, becomes its position (`C1`, `S2`). A
 * SKU repeated in `pairs` or already in `taken` gets `-2`, `-3`. The server
 * still decides uniqueness in the store.
 */
export function suggestSkus(
  productName: string,
  pairs: readonly Pair[],
  taken: Iterable<string> = [],
): string[] {
  const name = asciiPart(productName, 8) || 'ITEM';
  const position = (list: string[], value: string) => {
    const key = value.toLowerCase();
    if (!list.includes(key)) list.push(key);
    return list.indexOf(key) + 1;
  };
  const colors: string[] = [];
  const sizes: string[] = [];
  const used = new Set(Array.from(taken, (sku) => sku.trim().toUpperCase()));

  return pairs.map(({ size, color }) => {
    const parts = [name];
    if (color) parts.push(asciiPart(color, 3) || `C${position(colors, color)}`);
    if (size) parts.push(asciiPart(size, 6) || `S${position(sizes, size)}`);
    const base = parts.join('-').slice(0, 36);
    let sku = base;
    for (let count = 2; used.has(sku); count += 1) sku = `${base}-${count}`;
    used.add(sku);
    return sku;
  });
}

export const newVariantSchema = z.object({
  sku: skuSchema,
  size: variantOptionSchema,
  color: variantOptionSchema,
  priceOverride: moneySchema.nullish().transform((value) => value ?? null),
  /** US2: the variant's opening balance; above 0 it needs `inventory.receive` (FR-021). */
  openingQuantity: stockQuantitySchema(0).optional(),
});
export type NewVariantInput = z.input<typeof newVariantSchema>;

/** Adds `sku_duplicate` and `pair_duplicate` at the row that repeats an earlier one. */
function refineVariantList(
  variants: readonly {
    sku: string;
    size: string | null;
    color: string | null;
  }[],
  ctx: z.RefinementCtx,
  path: (string | number)[],
): void {
  const skus = new Set<string>();
  const pairs = new Set<string>();
  variants.forEach((variant, index) => {
    if (skus.has(variant.sku)) {
      ctx.addIssue({
        code: 'custom',
        message: 'sku_duplicate',
        path: [...path, index, 'sku'],
      });
    }
    skus.add(variant.sku);
    const key = pairKey(variant);
    if (pairs.has(key)) {
      ctx.addIssue({
        code: 'custom',
        message: 'pair_duplicate',
        path: [...path, index, 'size'],
      });
    }
    pairs.add(key);
  });
}

const productNameSchema = z
  .string()
  .trim()
  .min(1, { message: 'required' })
  .max(120, { message: 'name_too_long' });

const productDescriptionSchema = z
  .string()
  .trim()
  .max(4000, { message: 'description_too_long' })
  .nullish()
  .transform((value) => (value ? value : null));

export const createProductSchema = z
  .object({
    name: productNameSchema,
    description: productDescriptionSchema,
    categoryId: z
      .uuid()
      .nullish()
      .transform((value) => value ?? null),
    basePrice: moneySchema,
    variants: z
      .array(newVariantSchema)
      .min(1, { message: 'variants_required' })
      .max(100, { message: 'too_many_variants' }),
  })
  .superRefine((product, ctx) =>
    refineVariantList(product.variants, ctx, ['variants']),
  );
export type CreateProductInput = z.input<typeof createProductSchema>;
export type CreateProduct = z.output<typeof createProductSchema>;

export const addVariantsSchema = z
  .object({
    variants: z
      .array(newVariantSchema)
      .min(1, { message: 'variants_required' })
      .max(100, { message: 'too_many_variants' }),
  })
  .superRefine((body, ctx) =>
    refineVariantList(body.variants, ctx, ['variants']),
  );
export type AddVariantsInput = z.input<typeof addVariantsSchema>;
export type AddVariants = z.output<typeof addVariantsSchema>;

// ---------------------------------------------------------------------------
// Editing (US6). A field left out is left as it is; `null` clears it.
// ---------------------------------------------------------------------------

export const updateProductSchema = z.object({
  name: productNameSchema.optional(),
  description: productDescriptionSchema.optional(),
  categoryId: z.uuid().nullable().optional(),
  basePrice: moneySchema.optional(),
  status: productStatusSchema.optional(),
});
export type UpdateProductInput = z.input<typeof updateProductSchema>;
export type UpdateProduct = z.output<typeof updateProductSchema>;

export const updateVariantSchema = z.object({
  sku: skuSchema.optional(),
  size: variantOptionSchema.optional(),
  color: variantOptionSchema.optional(),
  priceOverride: moneySchema.nullable().optional(),
  status: variantStatusSchema.optional(),
});
export type UpdateVariantInput = z.input<typeof updateVariantSchema>;
export type UpdateVariant = z.output<typeof updateVariantSchema>;

// ---------------------------------------------------------------------------
// Categories (US5)
// ---------------------------------------------------------------------------

const categoryNameSchema = z
  .string({ message: 'required' })
  .trim()
  .min(1, { message: 'required' })
  .max(60, { message: 'name_too_long' });

const categoryDescriptionSchema = z
  .string()
  .trim()
  .max(500, { message: 'description_too_long' })
  .nullish()
  .transform((value) => (value ? value : null));

export const categoryInputSchema = z.object({
  name: categoryNameSchema,
  description: categoryDescriptionSchema,
  status: categoryStatusSchema.optional(),
});
export type CategoryInput = z.input<typeof categoryInputSchema>;
export type CategoryCreate = z.output<typeof categoryInputSchema>;

export const categoryUpdateSchema = z.object({
  name: categoryNameSchema.optional(),
  description: categoryDescriptionSchema.optional(),
  status: categoryStatusSchema.optional(),
});
export type CategoryUpdateInput = z.input<typeof categoryUpdateSchema>;
export type CategoryUpdate = z.output<typeof categoryUpdateSchema>;

/** A new display order: ids, each once. Whether they are exactly the right set is the API's check. */
export const orderedIdsSchema = z
  .object({ ids: z.array(z.uuid()).min(1).max(500) })
  .superRefine((body, ctx) => {
    if (new Set(body.ids).size !== body.ids.length) {
      ctx.addIssue({ code: 'custom', message: 'ids_repeated', path: ['ids'] });
    }
  });
export type OrderedIds = z.output<typeof orderedIdsSchema>;

/** research.md R14: the storefront, checkout, and the admin all use this one rule. */
export function isForSale(
  product: { status: string },
  variant: { status: string },
): boolean {
  return product.status === 'Published' && variant.status === 'Published';
}

// ---------------------------------------------------------------------------
// Photos (research.md R2)
// ---------------------------------------------------------------------------

export const IMAGE_RULES = {
  maxBytes: 5 * 1024 * 1024,
  maxPerProduct: 20,
  contentTypes: ['image/jpeg', 'image/png', 'image/webp'],
} as const;

// ---------------------------------------------------------------------------
// Response types (contracts/http-api.md)
// ---------------------------------------------------------------------------

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CategorySummary {
  id: string;
  name: string;
  description: string | null;
  status: CategoryStatus;
  sortOrder: number;
  productCount: number;
}

export interface ProductRow {
  id: string;
  name: string;
  status: ProductStatus;
  categoryName: string | null;
  imageUrl: string | null;
  minPrice: string;
  maxPrice: string;
  variantCount: number;
  available: number;
}

export interface ProductImageSummary {
  id: string;
  url: string;
  color: string | null;
  sortOrder: number;
}

export interface VariantDetail {
  id: string;
  sku: string;
  size: string | null;
  color: string | null;
  priceOverride: string | null;
  /** `priceOverride ?? basePrice`. */
  price: string;
  status: VariantStatus;
  forSale: boolean;
  physical: number;
  reserved: number;
  available: number;
  /** Stock movements, reservations, or order lines: blocks delete and size/color edits. */
  hasHistory: boolean;
  hasOpening: boolean;
}

export interface ProductDetail {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  basePrice: string;
  status: ProductStatus;
  /** Each color of the product, and whether a photo has it (FR-017). */
  colors: { color: string; hasImage: boolean }[];
  variants: VariantDetail[];
  images: ProductImageSummary[];
}

export interface VariantPick {
  id: string;
  sku: string;
  productName: string;
  size: string | null;
  color: string | null;
  physical: number;
  status: VariantStatus;
  /** The catalog price: the variant's own, else the product's base price. */
  unitPrice: string;
  /** Physical minus reserved: staff see the exact number (specs/006-admin-orders R7). */
  available: number;
}
