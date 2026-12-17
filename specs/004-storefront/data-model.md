# Data Model: Storefront Browsing

**No schema change this week.**

- No migration, no new column, and no new grant or policy.
- `pnpm --filter @orderflow/api db:drift` keeps reporting no difference.
- `row-level-security.db-spec.ts` passes unchanged.

The storefront only reads tables that exist since week 1 (decision E-01), were secured in
week 2, and were filled in week 3.

## Tables read, and what is exposed

| Table | Read under | Columns read | Exposed to the customer |
|---|---|---|---|
| `stores` | open SELECT policy (week 2 R7), `status = 'Active'` | `id`, `name`, `slug`, `logo_url`, `primary_color`, `default_language`, `low_stock_threshold`, `status` | name, slug, logo, color, default language. Never the id or threshold |
| `categories` | `withTenant(store.id)` | `id`, `name`, `status`, `sort_order` | id, name, for active categories with a shown product |
| `products` | `withTenant` | `id`, `category_id`, `name`, `description`, `base_price`, `status`, `created_at` | id, name, description, category id, prices derived. Never status |
| `product_variants` | `withTenant` | `id`, `product_id`, `size`, `color`, `price_override`, `status`, `created_at` | id, size, color, price, stock label. Never SKU or status |
| `product_images` | `withTenant` | `id`, `product_id`, `color`, `url`, `sort_order` | id, url, color. Never the storage key |
| `inventory` | `withTenant` | `variant_id`, `physical_quantity`, `reserved_quantity` | only the derived stock label (research.md R5) |

## Derived values

These are computed in the API and never stored.

| Value | Rule | Source |
|---|---|---|
| for sale | `product.status = Published AND variant.status = Published`, store `Active` | shared `isForSale`, R4 |
| variant price | `price_override ?? base_price`, 2-decimal string | R6 |
| available | `max(0, Σ physical − Σ reserved)` over the variant's stock rows; 0 when there is none | R5 |
| stock label | `sold_out` at 0; `low` with `left` at 1…threshold; `in_stock` above | R5 |
| card price | minimum variant price among for-sale variants; `priceFrom` when prices differ | R6 |
| sold out | every for-sale variant is `sold_out` | R5 |
| listed category | `Active` and holds a shown product | R4 |

## Invariants this week relies on

These are not changed, only relied on:

- `physical_quantity >= reserved_quantity >= 0` (week-1 CHECKs). Available is never negative,
  and the `max(0, …)` is a guard only.
- Every variant has its stock row, from week 3's `product_variants_inventory_row` trigger.
- Every photo row's `storage_key` starts with its own store's prefix (week 3), so a store's
  page never links another store's file.
- Composite foreign keys `(store_id, x_id)` (E-03). A product cannot point to another store's
  category, and a photo cannot point to another store's product.
