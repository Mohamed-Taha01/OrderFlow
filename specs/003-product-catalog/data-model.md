# Data Model: Product Catalog, Opening Balance, and Goods Receipt

Every table this week uses exists since week 1 (`specs/001-data-model/data-model.md`, decision
E-01), and week 2 put RLS and grants on all of them (`specs/002-store-onboarding/data-model.md`).
This week adds **one column, five constraints or indexes, and two triggers**. It adds no table,
so no new grant or RLS policy is needed. `row-level-security.db-spec.ts` keeps passing unchanged.

## Changes

One Prisma migration and one hand-written migration (rule E-04):

| Migration | Kind | Content |
|---|---|---|
| `<ts>_product_image_key` | Prisma | `product_images.storage_key text NOT NULL` |
| `<ts>_catalog_stock_rules` | hand-written | the constraints, indexes, and triggers below |

### `product_images` (+1 column)

| Column | Type | Rule |
|---|---|---|
| `storage_key` | text NOT NULL | Key on the `photos` disk, `stores/{store_id}/photos/{uuid}.{ext}` (research.md R2). Never updated |
| `url` | text | Public address of the photo, written once at insert from the disk's `url(key)` |

*SQL*:

- CHECK `product_images_key_in_store_check`: `storage_key LIKE 'stores/' || store_id || '/%'`.
  A row can never point to another store's file (FR-018).
- UNIQUE `(storage_key)`.

The week-1 table-level INSERT grant covers the new column. The column is never updated, so it gets
no UPDATE grant.

### `categories`

*SQL* UNIQUE INDEX `categories_name_uq` on `(store_id, lower(btrim(name)))` (FR-002).
CHECK `categories_name_not_empty_check`: `btrim(name) <> ''`.

### `products`

*SQL* CHECK `products_name_not_empty_check`: `btrim(name) <> ''`. The week-1
`products_base_price_nonneg_check` already holds the price.

### `product_variants`

*SQL*:

- CHECK `product_variants_sku_normalized_check`: `sku = upper(btrim(sku)) AND sku <> ''`
  (research.md R8).
- CHECK `product_variants_size_color_trimmed_check`: size and color are either NULL or trimmed
  and not empty. An empty value is stored as NULL.
- UNIQUE INDEX `product_variants_pair_uq` on
  `(store_id, product_id, lower(coalesce(size, '')), lower(coalesce(color, '')))` (FR-007, R9).
- TRIGGER `product_variants_inventory_row`, AFTER INSERT: inserts
  `inventory(store_id, variant_id, warehouse_id = the store's default, 0, 0)` (FR-013, R4).

The week-1 `UNIQUE(store_id, sku)` is unchanged.

### `stock_movements`

*SQL*:

- UNIQUE INDEX `stock_movements_one_opening_uq` on `(store_id, variant_id)`
  `WHERE movement_type = 'Opening'` (FR-020, R5).
- CHECK `stock_movements_reason_not_empty_check`: `btrim(reason) <> ''`.
- CHECK `stock_movements_sign_check`:
  - `Opening` and `Receipt` are positive.
  - `ShipmentIssue` is negative.
  - `ReturnInspection` is positive.
  - `Adjustment` is either sign. The week-1 check already makes it non-zero.
- TRIGGER `stock_movements_apply_to_inventory`, AFTER INSERT (R3):
  - Runs `UPDATE inventory SET physical_quantity = physical_quantity + NEW.quantity,
    updated_at = now()` on the variant's row in the store's default warehouse.
  - If no row is updated, it raises `stock_movements_apply_to_inventory` (`check_violation`), so a
    movement can never exist without its balance.
  - The week-1 CHECKs on `inventory` reject a result below reserved or below zero, and the
    movement rolls back with it.

### Test support

`test/db/support/factories.ts` `createVariantWithStock`:

- It now updates the inventory row the trigger created, instead of inserting one.
- It still sets `physical_quantity` and `reserved_quantity` directly. Week-7 and week-10 scenario
  set-up needs exact balances, and the owner role used by the factories may do that.
- Its return value is unchanged.

## Entities as this week uses them

### Category

