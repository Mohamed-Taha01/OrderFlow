# Database Contract: Preparation Functions

The functions in migration `ready_list_picking` (research.md R1, R3–R8, R13):

- **Rights**: `LANGUAGE plpgsql`, `SECURITY INVOKER`, `SET search_path = public`.
- **Grants**: `EXECUTE` to `orderflow_app`, revoked from `PUBLIC`.
- **Caller**: sets `app.store_id` (`withTenant`). RLS confines every row read and written.

## Common behaviour

1. **Lock the order** with week 7's `order_for_action(p_order_id, NULL)`: `FOR UPDATE` under RLS,
   `order_not_found` when invisible. No stale check (research.md R4).
2. **Touch the order**: every successful call sets `orders.updated_at = now()`.
3. **Refuse cleanly**: `ERRCODE 'check_violation'` with `CONSTRAINT` set to the code. The
   caller's transaction (or the test's savepoint) rolls back.
4. **Return** `jsonb` `{ "outcome": text }`.

## Internal

### `order_for_preparation(p_order_id uuid, p_actor uuid) → orders`

On an order the caller already locked: raises `order_not_in_fulfillment` unless
`order_status = 'InFulfillment'`, and `not_current_preparer` unless
`preparation_started_by = p_actor`. Returns the row.

## Public

### `start_preparation(p_order_id uuid, p_actor uuid) → jsonb`

1. `order_for_action`.
2. `InFulfillment` → raise `preparation_already_started`. Any other status but `Ready` → raise
   `order_not_ready`.
3. One `UPDATE`: `order_status = 'InFulfillment'`, `preparation_started_by = p_actor`,
   `preparation_started_at = now()`, `updated_at = now()`.
4. History: `Order` / `status` / `Ready` → `InFulfillment`.
5. Return `{ "outcome": "started" }`.

### `take_over_preparation(p_order_id uuid, p_actor uuid) → jsonb`

1. `order_for_action`.
2. Not `InFulfillment` → raise `order_not_in_fulfillment`. `preparation_started_by = p_actor` →
   raise `already_current_preparer`.
3. One `UPDATE`: `preparation_started_by = p_actor`, `preparation_started_at = now()`,
   `updated_at = now()`. Picking records, lines, and reservations are not touched.
4. History: `Order` / `preparer` / previous id → `p_actor`.
5. Return `{ "outcome": "taken_over" }`.

### `record_pick(p_order_item_id uuid, p_actor uuid, p_picked_quantity int, p_reason text) → jsonb`

1. Read the line under RLS; absent → raise `line_not_found`. `order_for_action(line.order_id,
   NULL)`, then re-read the line.
2. `order_for_preparation(order, p_actor)`.
3. Line not `Open` → raise `line_not_open`. A `Picked` record exists for the line → raise
   `line_already_picked`.
4. `p_picked_quantity < 0` or `> quantity` → raise `picked_above_quantity`.
5. **Full** (`= quantity`): insert a `Picked` record; history `Line` / `picking`. Return
   `{ "outcome": "picked" }`.
6. **Short** (`< quantity`): `p_reason` null or blank → raise `reason_required`. Insert a `Short`
   record; insert an `Open` discrepancy case (variant, expected, actual, reason, reporter); set
   the line `Held`; history `Line` / `picking` and `Line` / `status` `Open` → `Held`. Return
   `{ "outcome": "held" }`.
7. Set `orders.updated_at = now()`.

## Refusal codes

| Code | API |
|---|---|
| `order_not_found` | 404 `order_not_found` |
| `line_not_found` | 404 `line_not_found` |
| `order_not_ready` | 409 |
| `preparation_already_started` | 409 |
| `order_not_in_fulfillment` | 409 |
| `already_current_preparer` | 409 |
| `not_current_preparer` | 409 |
| `line_not_open` | 409 |
| `line_already_picked` | 409 |
| `picked_above_quantity` | 400 `invalid_input`, `fields.pickedQuantity = above_quantity` |
| `reason_required` | 400 `invalid_input`, `fields.reason = required` |

The unique indexes `picking_records_one_picked` and `stock_discrepancies_one_open`, if ever hit,
surface as unique violations and map to 409 `line_already_picked` and `line_not_open`.
