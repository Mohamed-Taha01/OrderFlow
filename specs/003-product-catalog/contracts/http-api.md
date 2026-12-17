# Contract: HTTP API (week 3)

All paths are under `/api`. Errors use the week-2 shape `{ code, message, fields? }` with its
status table ([../../002-store-onboarding/contracts/http-api.md](../../002-store-onboarding/contracts/http-api.md)).
Request schemas come from `@orderflow/shared` ([shared.md](./shared.md)).

Every route below runs through the following:

- `ActiveMemberGuard`.
- `withTenant(member.storeId)`.
- The listed permission. When it is missing, the answer is 403 `permission_denied` and one denial
  row is written. Routes marked *member* need only an active membership.
- An id of another store, or an id that is not a UUID, answers 404 `not_found` (FR-028).
- Money is a string with two decimals. Quantities are integers.

New error codes, to be translated in the screens' `messages.ts`:

| Code | Status | When |
|---|---|---|
| `taken` (in `fields`) | 409 | A SKU, a size and color pair, or a category name that already exists. Example: `fields: { "variants.2.sku": "taken" }` |
| `category_in_use` | 409 | Deleting a category that has products |
| `variant_has_history` | 409 | Deleting a variant, or a product, with movements, reservations, or order lines |
| `variant_frozen` | 409 | Changing the size or color of a variant with history |
| `color_unknown` | 400 | A photo's color that is not one of the product's colors |
| `too_many_images` | 409 | A 21st photo |
| `image_type_invalid` | 415 | A file that is not JPEG, PNG, or WebP by its bytes |
| `image_too_large` | 413 | A file over 5 MB |
| `opening_exists` | 409 | An opening balance on a variant that already has one, or any movement |
| `below_reserved` | 409 | An adjustment that would leave physical below reserved |
| `duplicate_variant` | 400 | The same variant twice in one receipt |

## Categories: `/api/admin/categories`

| Method and path | Access | Body | Success |
|---|---|---|---|
| `GET /admin/categories` | member | — | 200 `CategorySummary[]` in display order |
| `POST /admin/categories` | `catalog.manage` | `CategoryInput` | 201 `CategorySummary`, placed last |
| `PATCH /admin/categories/:id` | `catalog.manage` | `Partial<CategoryInput>` | 200 `CategorySummary` |
| `PUT /admin/categories/order` | `catalog.manage` | `{ ids: string[] }`, every category of the store once | 204 |
| `DELETE /admin/categories/:id` | `catalog.manage` | — | 204, or 409 `category_in_use` |

```ts
type CategorySummary = {
  id: string; name: string; description: string | null;
  status: 'Active' | 'Hidden'; sortOrder: number; productCount: number;
};
```

## Products: `/api/admin/products`

| Method and path | Access | Body | Success |
|---|---|---|---|
| `GET /admin/products?q&categoryId&status&page` | member | — | 200 `Page<ProductRow>`, 20 per page |
| `POST /admin/products` | `catalog.manage`, plus `inventory.receive` when any `openingQuantity` > 0 (R11) | `CreateProductInput` | 201 `ProductDetail` |
| `GET /admin/products/:id` | member | — | 200 `ProductDetail` |
| `PATCH /admin/products/:id` | `catalog.manage` | `UpdateProductInput` (name, description, categoryId, basePrice, status) | 200 `ProductDetail` |
| `DELETE /admin/products/:id` | `catalog.manage` | — | 204, or 409 `variant_has_history` |
| `POST /admin/products/:id/variants` | `catalog.manage` | `{ variants: NewVariantInput[] }` | 201 `ProductDetail` |