| Field | Rule |
|---|---|
| `name` | 1–60 characters, trimmed, unique in the store ignoring case |
| `description` | optional, up to 500 |
| `status` | `Active` / `Hidden`. Hidden hides it from the storefront's category list only |
| `sort_order` | Integer, 0-based, contiguous after a reorder. A new category is placed last |

Deleting a category is refused while it has products (`RESTRICT`, R15).

### Product

| Field | Rule |
|---|---|
| `name` | 1–120 characters, trimmed |
| `description` | optional, up to 4,000 |
| `category_id` | optional, same store (E-03 composite FK) |
| `base_price` | money ≥ 0, two decimals (R10) |
| `status` | `Published` / `Archived`. New products start `Published` |

**Status transitions**: `Published ↔ Archived`, any number of times. Variants, stock, and photos
are untouched (FR-011).

### Product variant

| Field | Rule |
|---|---|
| `sku` | 1–40 characters of `A–Z 0–9 - _ .`, uppercase, unique in the store (R8) |
| `size`, `color` | optional, 1–40 characters, trimmed. The pair is unique in the product, ignoring case. Frozen once there is a stock movement or order line (FR-010) |
| `price_override` | optional money ≥ 0. The variant's price is `price_override ?? product.base_price` |
| `status` | `Published` / `Archived`, transitions as for products |

A product has 1 to 100 variants. A product with no sizes and no colors has exactly one variant,
whose size and color are both NULL.

For sale (R14): `product.status = Published AND variant.status = Published`.

### Product photo (`product_images`)

Tasks cite these fields as `Product photo.<field>`. The table is `product_images`.

| Field | Rule |
|---|---|
| `color` | NULL (a general photo) or one of the product's variant colors, ignoring case, stored with the variant's spelling |
| `sort_order` | Integer, contiguous after a reorder. A new photo is placed last |
| `url`, `storage_key` | Written at upload, never changed |

A product has at most 20 photos. Accepted files are JPEG, PNG, or WebP, by sniffed type, up to
5 MB. A product color is flagged as missing a photo when no photo has that color. The flag is
derived when the product is read and never stored.

### Inventory (stock record)

The variant's balance in the store's default warehouse:

- `physical_quantity` changes only through the movement trigger.
- `reserved_quantity` stays 0 until week 7.
- Available quantity (`physical − reserved`) is derived and never stored.

### Stock movement

| Type this week | Sign | `reason` | `reference_type` / `reference_id` | Permission |
|---|---|---|---|---|
| `Opening` | > 0, at most one per variant, and only before any other movement | `Opening balance` | — / — | `inventory.receive` |
| `Receipt` | > 0 | note, or `Goods receipt` | `GoodsReceipt` / receipt UUID, shared by the receipt's lines | `inventory.receive` |
| `Adjustment` | ≠ 0 | required reason, 3–200 characters | — / — | `inventory.adjust` |

Every movement records `created_by` and `created_at`, and has no UPDATE or DELETE grant (week 1).

A quantity in one entry is a whole number with absolute value 1 to 100,000. An opening of 0 writes
nothing.

### Goods receipt

A goods receipt has no table of its own (R6). It is the set of `Receipt` movements that share a
`reference_id`:

- 1–50 lines.
- A variant appears at most once.
- The note is optional, up to 200 characters.
- It is saved in one transaction.

## Invariants the tests check

| Invariant | Where it is checked |
|---|---|
| `physical_quantity = Σ stock_movements.quantity` per variant, for rows not set up by the factory | `stock-ledger.db-spec.ts` (SC-003) |
| Every variant has exactly one inventory row, in the default warehouse | `stock-ledger.db-spec.ts` |
| 20 concurrent receipts of 1 raise physical by exactly 20 | `stock-ledger.db-spec.ts` (SC-004) |
| 20 concurrent openings: exactly one row | `stock-ledger.db-spec.ts` (SC-005) |
| An adjustment below reserved is refused, and no movement remains | `stock-ledger.db-spec.ts` |
| SKU normalized and unique, size and color pair unique, category name unique | `catalog-integrity.db-spec.ts` |
| A photo key outside its store is refused | `catalog-integrity.db-spec.ts` |
| A variant with a movement cannot be deleted | `catalog-integrity.db-spec.ts` |
| Store A cannot read or write B's catalog, stock, or movements as `orderflow_app` | `scenario-12-tenant-isolation.db-spec.ts`, extended |
