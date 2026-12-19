# Database Contract: Shipping

Functions in the `shipping` migration (data-model.md). Each runs as `orderflow_app` under the
caller's `app.store_id` (`withTenant`), `SECURITY INVOKER`, so RLS confines every row and a
foreign id is "not found". A refusal is `RAISE … USING ERRCODE = 'check_violation', CONSTRAINT =
'<code>'` through week 9's `raise_refusal`; the API maps codes in research.md R16. Every write
of a call commits together or not at all.

## Public

### `hand_over_shipment(p_order_id uuid, p_actor uuid, p_courier text, p_tracking_number text, p_lines jsonb, p_agreement_note text, p_expected_updated_at timestamptz) → jsonb`

`p_lines`: `[{ "orderItemId": uuid, "quantity": int }, …]`.

1. `o := order_for_action(p_order_id, p_expected_updated_at)` → `order_not_found`, `order_stale`.
2. `o.order_status <> 'InFulfillment'` → `order_not_in_fulfillment`.
3. `btrim(p_courier)` empty or null → `courier_required`.
4. `p_lines` empty, not an array, or a line id twice → `shipment_lines_invalid`.
5. For each requested line, read it with `store_id = o.store_id AND order_id = o.id`:
   - missing → `line_not_found`;
   - `line_status <> 'Open'` → `line_not_open`;
   - `reviewed_at IS NULL` → `line_not_reviewed`;
   - `packed_at IS NULL` → `line_not_packed`;
   - requested quantity `<> quantity` → `shipment_quantity_mismatch`.
6. `left_behind` = lines of the order `IN ('Open', 'Held')` not requested.
   - `left_behind > 0` and `btrim(p_agreement_note)` empty → `agreement_required`;
   - `left_behind = 0` and a non-blank note → `agreement_not_needed`.
7. Lock `inventory` rows of the requested variants (default warehouse) `ORDER BY variant_id FOR
   UPDATE`.
8. Insert `shipments` (`shipping_company = btrim(p_courier)`, `tracking_number =
   NULLIF(btrim(p_tracking_number), '')`, `status = 'HandedOver'`, `handed_over_by = p_actor`,
   agreement fields when step 6 required them).
9. Insert one `shipment_items` row per line.
10. Per line, `UPDATE inventory_reservations SET status = 'Consumed', released_at = now() WHERE
    order_item_id = line AND status = 'Active' RETURNING id`; none → `reservation_missing`.
    History `Reservation`, `Active → Consumed`.
11. Per line, insert a `ShipmentIssue` movement (`-quantity`, `'Shipment'`, `'Shipment'`,
    shipment id, actor).
12. Per line, `move_line(line, p_actor, 'Shipped', NULL)`.
13. History `Shipment`, `status`, `NULL → HandedOver`.
14. `settle_order(o.id, p_actor)`; `UPDATE orders SET updated_at = now()`.
15. Return `{ "outcome": "handed_over", "shipmentId": …, "orderStatus": … }`.

### `set_shipment_status(p_shipment_id uuid, p_actor uuid, p_status shipment_status, p_expected_updated_at timestamptz) → jsonb`

1. Read the shipment → `shipment_not_found`. `o := order_for_action(s.order_id,
   p_expected_updated_at)`. Re-read the shipment.
2. `(s.status, p_status)` not in `(HandedOver, Delivered)`, `(HandedOver, Failed)`, `(Failed,
   Delivered)` → `shipment_status_not_allowed`.
3. Update `status`, `status_updated_by = p_actor`, `status_updated_at = now()`. History
   `Shipment`, `status`, old → new.
4. If `o.order_status <> 'Cancelled'`: `settle_order(o.id, p_actor)`.
5. `UPDATE orders SET updated_at = now()`. Return `{ "outcome": "delivered" | "failed",
   "orderStatus": … }`.

No stock row is read or written.

### `cancel_line(p_order_item_id uuid, p_actor uuid, p_reason text, p_disposition deposit_disposition, p_disposition_note text) → jsonb`

1. `l := line_for_action(p_order_item_id)` (locks the order) → `line_not_found`.
2. Order not `Ready` or `InFulfillment` → `line_cancel_not_allowed`.
3. `l.line_status NOT IN ('Open', 'Held')` → `line_not_open`.
4. `btrim(p_reason)` empty → `reason_required`.
5. If `other_active_lines(l) = 0` and no line of the order is `Shipped`:
   `cancel_order_steps(o, p_actor, p_reason, p_disposition, p_disposition_note)` (its disposition
   rules apply); close an open case as `LineCancelled`; outcome `order_cancelled`.
6. Else: a disposition → `disposition_not_allowed`; `cancel_line_steps(l, p_actor, p_reason)`;
   `settle_order(o.id, p_actor)`; outcome `line_cancelled`.
7. `UPDATE orders SET updated_at = now()`. Return `{ "outcome": …, "orderStatus": … }`.

### `cancel_order_steps` (replaced)

Same signature and week-7 steps, with these changes:

- `o.order_status = 'Delivered'` or a `Delivered` shipment exists → `order_delivered` (replaces
  `order_handed_over`);
- after the order row is set `Cancelled`: `UPDATE shipments SET cancellation_requested = true
  WHERE order_id = o.id AND status <> 'Delivered' AND NOT cancellation_requested RETURNING id`,
  with a history row each (`Shipment`, `cancellation_requested`, `false → true`, reason).

`Shipped` lines, `Consumed` reservations, and stock are untouched.

### `cancel_held_line` (replaced)

Unchanged checks and the cancelled-order branch. The last-line test becomes "no other `Open` or
`Held` line **and** no `Shipped` line" before calling `cancel_order_steps`; otherwise it runs
`cancel_line_steps` and `settle_order`.

## Internal

### `cancel_line_steps(p_line order_items, p_actor uuid, p_reason text) → void`

Lock the line's variant stock row `FOR UPDATE`; release its `Active` reservation once with a
`Reservation` history row (reason); resolve an open case as `LineCancelled`; `move_line(…,
'Cancelled', p_reason)`.

### `settle_order(p_order_id uuid, p_actor uuid) → void`

Takes the order's id, so a caller holding a stale `orders` record cannot pass it. Re-reads the
order. Does nothing when it is `Cancelled`, when an `Open` or `Held` line remains, or
when no line is `Shipped`. Otherwise the target is `Delivered` if every shipment of the order is
`Delivered`, else `OutForDelivery`; when the target differs from the current status, update it
and write an `Order` history row.

### `order_has_shipped_line(p_store_id uuid, p_order_id uuid) → boolean`

Whether any line of the order is `Shipped`. Used by `cancel_line` and `cancel_held_line` to tell
"the last line cancels the order" from "the last line settles a partly shipped order".

## Refusal codes (new this week)

`courier_required`, `shipment_lines_invalid`, `shipment_quantity_mismatch`, `line_not_packed`,
`agreement_required`, `agreement_not_needed`, `reservation_missing`, `shipment_not_found`,
`shipment_status_not_allowed`, `order_delivered`, `line_cancel_not_allowed`, `reason_required`
(reused name). Trigger names that a concurrent writer may reach: `shipments_record_rules`,
`shipment_items_line_quantity`; unique index `shipment_items_store_id_order_item_id_key`.
