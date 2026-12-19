# Data Model: Fulfillment Close

**Feature**: `009-fulfillment-close` | **Date**: 2026-12-19

Every table exists since week 1 (E-01). This week adds **one nullable column**,
`stock_discrepancies.resolution_note`, and one hand-written migration of rules and functions.
Signatures and refusal codes are in [contracts/database.md](./contracts/database.md).

## Migrations

1. **Prisma** `…_discrepancy_resolution_note`: `resolutionNote String? @map("resolution_note")` on
   `StockDiscrepancy`.
2. **Hand-written** `…_fulfillment_close`:

| Object | Rule |
|---|---|
| `order_items_review_fields_check` | `(review_result, reviewed_by, reviewed_at)` all null, or all set with `review_result = 'Passed'` (R5) |
| `order_items_packing_fields_check` | `(packed_by, packed_at)` both null or both set (R5). "Packed only after review" is week 1's `order_items_packed_after_review_check`, kept as is |
| `order_items_progress_once` | `BEFORE UPDATE OF review_result, reviewed_by, reviewed_at, packed_by, packed_at`: a non-null old value never changes (R5) |
| `stock_discrepancies_resolution_note_check` | `resolution = 'PartialShipment'` ⇔ `btrim(resolution_note) <> ''`, with `IS NOT DISTINCT FROM` so a null resolution carries no note (R6). "Open ⇔ no resolution" is week 1's `stock_discrepancies_resolution_check`, kept as is |
| `stock_discrepancies_resolve_once` | `BEFORE UPDATE`: refuse when `OLD.status = 'Resolved'` (`case_not_open`) (R6) |
| grant | `GRANT UPDATE (resolution_note) ON stock_discrepancies TO orderflow_app` |
| functions | public: `review_line`, `pack_line`, `return_held_line`, `adjust_held_line`, `agree_partial_shipment`, `cancel_held_line`; internal: `line_for_action`, `resolve_case`, `open_case_of`, `other_active_lines`, `move_line`, `raise_refusal`. `SECURITY INVOKER`, `SET search_path = public`, `EXECUTE` to `orderflow_app`, `PUBLIC` revoked |

No existing row breaks a CHECK: nothing has reviewed, packed, or resolved before this week.
`db:drift` must stay clean: the CHECKs and triggers are invisible to Prisma (E-04).

## What this week writes

### Order line (`order_items`)

| Column | Review | Pack | Return / Adjust | Cancel |
|---|---|---|---|---|
| `line_status` | — | — | `Held` → `Open` | `Held` → `Cancelled` |
| `review_result` | `Passed` | — | — | — |
| `reviewed_by`, `reviewed_at` | actor, `now()` | — | — | — |
| `packed_by`, `packed_at` | — | actor, `now()` | — | — |

On a cancelled order, adjust and cancel leave the line `Cancelled` as it is (research.md R3).
Week 6's freeze triggers do not watch these columns.

### Stock discrepancy (`stock_discrepancies`)

| Column | Value on resolution |
|---|---|
| `status` | `Resolved` |
| `resolution` | `ReturnedToOpen`, `Adjusted`, `PartialShipment`, or `LineCancelled` |
| `resolved_by`, `resolved_at` | actor, `now()` |
| `resolution_note` | the customer agreement note, for `PartialShipment` only |

Expected, actual, reason, and reporter never change (week 8 grant).

### Stock movement (`stock_movements`), "adjusted" only

`movement_type = 'Adjustment'`, signed `quantity`, `reason`, `reference_type =
'StockDiscrepancy'`, `reference_id` = case, `created_by` = actor. The week-3 trigger applies it
to physical quantity; the week-1 CHECK refuses physical below reserved.

### Reservation (`inventory_reservations`), "line cancelled" only

The line's `Active` row → `Released`, `released_at = now()`. The week-7 trigger lowers reserved;
the week-1 one-way trigger refuses a second release.

### Order (`orders`)

`updated_at = now()` on every action. `order_status` → `Cancelled` only when the cancelled line
was the last line not `Cancelled` (through week 7's `cancel_order_steps`, with the deposit
disposition).

### Not written

Review, packing, return, and partial shipment write nothing to `inventory`,
`inventory_reservations`, or `stock_movements` (FR-016, SC-004).

## History rows

See research.md R9. Every row: `changed_by = actor`, `created_at = now()`.

| Action | `subject` / `subject_id` | `field` | `old_status` → `new_status` | `reason` |
|---|---|---|---|---|
| Review | `Line` / line | `review` | null → `Passed` | null |
| Packing | `Line` / line | `packing` | null → `Packed` | null |
| Case resolved | `Line` / line | `discrepancy` | `Open` → resolution | null |
| Adjustment | `Line` / line | `stock_adjustment` | null → signed quantity | null |
| Return | `Line` / line | `status` | `Held` → `Open` | null |
| Line cancel | `Line` / line | `status` | `Held` → `Cancelled` | reason |
| Release | `Reservation` / reservation | `status` | `Active` → `Released` | reason |
| Order cancel (last line) | `Order` / order | `status` | `InFulfillment` → `Cancelled` | reason |

## Transitions this week

```text
Line (order InFulfillment):
  Held (open case) ──return────────────▶ Open        case ReturnedToOpen
  Held (open case) ──adjust────────────▶ Open        case Adjusted, + Adjustment movement
  Held (open case) ──partial shipment──▶ Held        case PartialShipment (+ note)
  Held (open case) ──cancel────────────▶ Cancelled   case LineCancelled, reservation Released
  Held (after partial) ──return────────▶ Open
  Held (after partial) ──cancel────────▶ Cancelled   reservation Released
  Open (picked) ──review──▶ Open (reviewed) ──pack──▶ Open (reviewed, packed)

Line (order Cancelled, open case):
  Cancelled ──adjust──▶ Cancelled   case Adjusted, + Adjustment movement
  Cancelled ──cancel──▶ Cancelled   case LineCancelled

Order: InFulfillment ──cancel of the last line──▶ Cancelled
```

## Validation

| Input | Rule | Where |
|---|---|---|
| adjust `quantity` | integer, non-zero, −100,000 to 100,000 | Zod (shared) |
| adjust `quantity` | physical stays ≥ reserved | `inventory` CHECK → `adjustment_below_reserved` |
| adjust `reason`, cancel `reason`, partial `note` | text 1–200 characters, trimmed | Zod (shared); CHECKs on movement and case |
| cancel `disposition` | week-7 enum, with `dispositionNote` ≤ 200 | Zod; function decides whether it is needed |
