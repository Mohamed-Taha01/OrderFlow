# HTTP API: Shipping and Tracking

Common admin rules are those of `specs/006-admin-orders/contracts/http-api.md`:

- **Membership and store**: an active member; the store from `@Member()`; no store id in a path,
  query, or body.
- **Permission**: per route; a missing key → 403 `permission_denied` with one denial row.
- **Not found**: 404 for a malformed, unknown, or foreign id.
- **Validation**: 400 `invalid_input` with `fields`.
- **Caching**: `Cache-Control: no-store` on every route here.

Types are in [shared.md](./shared.md); codes in [database.md](./database.md) and research.md R16.

## `ShipmentsAdminController` — `/api/admin/shipments`

### `GET /orders/:orderId`

Any of `shipping.handover`, `shipping.update`. Answer `ShippingView`.

### `POST /orders/:orderId`

`shipping.handover`. Body `HandOverBody`:

```json
{
  "courier": "بوسطة",
  "trackingNumber": "BST-99812",
  "lines": [{ "orderItemId": "…", "quantity": 2 }],
  "customerAgreementNote": "العميل وافق تليفونياً على استلام الباقي لاحقاً",
  "expectedUpdatedAt": "2026-12-20T10:00:00.000Z"
}
```

200 `ShipmentActionResult` (`outcome: 'handed_over'`, `shipmentId`, fresh `shipping`).

| Status | Code | When |
|---|---|---|
| 400 | `invalid_input` | `fields.courier` `required`; `fields.lines` `invalid` or `quantity_mismatch`; `fields.customerAgreementNote` `required` or `not_needed`; lengths |
| 404 | `order_not_found`, `line_not_found` | |
| 409 | `order_not_in_fulfillment`, `line_not_open`, `line_not_reviewed`, `line_not_packed`, `reservation_missing`, `order_stale` | |

### `POST /:shipmentId/status`

`shipping.update`. Body `{ "status": "Delivered" | "Failed", "expectedUpdatedAt": "…" }` (the
order's `updatedAt`, optional). 200 `ShipmentActionResult` (`outcome: 'delivered' | 'failed'`).
404 `shipment_not_found`. 409 `shipment_status_not_allowed`, `order_stale`.

### `GET /couriers`

`shipping.handover`. Answer `{ "items": ["بوسطة", "J&T"] }`: distinct `shipping_company` of this
store's shipments, most recently used first, at most 20.

## `OrdersAdminController` — `/api/admin/orders` (changed)

### `POST /:id/cancel` (unchanged route)

Now succeeds on `Ready`, `InFulfillment`, and `OutForDelivery` orders after handover. 409
`order_delivered` replaces `order_handed_over`.

### `POST /:id/lines/:lineId/cancel` (new)

`orders.cancel` (and `orders.deposit` when a disposition is sent, as week 7). Body
`CancelLineBody` `{ reason, disposition?, dispositionNote? }`. 200 the order detail with
`outcome: 'line_cancelled' | 'order_cancelled'`. 409 `line_cancel_not_allowed`, `line_not_open`,
`disposition_required`, `disposition_not_allowed`.

### `GET /:id` (changed answer)

`shipments` become `ShipmentView[]` (courier record), and `lines[].cancellable`. The timeline
carries the new events (shared.md).

## `FulfillmentAdminController` (changed answers)

- `GET /in-progress`: rows gain `toShip` (packed `Open` lines).
- `POST …/lines/:lineId/cancel` (week 9): after a partial shipment, cancelling the last held line
  moves the order to `OutForDelivery`; outcome `line_cancelled`.

## `TrackingPublicController` — `/api/public/stores/:slug/tracking`

### `POST /`

`@PublicRoute()`, `@TrackingThrottled()`. Store resolved from the slug; a hidden or unknown store
→ 404 `store_not_found` as the other storefront routes.

Body `TrackingLookup`:

```json
{ "orderNumber": "runx-2612-0042 ", "phone": "01012345678" }
```

| Status | Body | When |
|---|---|---|
| 200 | `TrackingView` | number and phone match an order of this store |
| 400 | `invalid_input` | a field missing or longer than 40 characters (only shape; a malformed phone is a 404) |
| 404 | `{ "code": "order_not_found", "message": "Order not found." }` | no such number, another store's number, wrong or malformed phone: identical answer |
| 429 | `too_many_requests` | `tracking` or `trackingNumber` limit (research.md R12) |
