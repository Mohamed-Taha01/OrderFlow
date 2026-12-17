# HTTP API: Storefront

Everything is under `/api/public/stores/:slug`. There is no session and no CSRF, and a session
cookie, if one is sent, changes nothing (FR-003). Errors use the week-2 shape
`{ code, message }` (week 2 research.md R11).

These rules hold on every route:

- `:slug` is lowercased and checked with the shared `slugSchema`. If it is malformed, unknown,
  or names a `Disabled` store, the answer is **404 `store_not_found`**, the same in all three
  cases (FR-002).
- Reads run in `withTenant(store.id)` (research.md R1).
- The response header is `Cache-Control: no-cache` (R11).
- The `public` throttler allows 300 requests per minute per IP. Past that, the answer is
  **429 `too_many_requests`** (R12).
- No body carries `physical`, `reserved`, `sku`, `status`, a store id, or any member, customer,
  or order data (FR-024).

## `GET /api/public/stores/:slug` (exists since week 2)

200 `PublicStore`, unchanged: `{ name, slug, logoUrl, primaryColor, defaultLanguage }`.

## `GET /api/public/stores/:slug/categories`

200 `StorefrontCategory[]`. Only `Active` categories with at least one shown product, by
`sort_order`, then by name (R4).

```json
[{ "id": "…uuid", "name": "قمصان" }, { "id": "…uuid", "name": "بناطيل" }]
```

## `GET /api/public/stores/:slug/products?page=&category=&q=`

The query is parsed with `storefrontQuerySchema` (contracts/shared.md):

| Param | Rule |
|---|---|
| `page` | integer ≥ 1, default 1. Past the last page answers `items: []` with the real `total` |
| `category` | uuid. Unknown, foreign, hidden, or empty answers `items: []`, never 404 (FR-023) |
| `q` | trimmed, cut to 100 characters, empty = no search. Matched with Arabic-aware normalization (R7) |

200 `Page<StorefrontProductCard>`, with `pageSize: 24`. Products with stock come first, newest
first, followed by sold-out products, newest first (FR-014).

```json
{
  "items": [
    {
      "id": "…uuid",
      "name": "قميص كتان",
      "imageUrl": "https://photos…/stores/…/photos/….webp",
      "price": "350.00",
      "priceFrom": true,
      "soldOut": false
    }
  ],
  "page": 1,
  "pageSize": 24,
  "total": 37
}
```

A malformed `page` or `category` is ignored as if absent, and is not answered with a 400. A
customer who edits a link by hand still gets a page.

## `GET /api/public/stores/:slug/products/:productId`

200 `StorefrontProduct`:

```json
{
  "id": "…uuid",
  "name": "قميص كتان",
  "description": "…",
  "categoryId": "…uuid",
  "sizes": ["S", "M", "L"],
  "colors": ["أسود", "أبيض"],
  "variants": [
    { "id": "…uuid", "size": "S", "color": "أسود", "price": "350.00", "stock": { "state": "in_stock" } },
    { "id": "…uuid", "size": "M", "color": "أسود", "price": "350.00", "stock": { "state": "low", "left": 2 } },
    { "id": "…uuid", "size": "S", "color": "أبيض", "price": "380.00", "stock": { "state": "sold_out" } }
  ],
  "images": [
    { "id": "…uuid", "url": "…", "color": null },
    { "id": "…uuid", "url": "…", "color": "أسود" }
  ],
  "soldOut": false
}
```

The response follows these rules:

- `variants` holds only for-sale variants. A size and color pair that is absent is not offered
  (FR-017).
- `sizes` and `colors` list the distinct values of the for-sale variants, in the variants'
  creation order. An empty list means the product has no such option.
- `images` lists general photos first, then each color's photos, each group by sort order. A
  photo's `color` is spelled like the variants' color (R8).
- `stock` follows R5. `left` appears only in `low`.

It answers **404 `product_not_found`** when the id is not a uuid, does not exist, belongs to
another store, is `Archived`, or has no for-sale variant. All five cases look the same
(FR-023, US5).

## Error codes added this week

| Code | Status | Arabic text in `features/storefront/*/messages.ts` |
|---|---|---|
| `product_not_found` | 404 | المنتج غير موجود أو لم يعد متاحًا |
| `too_many_requests` | 429 | طلبات كثيرة، حاول بعد قليل |

`store_not_found` exists since week 2.