```ts
type Page<T> = { items: T[]; page: number; pageSize: number; total: number };

type ProductRow = {
  id: string; name: string; status: 'Published' | 'Archived';
  categoryName: string | null; imageUrl: string | null;
  minPrice: string; maxPrice: string; variantCount: number; available: number;
};

type ProductDetail = {
  id: string; name: string; description: string | null; categoryId: string | null;
  basePrice: string; status: 'Published' | 'Archived';
  colors: { color: string; hasImage: boolean }[];   // FR-017
  variants: VariantDetail[];
  images: ProductImageSummary[];                    // in display order
};

type VariantDetail = {
  id: string; sku: string; size: string | null; color: string | null;
  priceOverride: string | null; price: string;       // price = override ?? base
  status: 'Published' | 'Archived'; forSale: boolean;
  physical: number; reserved: number; available: number;
  hasHistory: boolean;  // movements, reservations, or order lines: blocks delete and size/color edits
  hasOpening: boolean;
};
```

`POST /admin/products` creates the product, its variants, their stock rows, and any opening
movements in one transaction (FR-004, FR-021). A refused opening quantity creates nothing.

## Variants: `/api/admin/variants`

| Method and path | Access | Body | Success |
|---|---|---|---|
| `GET /admin/variants?q` | member | — | 200 `VariantPick[]`, up to 20, for the receipt form |
| `PATCH /admin/variants/:id` | `catalog.manage` | `{ sku?, size?, color?, priceOverride?, status? }` | 200 `VariantDetail`. 409 `variant_frozen` for size or color with history |
| `DELETE /admin/variants/:id` | `catalog.manage` | — | 204, or 409 `variant_has_history` |

```ts
type VariantPick = {
  id: string; sku: string; productName: string;
  size: string | null; color: string | null; physical: number; status: 'Published' | 'Archived';
};
```

## Photos

| Method and path | Access | Body | Success |
|---|---|---|---|
| `POST /admin/products/:id/images` | `catalog.manage` | `multipart/form-data`: `file`, optional `color` | 201 `ProductImageSummary` |
| `PATCH /admin/images/:id` | `catalog.manage` | `{ color: string \| null }` | 200 `ProductImageSummary` |
| `PUT /admin/products/:id/images/order` | `catalog.manage` | `{ ids: string[] }`, every photo of the product once | 204 |
| `DELETE /admin/images/:id` | `catalog.manage` | — | 204 |

```ts
type ProductImageSummary = { id: string; url: string; color: string | null; sortOrder: number };
```

## Stock

| Method and path | Access | Body | Success |
|---|---|---|---|
| `GET /admin/variants/:id/stock?page` | member | — | 200 `VariantStock` |
| `POST /admin/variants/:id/opening` | `inventory.receive` | `{ quantity }`, 0–100,000 | 201 `VariantStock`. 0 writes nothing. 409 `opening_exists` |
| `POST /admin/stock/receipts` | `inventory.receive` | `GoodsReceiptInput` | 201 `{ receiptId: string; movements: number }` |
| `POST /admin/variants/:id/adjustments` | `inventory.adjust` | `{ quantity, reason }` | 201 `VariantStock`. 409 `below_reserved` |

```ts
type VariantStock = {
  variantId: string; sku: string; physical: number; reserved: number; available: number;
  movements: Page<StockMovementRow>;                 // newest first, 20 per page
};

type StockMovementRow = {
  id: string; type: 'Opening' | 'Receipt' | 'Adjustment' | 'ShipmentIssue' | 'ReturnInspection';
  quantity: number; reason: string;
  referenceType: string | null; referenceId: string | null;
  createdBy: { id: string; email: string }; createdAt: string;
};
```

A receipt is all or nothing. A variant of another store, or an unknown one, answers 404, and
nothing is saved (US3 scenario 3).

## Files (development only)

| Method and path | Access | Success |
|---|---|---|
| `GET /api/files/*key` | public, registered only when `STORAGE_DRIVER=local` | The photo bytes, with the stored content type, `X-Content-Type-Options: nosniff`, and `Cache-Control: public, max-age=31536000, immutable` |

In production, `url` points to `PHOTOS_PUBLIC_URL/{key}` on the R2 bucket, and this route does
not exist.
