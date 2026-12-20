# HTTP API: Daily Dashboard and Store Settings

The common admin rules are those of `specs/006-admin-orders/contracts/http-api.md`:

- **Membership and store**: an active member. The store comes from `@Member()`; no store id or
  slug appears in a path, query, or body.
- **Permission**: per route. A missing key gets 403 `permission_denied` and writes one denial row.
- **Validation**: 400 `invalid_input` with `fields`.
- **Caching**: `Cache-Control: no-store` on every route here.

Types are in [shared.md](./shared.md).

## `DashboardAdminController`: `/api/admin/dashboard`

### `GET /`

An active member; no permission box. Answers `DashboardView`:

```json
{
  "queues": {
    "awaiting_confirmation": 12,
    "awaiting_deposit": 3,
    "ready": 8,
    "in_fulfillment": 4,
    "on_hold": 1,
    "out_for_delivery": 15
  },
  "lowStock": 6,
  "lowStockThreshold": 3
}
```

All seven numbers come from one transaction (research.md R4).

## `OrdersAdminController`: `GET /api/admin/orders` (changed)

New optional query parameter `queue`, one of `ORDER_QUEUES`. It combines with `q`, `status`,
`source`, `from`, and `to` by AND. An unknown value gets 400 `invalid_input` with
`fields.queue`. The answer shape does not change.

`GET /api/admin/orders?queue=on_hold` lists exactly the orders that `queues.on_hold` counts at the
same moment.

## `StockAdminController`: `GET /api/admin/stock/low` (new)

An active member. Query: `page` (≥ 1, default 1). Answers `Page<LowStockRow>`, 25 to a page,
ordered as in data-model.md. `total` equals `DashboardView.lowStock` at the same moment.

## `SettingsAdminController`: `/api/admin/settings` (new)

The whole controller requires `settings.manage`.

### `GET /`

Answers `StoreSettings`:

```json
{ "shippingFee": "60.00", "lowStockThreshold": 3, "requireDifferentReviewer": false }
```

### `PATCH /`

Body `StoreSettingsUpdate`: any non-empty subset of the three fields.

```json
{ "shippingFee": "60", "requireDifferentReviewer": true }
```

Answers 200 with the whole `StoreSettings` after the change.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_input` | `fields.shippingFee` `money_negative` / `money_invalid` / `money_too_many_decimals`; `fields.lowStockThreshold` `threshold_invalid`; `fields.requireDifferentReviewer` `invalid`; `fields._` `no_change` for an empty body |
| 403 | `permission_denied` | no `settings.manage` (one denial row) |

Unknown keys (`storeId`, `slug`, `name`, …) are stripped, never applied.

## Unchanged routes this week relies on

- **Storefront quote and checkout**: they read the fee per request. A quote at the old fee gets
  the existing `fee_changed` refusal at checkout.
- **Storefront catalog**: the low label uses the current threshold.
- **Review** (`POST /api/admin/fulfillment/…/review`): it refuses the current preparer with the
  existing `reviewer_is_preparer` code when the setting is on.
