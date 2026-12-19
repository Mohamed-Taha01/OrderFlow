# Data Model: Shipping and Customer Tracking

No new table and no new column. `shipments`, `shipment_items`, the `ShipmentIssue` movement
type, the `Consumed` reservation status, and the `Shipment` history subject all exist since week 1
(E-01). This week adds rules, functions, and one index change.

## Migrations

### 1. `shipment_item_one_per_line` (Prisma)

`ShipmentItem`: `@@index([storeId, orderItemId])` becomes `@@unique([storeId, orderItemId])`.
A line appears on at most one shipment (E-21). If `prisma migrate dev` refuses to run
non-interactively for the unique index, write the SQL from `prisma migrate diff` into the folder
and run `pnpm db:deploy` (AGENTS.md).

### 2. `shipping` (hand-written, `--create-only`)

**Rules**

| Rule | Kind | Guards |
|---|---|---|
| `shipments_courier_check` | CHECK | `btrim(shipping_company) <> ''` |
| `shipments_tracking_number_check` | CHECK | `tracking_number IS NULL OR btrim(tracking_number) <> ''` |
| `shipments_status_update_check` | CHECK | `(status_updated_by IS NULL) = (status_updated_at IS NULL)` and `status = 'HandedOver' OR status_updated_at IS NOT NULL` |
| `shipments_record_rules` | BEFORE UPDATE trigger | only `status`, `status_updated_by`, `status_updated_at`, `cancellation_requested` change; status moves `HandedOver → Delivered`, `HandedOver → Failed`, `Failed → Delivered`; `cancellation_requested` only false → true |
| `shipment_items_line_quantity` | BEFORE INSERT trigger | the item's quantity equals its line's quantity, and the line belongs to the shipment's order |
| `REVOKE UPDATE ON shipment_items FROM orderflow_app` | grant | an item never changes |

`DELETE` was never granted on `shipments` or `shipment_items` (E-05).

**Functions** (steps in contracts/database.md)

| Function | Public | Purpose |
|---|---|---|
| `settle_order(order_id uuid, actor uuid)` | internal | order to `OutForDelivery` or `Delivered` from its lines and shipments (research.md R6); takes the id and re-reads the order, so no stale record is passed |
| `order_has_shipped_line(store_id, order_id)` | internal | whether any line is `Shipped`: the last unshipped line then settles the order instead of cancelling it |
| `cancel_line_steps(order_items, actor, reason)` | internal | release one unshipped line, close its case, cancel it |
| `hand_over_shipment(...)` | yes | §7.7 + §7.8 in one call |
| `set_shipment_status(...)` | yes | delivered or failed |
| `cancel_line(...)` | yes | one unshipped line under `orders.cancel` |
| `cancel_order_steps(...)` | replaced | allows cancellation after handover, refuses after any delivery |
| `cancel_held_line(...)` | replaced | its non-last branch calls `cancel_line_steps` + `settle_order` |

All `SECURITY INVOKER SET search_path = public`; `REVOKE ALL … FROM PUBLIC`; `GRANT EXECUTE … TO
orderflow_app`. `CREATE OR REPLACE` keeps the owner and grants of the replaced ones.

## Entities touched

### Shipment (`shipments`)

| Field | Written by | Rule |
|---|---|---|
| `id`, `store_id`, `order_id` | handover | frozen (E-05) |
| `shipping_company` | handover | trimmed, not empty; at most 80 characters; frozen |
| `tracking_number` | handover | null or trimmed text of at most 80 characters; frozen |
| `status` | handover (`HandedOver`), status update | moves in the trigger |
| `customer_agreed_by`, `customer_agreed_at`, `customer_agreement_note` | handover | all three when a non-cancelled line stays behind, else none; the note at most 300 characters; frozen |
| `handed_over_by`, `handed_over_at` | handover | actor, `now()`; frozen |
| `status_updated_by`, `status_updated_at` | status update | the latest change |
| `cancellation_requested` | order cancellation | false → true once |

The maximum lengths are enforced by the shared `handOverSchema` (contracts/shared.md), which the
API applies to every handover. The database checks only that the text is not blank: the
columns are `text`, as in earlier weeks, and no other path writes a shipment.

### Shipment item (`shipment_items`)

`shipment_id`, `order_item_id`, `quantity`. Insert-only. One per line (unique). Quantity equals
the line quantity.

### Order item (`order_items`)

`line_status` gains its `Open → Shipped` move (handover) and `Open/Held → Cancelled` under
`orders.cancel` alone after `Ready` (`cancel_line`). Content stays frozen after `Ready` (week 6
triggers).

### Inventory reservation

`Active → Consumed` at handover (`released_at = now()`, the week-1 CHECK ties it to leaving
`Active`); `Active → Released` at line or order cancellation. The week-1 one-way trigger refuses
anything else. The week-7 trigger lowers `reserved_quantity` on either move.

### Stock movement

One `ShipmentIssue` row per shipped line:

| Field | Value |
|---|---|
| `quantity` | `-line.quantity` (week-3 sign CHECK) |
| `reason` | `'Shipment'` |
| `reference_type` | `'Shipment'` |
| `reference_id` | the shipment id |
| `created_by` | the actor |

The week-3 trigger lowers `physical_quantity`; the week-1 CHECK `physical >= reserved` holds
because the reservation was consumed first.

### Order (`orders`)

`order_status` gains `InFulfillment → OutForDelivery`, `OutForDelivery → Delivered`,
`InFulfillment → Delivered` (last line cancelled after every shipment was delivered), and
`OutForDelivery → Cancelled`. `collection_status` is not touched (FR-013). `updated_at` changes on
every action, so `expectedUpdatedAt` stays meaningful.

### Status history

Rows listed in research.md R15. Insert-only (E-05).

## State transitions

### Shipment

```text
(handover) ──► HandedOver ──► Delivered
                   │              ▲
                   └──► Failed ───┘
cancellation_requested: false ──► true   (order cancelled while not Delivered)
```

### Line

```text
Open ──(handover)──► Shipped
Open | Held ──(cancel_line, cancel_held_line, cancel_order)──► Cancelled
```

### Order (week 10 part)

```text
InFulfillment ──(no Open/Held line, ≥1 Shipped)──► OutForDelivery ──(every shipment Delivered)──► Delivered
InFulfillment ──(same, and every shipment already Delivered)──► Delivered
Ready | InFulfillment | OutForDelivery ──(cancel, no shipment Delivered)──► Cancelled
```

## Stock arithmetic per action

| Action | physical | reserved | available |
|---|---|---|---|
| Handover of a line of q | −q | −q | 0 |
| Shipment `Failed` | 0 | 0 | 0 |
| Shipment `Delivered` (from either state) | 0 | 0 | 0 |
| Cancel an unshipped line of q | 0 | −q | +q |
| Cancel an order after handover | 0 | −(unshipped reserved) | +(same) |
