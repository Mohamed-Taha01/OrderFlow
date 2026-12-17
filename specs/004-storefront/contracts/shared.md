# Shared Contract: `@orderflow/shared`

New file `packages/shared/src/storefront.ts`, exported from `index.ts`. The week-3 `Page<T>` and
`isForSale` are reused, not redeclared.

## Query

```ts
export const STOREFRONT_PAGE_SIZE = 24;
export const STOREFRONT_SEARCH_MAX = 100;

/** The grid's address and the API's query: invalid values are dropped, never rejected (contracts/http-api.md). */
export const storefrontQuerySchema: z.ZodType<StorefrontQuery>;

export interface StorefrontQuery {
  page: number;              // ≥ 1, default 1
  category?: string;         // uuid
  q?: string;                // trimmed, ≤ 100 characters, absent when empty
}
```

The schema is lenient on purpose. A malformed field falls back to its default through `.catch`,
so a link someone edited by hand still opens a page.

## Response types

```ts
export interface StorefrontCategory {
  id: string;
  name: string;
}

export type StorefrontStock =
  | { state: 'in_stock' }
  | { state: 'low'; left: number }   // 1 ≤ left ≤ the store's low-stock threshold
  | { state: 'sold_out' };

export interface StorefrontProductCard {
  id: string;
  name: string;
  imageUrl: string | null;
  price: string;                     // lowest for-sale variant price, 2 decimals
  priceFrom: boolean;                // for-sale variants have more than one price
  soldOut: boolean;
}

export interface StorefrontVariant {
  id: string;
  size: string | null;
  color: string | null;
  price: string;
  stock: StorefrontStock;
}

export interface StorefrontProduct {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  sizes: string[];
  colors: string[];
  variants: StorefrontVariant[];
  images: { id: string; url: string; color: string | null }[];
  soldOut: boolean;
}
```

`PublicStore` in `store.ts` is unchanged.

## What stays out of `shared`

The following live in `apps/backend/src/modules/catalog/storefront-rules.ts`:

- `normalizeForSearch`
- the stock-label rule
- the sort order
- the page cut

Only the API uses them. The browser shows what the API decided and never recomputes it
(constitution I).
