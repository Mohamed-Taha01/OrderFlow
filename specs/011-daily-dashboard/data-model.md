# Data Model: Daily Dashboard and Store Settings

No new table and no new column (E-01). The week reads existing records and writes three store
columns.

## Migration

| Name | Kind | Content |
|---|---|---|
| `store_settings_limits` | hand-written | `ALTER TABLE stores ADD CONSTRAINT stores_low_stock_threshold_max_check CHECK (low_stock_threshold <= 1000)` |

Existing guards that stay as they are:
- `stores_shipping_fee_nonneg_check`;
- `stores_low_stock_threshold_nonneg_check`;
- `numeric(12,2)` on `shipping_fee`;
- the `stores_update` RLS policy;
- the column grants from `*_app_role`.

`pnpm --filter @orderflow/api db:drift` must report no difference.

## Store settings (written)

Columns of `stores` (§14), changed only through `PATCH /api/admin/settings`:

| Column | Type | Default | Rule |
|---|---|---|---|
| `shipping_fee` | `numeric(12,2)` | `0` | ≥ 0, two decimals. Copied onto each new order (§7.1); never rewritten on existing orders |
| `low_stock_threshold` | `int` | `3` | 0–1000. Read by the dashboard and the storefront label |
| `require_different_reviewer` | `boolean` | `false` | Read by the review action at review time (week 9) |

Read-only on the settings screen: none this week. Identity, the slug, and the store code move to
week 12. No history of settings changes is kept (spec Assumptions).

## Order queues (read)

Derived on request from `orders`, `order_items`, and the deposit field. Nothing is stored. The
definitions are in research.md R1. Properties:

- `awaiting_confirmation` and `awaiting_deposit` split `AwaitingConfirmation` with no overlap.
- `ready`, `in_fulfillment`, and `out_for_delivery` are one status each.
- `on_hold` overlaps the status queues: an order with a `Held` line is also in its status queue.
- `Draft`, `Delivered`, and `Cancelled` are in no queue.

## Low-stock variant (read)

| Field | Source |
|---|---|
| variant id, SKU, size, color | `product_variants` |
| product id, product name | `products` |
| physical, reserved | `inventory` row of the default warehouse; 0 when missing |
| available | physical − reserved |

Included when `product_variants.status = 'Published'`, `products.status = 'Published'`, and
`available <= stores.low_stock_threshold`. Order: available ascending, then product name, size,
color, and variant id.

## Permission denial (written, existing)

`PermissionGuard` writes one `permission_denials` row for each settings request without
`settings.manage`. There is no new column.

## State transitions

None. The week adds no transition. The reviewer setting changes how the existing review action
(week 9) decides; the check reads the column inside the review transaction.
