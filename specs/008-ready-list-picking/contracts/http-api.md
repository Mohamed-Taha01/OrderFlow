# HTTP API: Ready List and Picking

Five new routes in `FulfillmentAdminController` under `/api/admin/fulfillment`, plus additions to
the order detail. Common rules are those of `specs/006-admin-orders/contracts/http-api.md`:

- **Membership and store**: an active member, store from `@Member()`.
- **Permission**: every route needs `fulfillment.pick`; 403 `permission_denied` with a denial row.
- **Not found**: 404 for a malformed, unknown, or foreign id.
- **Validation**: 400 `invalid_input` with `fields`.
- **Caching**: `Cache-Control: no-store`.

Shared types are in [shared.md](./shared.md). Database codes are in [database.md](./database.md).

## `GET /api/admin/fulfillment/ready?page=1`

The ready list (FR-001–FR-003, research.md R9). 200 `Page<ReadyOrderRow>`, oldest `readyAt`
first, 25 per page. Only `Ready` orders of the caller's store.

## `GET /api/admin/fulfillment/orders/:id`

200 `PreparationView`: the `OrderDetail` and, per line, its latest picking record, whether a
`Picked` record exists, and its open case. Any order status is readable; the screen offers
actions by `preparationActions`.

## `POST /api/admin/fulfillment/orders/:id/start`

Body `{}`. 200 `PreparationActionResult` with `outcome: "started"`.

| Status | Code | When |
|---|---|---|
| 409 | `preparation_already_started` | already `InFulfillment`; body carries `preparation: { by: { id, email }, since }` |
| 409 | `order_not_ready` | any other status |

## `POST /api/admin/fulfillment/orders/:id/takeover`

Body `{}`. 200 with `outcome: "taken_over"`.

| Status | Code | When |
|---|---|---|
| 409 | `order_not_in_fulfillment` | not `InFulfillment` |
| 409 | `already_current_preparer` | the caller is the current preparer |

## `POST /api/admin/fulfillment/orders/:id/lines/:lineId/pick`

```json
{ "pickedQuantity": 1, "reason": "الرف فيه قطعة واحدة" }
```

200 with `outcome: "picked"` or `"held"`. `:lineId` must belong to `:id`, else 404
`line_not_found`.

| Status | Code | When |
|---|---|---|
| 404 | `line_not_found` | unknown, foreign, or another order's line |
| 409 | `order_not_in_fulfillment` | order not being prepared |
| 409 | `not_current_preparer` | caller is not the current preparer |
| 409 | `line_not_open` | line `Held` or `Cancelled` |
| 409 | `line_already_picked` | a `Picked` record exists |
| 400 | `invalid_input` | `fields.pickedQuantity`: `invalid` or `above_quantity`; `fields.reason`: `required` or `too_long` |

## Order detail changes (`GET /api/admin/orders/:id`)

- `preparation: { by: { id, email }, since } | null`.
- Timeline events `preparation_taken_over`, `line_picked`, `line_short`, `line_held`
  (research.md R12).
- `badge` already returns `in_fulfillment` and `on_hold` (shared `staffBadge`).
