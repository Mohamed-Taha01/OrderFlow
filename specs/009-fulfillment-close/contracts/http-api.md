# HTTP API: Fulfillment Close

Six new routes in `FulfillmentAdminController` under `/api/admin/fulfillment/orders/:id/lines/:lineId`,
and changes to two existing ones. Common rules are those of
`specs/006-admin-orders/contracts/http-api.md` and `specs/008-ready-list-picking/contracts/http-api.md`:

- **Membership and store**: an active member; the store from `@Member()`.
- **Permission**: per route below; a missing key → 403 `permission_denied` with one denial row
  (research.md R4).
- **Not found**: 404 `order_not_found` / `line_not_found` for a malformed, unknown, or foreign id,
  or a line of another order.
- **Validation**: 400 `invalid_input` with `fields`.
- **Answer**: 200 `PreparationActionResult` (`outcome`, fresh `preparation`).
- **Caching**: `Cache-Control: no-store`.

Shared types are in [shared.md](./shared.md). Database codes are in [database.md](./database.md).

## Changed

| Route | Change |
|---|---|
| `GET /orders/:id` (preparation view) | any of `fulfillment.pick`, `fulfillment.review`, `fulfillment.pack`, `inventory.resolve_discrepancy`. Lines carry review, packing, case, and stock (shared.md) |
| `GET /ready`, `POST …/start`, `…/takeover`, `…/lines/:lineId/pick` | unchanged; `fulfillment.pick` moves from the controller onto each handler |

## New

### `POST …/lines/:lineId/review`

`fulfillment.review`. Body `{}`. Outcome `reviewed`.

409: `order_not_in_fulfillment`, `line_not_open`, `line_not_picked`, `line_already_reviewed`,
`reviewer_is_preparer`.

### `POST …/lines/:lineId/pack`

`fulfillment.pack`. Body `{}`. Outcome `packed`.

409: `order_not_in_fulfillment`, `line_not_open`, `line_not_reviewed`, `line_already_packed`.

### `POST …/lines/:lineId/return`

`inventory.resolve_discrepancy`. Body `{}`. Outcome `returned`.

409: `order_not_in_fulfillment`, `resolution_not_allowed`, `line_not_held`.

### `POST …/lines/:lineId/adjust`

`inventory.resolve_discrepancy` and `inventory.adjust`.

```json
{ "quantity": -2, "reason": "عدّ الرف: قطعتان تالفتان" }
```

Outcome `adjusted`.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_input` | `fields.quantity`: `invalid`; `fields.reason`: `required` or `too_long` |
| 409 | `adjustment_below_reserved` | physical would fall below reserved; body carries `stock: { physical, reserved, available }` |
| 409 | `line_not_held`, `case_not_open`, `order_not_in_fulfillment` | |

### `POST …/lines/:lineId/partial-shipment`

`inventory.resolve_discrepancy`.

```json
{ "note": "العميل وافق يستلم الباقي الأول" }
```

Outcome `partial_agreed`. 409: `order_not_in_fulfillment`, `resolution_not_allowed`,
`line_not_held`, `case_not_open`, `nothing_else_to_ship`. 400 `fields.note`.

### `POST …/lines/:lineId/cancel`

`inventory.resolve_discrepancy` and `orders.cancel`; a `disposition` also needs `orders.deposit`
(checked in the service, with a denial row).

```json
{ "reason": "الموديل خلص", "disposition": null, "dispositionNote": null }
```

Outcome `line_cancelled`, `order_cancelled`, or `case_closed`.

409: `order_not_in_fulfillment`, `line_not_held`, `case_not_open`, `disposition_required`,
`disposition_not_allowed`. 400 `fields.reason`, `fields.disposition`.

### `GET /api/admin/fulfillment/in-progress?page=` (FR-032, added after implementation)

Any of the four preparation keys (`PREPARATION_PERMISSION_KEYS` in `packages/shared`).
`Cache-Control: no-store`. 25 to a page, the longest in preparation first.
Lists `InFulfillment` orders, and `Cancelled` orders whose stock case is still open.
`200 Page<InProgressOrderRow>`. Each row has these fields:
- `id`, `orderNumber`, `customerName`, `orderStatus`, `badge`;
- `preparer {email} | null` and `since`;
- `toPick`, `toReview`, `toPack`, `openCases`.

Without any of the keys: 403, with one denial row for `fulfillment.pick`.

## Order detail (`GET /api/admin/orders/:id`)

- `lines[]` gain `reviewed: boolean` and `packed: boolean`.
- Timeline events `line_reviewed`, `line_packed`, `discrepancy_resolved`, `stock_adjusted`
  (research.md R11).
- The link to the preparation page shows for any of the four preparation-view keys.
- Edits stay refused after `Ready` with 409 `order_locked` (week 6), now tested on
  `InFulfillment` too.
