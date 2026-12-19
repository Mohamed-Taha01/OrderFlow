# Database Contract: Fulfillment Close Functions

The functions in migration `fulfillment_close` (research.md R1–R9, R13):

- **Rights**: `LANGUAGE plpgsql`, `SECURITY INVOKER`, `SET search_path = public`.
- **Grants**: `EXECUTE` to `orderflow_app`, revoked from `PUBLIC`.
- **Caller**: sets `app.store_id` (`withTenant`). RLS confines every row read and written.
- **Permissions** are checked by the API guard before the call (research.md R4); the functions
  check state only.

## Common behaviour

1. **Lock** through `line_for_action`. No stale check.
2. **Touch the order**: every successful call sets `orders.updated_at = now()`.
3. **Refuse cleanly**: `ERRCODE 'check_violation'` with `CONSTRAINT` set to the code; the caller's
   transaction rolls back.
4. **Return** `jsonb` `{ "outcome": text }`.

## Internal

### `line_for_action(p_order_item_id uuid) → order_items`

Read the line under RLS; absent → `line_not_found`. `order_for_action(line.order_id, NULL)` (week
7: `FOR UPDATE`, `order_not_found`). Re-read the line and return it.

### `resolve_case(p_case_id uuid, p_actor uuid, p_resolution discrepancy_resolution, p_note text) → void`

One `UPDATE`: `status = 'Resolved'`, `resolution`, `resolved_by`, `resolved_at = now()`,
`resolution_note = p_note`. History `Line` / `discrepancy` / `Open` → resolution. The
`stock_discrepancies_resolve_once` trigger and the CHECK guard the row.

## Public

### `review_line(p_order_item_id uuid, p_actor uuid) → jsonb`

1. `line_for_action`; order not `InFulfillment` → `order_not_in_fulfillment`.
2. Line not `Open` → `line_not_open`. No `Picked` record → `line_not_picked`. Reviewed →
   `line_already_reviewed`.
3. `stores.require_different_reviewer` and `orders.preparation_started_by = p_actor` →
   `reviewer_is_preparer`.
4. Set `review_result = 'Passed'`, `reviewed_by`, `reviewed_at`. History `Line` / `review`.
5. `{ "outcome": "reviewed" }`.

### `pack_line(p_order_item_id uuid, p_actor uuid) → jsonb`

1. `line_for_action`; order not `InFulfillment` → `order_not_in_fulfillment`.
2. Line not `Open` → `line_not_open`. Not reviewed → `line_not_reviewed`. Packed →
   `line_already_packed`.
3. Set `packed_by`, `packed_at`. History `Line` / `packing`.
4. `{ "outcome": "packed" }`.

### `return_held_line(p_order_item_id uuid, p_actor uuid) → jsonb`

1. `line_for_action`. Order `Cancelled` → `resolution_not_allowed`; any other status but
   `InFulfillment` → `order_not_in_fulfillment`.
2. Line not `Held` → `line_not_held`.
3. Open case on the line → `resolve_case(…, 'ReturnedToOpen', NULL)`. (Otherwise the line was
   held after "partial shipment"; its case stays as it is.)
4. Line `Held` → `Open`. History `Line` / `status`.
5. `{ "outcome": "returned" }`.

### `adjust_held_line(p_order_item_id uuid, p_actor uuid, p_quantity int, p_reason text) → jsonb`

1. `line_for_action`. The line must have an open case, else `line_not_held` when the line is not
   `Held`, or `case_not_open` when it is held after "partial shipment".
2. Order `InFulfillment` (line `Held`) or `Cancelled` (line `Cancelled`); else
   `order_not_in_fulfillment`.
3. Insert the `Adjustment` movement (`reference_type = 'StockDiscrepancy'`, `reference_id` =
   case). A `23514` from `inventory_physical_gte_reserved_check` is re-raised as
   `adjustment_below_reserved`. History `Line` / `stock_adjustment`.
4. `resolve_case(…, 'Adjusted', NULL)`.
5. Order `InFulfillment`: line `Held` → `Open`, history `Line` / `status`.
6. `{ "outcome": "adjusted" }`.

### `agree_partial_shipment(p_order_item_id uuid, p_actor uuid, p_note text) → jsonb`

1. `line_for_action`. Order `Cancelled` → `resolution_not_allowed`; not `InFulfillment` →
   `order_not_in_fulfillment`.
2. Line not `Held` → `line_not_held`. No open case → `case_not_open`.
3. No other line of the order is in `Open` or `Held` → `nothing_else_to_ship`.
4. `resolve_case(…, 'PartialShipment', p_note)`. The line stays `Held`.
5. `{ "outcome": "partial_agreed" }`.

### `cancel_held_line(p_order_item_id uuid, p_actor uuid, p_reason text, p_disposition deposit_disposition, p_disposition_note text) → jsonb`

1. `line_for_action`.
2. **Order `Cancelled`**: the line needs an open case (else `case_not_open`);
   `resolve_case(…, 'LineCancelled', NULL)`; `{ "outcome": "case_closed" }`. A disposition →
   `disposition_not_allowed`.
3. Order not `InFulfillment` → `order_not_in_fulfillment`. Line not `Held` → `line_not_held`.
4. **Last line** (no other line in `Open` or `Held`): `cancel_order_steps(order, p_actor,
   p_reason, p_disposition, p_disposition_note)` (week 7: disposition rules, reservation release,
   line and order to `Cancelled`, history). Then resolve the open case, if any, as
   `LineCancelled`. `{ "outcome": "order_cancelled" }`.
5. **Otherwise**: a disposition → `disposition_not_allowed`. Lock the variant's `inventory` row;
   release the line's `Active` reservation (history `Reservation`); line `Held` → `Cancelled`
   (history, with `p_reason`); resolve the open case, if any, as `LineCancelled`.
   `{ "outcome": "line_cancelled" }`.

## Refusal codes

| Code | API |
|---|---|
| `order_not_found`, `line_not_found` | 404 |
| `order_not_in_fulfillment` | 409 |
| `line_not_open` | 409 |
| `line_not_held` | 409 |
| `case_not_open` | 409 |
| `resolution_not_allowed` | 409 |
| `nothing_else_to_ship` | 409 |
| `adjustment_below_reserved` | 409, body carries the variant's `stock` |
| `line_not_picked` | 409 |
| `line_already_reviewed` | 409 |
| `reviewer_is_preparer` | 409 |
| `line_not_reviewed` | 409 |
| `line_already_packed` | 409 |
| `disposition_required`, `disposition_not_allowed` | 409, as week 7 |

The `stock_discrepancies_one_open` index (week 8) and the resolve-once trigger, if reached by a
concurrent writer, map to 409 `case_not_open`.
