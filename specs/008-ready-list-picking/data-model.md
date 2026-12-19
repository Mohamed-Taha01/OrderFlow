# Data Model: Ready List and Picking per Line

**Feature**: `008-ready-list-picking` | **Date**: 2026-12-19

Every table and column exists since week 1 (E-01). This week adds **no table and no column**.
One migration, `ready_list_picking`, adds two partial unique indexes and one CHECK, narrows two
grants, and adds four functions (research.md R1, R5–R7). Signatures and refusal codes are in
[contracts/database.md](./contracts/database.md).

## Migration `…_ready_list_picking`

| Object | Rule |
|---|---|
| `picking_records_one_picked` | `UNIQUE (store_id, order_item_id) WHERE status = 'Picked'` (R5) |
| `stock_discrepancies_one_open` | `UNIQUE (store_id, order_item_id) WHERE status = 'Open'` (R6) |
| `stock_discrepancies_reason_check` | `btrim(reason) <> ''` |
| grants | `REVOKE UPDATE ON picking_records FROM orderflow_app`. `REVOKE UPDATE ON stock_discrepancies FROM orderflow_app`; `GRANT UPDATE (status, resolved_by, resolved_at, resolution) ON stock_discrepancies TO orderflow_app` (R7) |
| functions | `start_preparation`, `take_over_preparation`, `record_pick`, and internal `order_for_preparation` (checks `InFulfillment` and the current preparer on an already-locked order). `SECURITY INVOKER`, `SET search_path = public`. `EXECUTE` to `orderflow_app`; `PUBLIC` revoked |

The unique indexes are created in a hand-written migration (AGENTS.md § Migrations); Prisma's
schema does not model partial indexes, so `db:drift` stays clean (E-04). No existing row
conflicts: nothing has written either table before this week.

## What this week writes

### Order (`orders`)

| Column | Start | Takeover |
|---|---|---|
| `order_status` | `Ready` → `InFulfillment` | unchanged |
| `preparation_started_by` | actor | actor |
| `preparation_started_at` | `now()` | `now()` |
| `updated_at` | `now()` | `now()` |

`preparation_started_by/at` mean "current preparer and since when" (§7.5). Earlier preparers are
in the history.

### Order line (`order_items`)

| Column | Pick, full | Pick, short |
|---|---|---|
| `line_status` | `Open` (unchanged) | `Open` → `Held` |

The week-6 `order_items_frozen_update` trigger watches only variant, quantity, and prices, so a
status change passes.

### Picking record (`picking_records`, insert-only from this week)

| Column | Value |
|---|---|
| `order_item_id` | the line |
| `expected_quantity` | the line's `quantity` |
| `picked_quantity` | 0 to `quantity` |
| `status` | `Picked` when equal, `Short` when lower |
| `picked_by` | actor |
| `created_at` | `now()` |

### Stock discrepancy (`stock_discrepancies`), on a short pick only

| Column | Value |
|---|---|
| `order_item_id`, `variant_id` | the line and its variant |
| `expected_quantity` | the line's `quantity` |
| `actual_quantity` | the picked quantity |
| `reason` | the preparer's reason, 1–200 characters |
| `status` | `Open` |
| `reported_by`, `reported_at` | actor, `now()` |

Resolution columns stay null until week 9.

### Not written

`inventory`, `inventory_reservations`, `stock_movements`: unchanged by every action this week
(FR-012, SC-005).

## History rows

See research.md R8. Every row: `changed_by = actor`, `created_at = now()`. No row carries the
preparer's reason, a name, a phone, or an address.

| Action | `subject` / `subject_id` | `field` | `old_status` → `new_status` | `reason` |
|---|---|---|---|---|
| Start | `Order` / order | `status` | `Ready` → `InFulfillment` | null |
| Takeover | `Order` / order | `preparer` | previous user id → actor id | null |
| Pick | `Line` / line | `picking` | expected → `Picked` \| `Short` | picked quantity |
| Hold | `Line` / line | `status` | `Open` → `Held` | `short_pick` |

## Transitions this week

```text
Order:  Ready ──start──▶ InFulfillment ──takeover──▶ InFulfillment (new preparer)
Line:   Open ──pick (full)──▶ Open (+ Picked record, final)
        Open ──pick (short)──▶ Held (+ Short record, + Open case)
```

Unchanged from week 7: `InFulfillment` → `Cancelled` through `cancel_order`, which cancels
`Open` and `Held` lines and releases their reservations (research.md R10).

## Validation

| Input | Rule | Where |
|---|---|---|
| `pickedQuantity` | integer, 0–999 | Zod (shared) |
| `pickedQuantity` | ≤ line quantity | function: `picked_above_quantity` |
| `reason` | optional text ≤ 200 | Zod (shared) |
| `reason` | required and non-blank when `pickedQuantity` < line quantity | function: `reason_required`; CHECK on the case |
