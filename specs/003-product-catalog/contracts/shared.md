# Contract: `@orderflow/shared` Additions (week 3)

These are new public exports in `packages/shared/src/index.ts`, from two new files: `catalog.ts`
and `inventory.ts`. The API validates bodies with these schemas through
`StandardSchemaValidationPipe`, and the forms use the same schemas with React Hook Form. Error
messages are codes, as in week 2, so that the screens can translate them.

## Money: `catalog.ts`

```ts
/** "120", "120.5", "120.50" → "120.50". ≥ 0, ≤ 2 decimals, ≤ 10 integer digits (research.md R10). */
export const moneySchema: z.ZodType<string>;
```

Message codes: `money_invalid`, `money_negative`, `money_too_many_decimals`.

## Catalog: `catalog.ts`

```ts
export const PRODUCT_STATUSES = ['Published', 'Archived'] as const;
export const CATEGORY_STATUSES = ['Active', 'Hidden'] as const;

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(500).nullish(),
  status: z.enum(CATEGORY_STATUSES).optional(),
});

/** Trimmed, uppercased, 1–40 of A–Z 0–9 - _ . (research.md R8). */
export const skuSchema: z.ZodType<string>;

/** Trimmed, 1–40 chars; "" → null. */
export const variantOptionSchema: z.ZodType<string | null>;

export const newVariantSchema = z.object({
  sku: skuSchema,
  size: variantOptionSchema,
  color: variantOptionSchema,
  priceOverride: moneySchema.nullish(),
  openingQuantity: z.number().int().min(0).max(100_000).optional(),  // needs inventory.receive when > 0
});

export const createProductSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(4000).nullish(),
  categoryId: z.uuid().nullish(),
  basePrice: moneySchema,
  variants: z.array(newVariantSchema).min(1).max(100),
}); // refined: SKUs unique in the list → `sku_duplicate`; size+color pairs unique ignoring case → `pair_duplicate`

export const updateProductSchema: z.ZodType<{
  name?: string; description?: string | null; categoryId?: string | null;
  basePrice?: string; status?: 'Published' | 'Archived';
}>;

export const updateVariantSchema: z.ZodType<{
  sku?: string; size?: string | null; color?: string | null;
  priceOverride?: string | null; status?: 'Published' | 'Archived';
}>;

export const orderedIdsSchema = z.object({ ids: z.array(z.uuid()).min(1).max(500) });
// refined: no repeats

/** Every size × color pair; an empty list on either side means "none" (US1). */
export function variantPairs(sizes: string[], colors: string[]):
  { size: string | null; color: string | null }[];

/** Suggested SKUs for the pairs, unique among themselves (research.md R8). */
export function suggestSkus(productName: string,
  pairs: { size: string | null; color: string | null }[]): string[];

/** research.md R14. Used by the admin now, and by the storefront and checkout later. */
export function isForSale(product: { status: string }, variant: { status: string }): boolean;

export const IMAGE_RULES = {
  maxBytes: 5 * 1024 * 1024,
  maxPerProduct: 20,
  contentTypes: ['image/jpeg', 'image/png', 'image/webp'],
} as const;
```

Response types from [http-api.md](./http-api.md) are exported as TypeScript types:
`CategorySummary`, `ProductRow`, `ProductDetail`, `VariantDetail`, `VariantPick`,
`ProductImageSummary`, and `Page<T>`.

## Inventory: `inventory.ts`

```ts
export const STOCK_QUANTITY_MAX = 100_000;

export const openingBalanceSchema = z.object({
  quantity: z.number().int().min(0).max(STOCK_QUANTITY_MAX),
});

export const goodsReceiptSchema = z.object({
  note: z.string().trim().max(200).nullish(),
  lines: z.array(z.object({
    variantId: z.uuid(),
    quantity: z.number().int().min(1).max(STOCK_QUANTITY_MAX),
  })).min(1).max(50),
}); // refined: a variantId at most once → `duplicate_variant`

export const adjustmentSchema = z.object({
  quantity: z.number().int().min(-STOCK_QUANTITY_MAX).max(STOCK_QUANTITY_MAX)
    .refine((n) => n !== 0, 'quantity_zero'),
  reason: z.string().trim().min(3).max(200),
});
```

Types: `VariantStock` and `StockMovementRow`. `StockMovementType` already comes from the week-1
status values. A backend test keeps it equal to the Prisma enum (E-09).

## Tests

`catalog.test.ts` and `inventory.test.ts` cover:

- Money normalization and refusals.
- SKU normalization (` ts-blk-m` → `TS-BLK-M`).
- `variantPairs` with empty sides.
- `suggestSkus` with Arabic parts and repeats.
- The duplicate refinements.
- `isForSale`.
