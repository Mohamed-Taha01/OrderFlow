# Research: Shipping and Customer Tracking

Decisions for `specs/010-shipping-tracking`. Each builds on the shapes weeks 7–9 settled
(`specs/007-order-confirmation`, `specs/008-ready-list-picking`, `specs/009-fulfillment-close`
research.md) and on decision E-21 in plan.md §24.

## R1. Three new public functions and two changed ones, in the week-7 shape

**Decision**: Shipping is decided in PL/pgSQL functions run as `orderflow_app` under RLS
(`SECURITY INVOKER`), each locking the order first through week 7's `order_for_action`:

| Function | New or changed | Called by |
|---|---|---|
| `hand_over_shipment` | new | `POST /api/admin/shipments/orders/:orderId` |
| `set_shipment_status` | new | `POST /api/admin/shipments/:id/status` |
| `cancel_line` | new | `POST /api/admin/orders/:id/lines/:lineId/cancel` |
| `cancel_order_steps` | `CREATE OR REPLACE` | `cancel_order` (week 7), `cancel_line`, `cancel_held_line` |
| `cancel_held_line` | `CREATE OR REPLACE` | week 9's fulfillment cancel route |

Two internal functions: `cancel_line_steps` (one unshipped line, its reservation, its case) and
`settle_order` (the order status after a line or shipment change, R6).

**Rationale**: plan.md §6 says every order, line, and shipment transition runs in a database
function. Weeks 7–9 did so; one shape keeps one lock order and one refusal mechanism
(`raise_refusal`, a check violation named after its code).

**Alternatives considered**: a service transaction in Prisma (E-14 style). Rejected: E-14 covers
creation, not transitions, and the handover is the stock-critical step of the whole product.

## R2. Handover is one function; the scenario helpers split it

**Decision**: `hand_over_shipment(order, actor, courier, tracking, lines jsonb, agreement_note,
expected_updated_at)` creates the shipment with status `HandedOver` and does every §7.8 step in
one call (E-21). In `test/db/support/operations.ts`:

- `createShipment(client, actor, orderId, { lines, customerAgreementNote })` calls
  `hand_over_shipment` with the courier `'Scenario courier'` and no tracking number, and returns
  the shipment id;
- `handOver(client, actor, shipmentId)` checks that the shipment exists and is `HandedOver`, and
  throws otherwise;
- `setShipmentStatus` calls `set_shipment_status`.

**Rationale**: the week-1 shipment row requires `handed_over_by` and defaults its status to
`HandedOver`; §6.3 has no earlier state. Scenarios 8 and 9 read balances only after `handOver`,
so their expectations hold unchanged (E-06). The helpers' signatures were never part of the
contract; their bodies are.

**Alternatives considered**: a draft shipment with a nullable handover. Rejected: it adds a
"label created" state that §6.3 and §5.2 exclude.

## R3. Order of the handover steps and locks

**Decision**, inside `hand_over_shipment`:

1. `order_for_action(order, expected_updated_at)`: lock the order row. Every action of weeks 7–10
   on an order serialises here, so two handovers of the same line cannot both pass the checks
   (FR-007).
2. Validate the order, the courier, and each requested line (R4). Compute the lines left behind
   and require or refuse the agreement note (R5).
3. Lock the `inventory` rows of the shipped variants `ORDER BY variant_id FOR UPDATE`, the order
   `reserve_order_steps` and `cancel_order_steps` use, so no deadlock with a confirmation or a
   cancellation (week 7 fix `20261219130000`).
4. Insert the shipment, then its items.
5. Consume each line's `Active` reservation (`status = 'Consumed'`, `released_at = now()`); the
   week-7 trigger lowers reserved. A history row per reservation.
6. Insert one `ShipmentIssue` movement per line (`quantity = -line.quantity`, reason
   `'Shipment'`, `reference_type = 'Shipment'`, `reference_id = shipment.id`); the week-3 trigger
   lowers physical. Reserved is lowered first, as the week-3 and week-7 comments require, so
   `physical >= reserved` holds at every statement.
7. `move_line(… 'Shipped')` per line; a `Shipment` history row (`NULL → HandedOver`).
8. `settle_order` (R6); `orders.updated_at = now()`.

A missing active reservation on an `Open` line (it cannot happen after `Ready`, but the function
does not assume it) is refused as `reservation_missing` and nothing is written.

## R4. Which lines may ship

**Decision**: each requested line must belong to the order (`line_not_found`), appear once
(`shipment_lines_invalid`), be `Open` (`line_not_open`), reviewed (`line_not_reviewed`), packed
(`line_not_packed`), and request exactly its quantity (`shipment_quantity_mismatch`). An empty
list is `shipment_lines_invalid`. The order must be `InFulfillment` (`order_not_in_fulfillment`).

The database also guards the one-line-one-shipment rule on its own: the existing non-unique index
`shipment_items (store_id, order_item_id)` becomes unique (`@@unique` in Prisma, E-21), and a
trigger refuses a shipment item whose quantity differs from its line's quantity. `orderflow_app`
loses UPDATE on `shipment_items`: an item never changes.

**Rationale**: E-21; week 9's `pack_line` already refuses a held or unreviewed line, so a packed
`Open` line is the only kind that can be ready.

## R5. The customer agreement

**Decision**: "left behind" = lines of the order that are `Open` or `Held` and not in this
shipment. When that set is not empty, a non-blank note is required (`agreement_required`), stored
with the actor and `now()` in `customer_agreed_by/at` and `customer_agreement_note` (the week-1
CHECK keeps the three together). When it is empty, a note is refused
(`agreement_not_needed`), so the stored agreement always means "something stayed behind".

**Rationale**: §7.7. A note silently dropped would mislead the staff member who typed it.

**Note**: a held line already resolved "partial shipment" in week 9 carries its own agreement on
the case. The shipment still asks for one: the case speaks for one line, the shipment for the
whole dispatch. The screen pre-fills the note from the case when one exists (R14).

## R6. `settle_order`: one rule for the order after lines or shipments change

**Decision**: called with the locked order after any line or shipment change, except when the
order is `Cancelled` (it never moves again):

- if any line is `Open` or `Held`: no change;
- else if no line is `Shipped`: no change here (the callers route this case to
  `cancel_order_steps`, which cancels the order);
- else if every shipment of the order is `Delivered`: move to `Delivered`;
- else: move to `OutForDelivery` (if not already).

Each move writes an `Order` history row with the actor.

**Rationale**: §6.1 states `OutForDelivery` and `Delivered` as conditions on lines and shipments,
not as events. One function used by handover, delivery, and line cancellation keeps them from
drifting (FR-003, FR-012, FR-016). It covers the corner where the last line is cancelled after
every shipment was already delivered: the order goes straight to `Delivered`.

## R7. Delivery and failure

**Decision**: `set_shipment_status(shipment, actor, status)`:

1. Read the shipment under RLS (`shipment_not_found`), then lock its order with
   `order_for_action`.
2. Allowed moves: `HandedOver → Delivered`, `HandedOver → Failed`, `Failed → Delivered`. Anything
   else is `shipment_status_not_allowed` (a repeat included).
3. Update `status`, `status_updated_by`, `status_updated_at`; a `Shipment` history row.
4. If the order is `Cancelled`, stop. Otherwise `settle_order`.

No stock is touched (FR-011). A trigger `shipments_record_rules` also guards the table:

- only `status`, `status_updated_by`, `status_updated_at`, and `cancellation_requested` may
  change;
- `status` follows the three moves above;
- `cancellation_requested` only goes from false to true;
- `status_updated_by/at` are set together, and set whenever status is not `HandedOver`.

**Rationale**: constitution IV (a handover record is evidence) and §6.3. A cancelled order's
shipment may still be updated for the record (spec US4 scenario 4).

## R8. Cancellation until delivery

**Decision**: `cancel_order_steps` is replaced:

- refused with `order_delivered` when the order is `Delivered` or any of its shipments is
  `Delivered` (FR-014, clarification 4);
- the old `order_handed_over` refusal goes;
- after the week-7 steps (lock stock in variant order, release `Active` reservations, cancel
  `Open` and `Held` lines, set the order `Cancelled` with its disposition), it marks every
  shipment of the order that is not `Delivered` with `cancellation_requested = true` and writes a
  `Shipment` history row (`field = 'cancellation_requested'`, `false → true`);
- `Shipped` lines and `Consumed` reservations are untouched; no movement is written.

The deposit-disposition rules stay as week 7 wrote them. `orders.updated_at` changes as before.

**Rationale**: §8 and scenario 9. The old refusal was the week-7 placeholder for exactly this.

## R9. Line cancellation for any unshipped line

**Decision**: `cancel_line(line, actor, reason, disposition, disposition_note)`, under
`orders.cancel` alone (clarification 5):

- the order must be `Ready` or `InFulfillment` (`line_cancel_not_allowed`): before `Ready`, week
  6's "remove a line" applies; from `OutForDelivery` on, no line is left to cancel;
- the line must be `Open` or `Held` (`line_not_open`);
- a reason is required (`reason_required`);
- if it is the last `Open` or `Held` line and no line is `Shipped`: `cancel_order_steps`, with the
  disposition rules of week 7;
- otherwise a disposition is refused (`disposition_not_allowed`), and `cancel_line_steps` runs:
  lock the variant's stock row, release the active reservation once with its history row,
  resolve an open case as `LineCancelled`, `move_line(… 'Cancelled')`, then `settle_order`.

`cancel_held_line` (week 9) is replaced to call the same `cancel_line_steps` and `settle_order`,
so a held line cancelled from the discrepancy panel after a partial shipment moves the order to
`OutForDelivery` instead of failing in `cancel_order_steps`. Its own checks and permission pair
stay.

**Rationale**: §8 "cancelling one line releases only that line's quantity"; one path for both
routes.

## R10. Module placement

**Decision**: a new `shipments` module (plan.md §18, AGENTS.md), owning `shipments` and
`shipment_items`:

- `shipments.admin.controller.ts`: shipping view, handover, status update, courier suggestions;
- `tracking.public.controller.ts`: the storefront lookup;
- `shipments.service.ts`, `tracking.service.ts`, `shipments.errors.ts`.

It reads orders through `OrderRegisterService` (exported by `orders`), like `fulfillment`. Line
cancellation stays in `orders` (`OrderConfirmationService`, next to order cancellation), because
it is an order action under `orders.cancel`. The order detail reads shipments with a query of its
own in `OrderRegisterService` as it already does for `shipments` (status and date), widened to the
courier record; `orders` does not import `shipments`, so there is no module cycle.

Two dependencies came out of implementation:

- `shipments` imports `fulfillment` for one read. The shipping page pre-fills the agreement note
  from a week-9 partial-shipment case, and `stock_discrepancies` belongs to `fulfillment`, so
  `FulfillmentService.partialAgreementNotes(tx, storeId, lineIds)` is exported for it.
  `fulfillment` does not import `shipments`, so there is no cycle.
- The in-preparation list query in `FulfillmentService.inProgressList` reads
  `shipments.status` in its SQL, so the badge shows `partially_shipped` after a partial handover.
  This is a deliberate exception to "a module reaches another through its service": the query is
  one aggregated SQL statement that already reads `orders` and `order_items` this way (week 8),
  and splitting out one column per order would mean a second round trip for each page. The read
  is select-only, and RLS scopes it to the store.

**Alternatives considered**: tracking in `orders.public.controller.ts`. Rejected: it would make
`orders` read `shipment_items` for the shipped lists, and the week's title puts tracking with
shipping.

## R11. Tracking lookup: POST, one answer for every miss

**Decision**: `POST /api/public/stores/:slug/tracking` with `{ orderNumber, phone }`:

- the body carries the phone so it never appears in a URL, an access log, or the browser history
  (constitution VII);
- the order number is trimmed and upper-cased; the phone goes through the shared `+20` schema
  (an invalid phone is the same 404, not a 400 that would confirm the number);
- inside `withTenant(store)`, the order is read by `(store_id, order_number)` and its
  `customer_phone` compared; a miss, another store's number, or a wrong phone all answer
  `404 order_not_found` with the same body;
- `Cache-Control: no-store`.

A `Draft` order is found like any other (label "قيد التأكيد").

## R12. Tracking limits

**Decision**: two named limits in `common/throttle/throttled.decorator.ts`, with a new
`@TrackingThrottled()`:

- `tracking`: 10 lookups a minute per client address;
- `trackingNumber`: 20 lookups per 15 minutes per normalised order number, whatever the address
  (`getTracker` reads the body, as the `email` limit does).

Over the limit: 429 `too_many_requests`, shown in Arabic as "حاولت كثيراً، حاول مرة أخرى بعد قليل".

**Rationale**: the per-number limit stops a phone search on a known number from many addresses:
at 20 per 15 minutes, the space of Egyptian mobile numbers is out of reach. It counts every
lookup, not only failures, because the throttler cannot see the outcome; 20 leaves room for a
customer who opens the page several times. An earlier draft of the spec limited failed lookups
only; the spec now states these two limits (Assumptions § Tracking limits). In memory, as the other limits: one API instance in the pilot.

## R13. What tracking answers

**Decision**: `TrackingView` (contracts/shared.md):

- `label` from the shared `customerLabel`;
- order number, created date;
- the order's money as stored: total, deposit amount when requested, balance due;
- governorate, and the phone masked by a shared `maskPhone` (`+20 10•• ••• 678`);
- `preparing`: lines `Open` or `Held`, with name, size, color, quantity, and unit price, no
  status;
- `shipments`: one entry per shipment, with courier, tracking number, and its lines; no status
  (a failure stays on staff screens, §6.6);
- cancelled lines are left out of `preparing`, and a cancelled order lists its shipped lines if
  any.

Nothing else from the order is read into the answer, so no staff name, note, area, street, or
landmark can leak.

## R14. Admin screens

**Decision**:

- **Shipping page** `admin/shipments/orders/:id` (feature `features/admin/shipments/`):
  - ready lines (packed, `Open`) with checkboxes, all ticked by default;
  - lines staying behind with their status;
  - courier input with a datalist from `GET /admin/shipments/couriers` (distinct names this store
    used, most recent first, at most 20);
  - optional tracking number;
  - an agreement note shown only when something stays behind, pre-filled from a week-9
    partial-shipment case;
  - below, each shipment's courier record, with "Delivered" and "Failed" buttons for
    `shipping.update`, and the "cancellation requested" mark.
- **Order detail**:
  - shipments get their courier record and a link to the shipping page;
  - "Cancel" stays offered until delivery (`orderActions`);
  - each unshipped line on a `Ready` or `InFulfillment` order gets "Cancel line" for
    `orders.cancel`;
  - the timeline shows the new events.
- **Lists**: the in-progress list gains a `toShip` count. The order list's status filter
  already lists every status. Badges come from the existing `staffBadge`.
- **Navigation**: the preparation page links to the shipping page when the order has packed lines.

## R15. History rows

| Action | Subject | field | old → new |
|---|---|---|---|
| Handover | Shipment | status | `NULL → HandedOver` |
| Handover | Reservation | status | `Active → Consumed` |
| Handover | Line | status | `Open → Shipped` |
| Settle | Order | status | `InFulfillment → OutForDelivery`, `OutForDelivery → Delivered`, `InFulfillment → Delivered` |
| Status update | Shipment | status | `HandedOver → Delivered/Failed`, `Failed → Delivered` |
| Cancel after handover | Shipment | cancellation_requested | `false → true` |
| Line cancel | Reservation, Line | status | as week 9 |

The timeline maps them to `handed_over`, `line_shipped`, `shipment_delivered`, `shipment_failed`,
`cancellation_requested`, and the existing `status_changed` (a line cancellation, as weeks 7 and 9) and
`released`. A consumed reservation has no entry of its own: `line_shipped` tells it.

## R16. Refusal codes and HTTP answers

| Code | HTTP |
|---|---|
| `order_not_found`, `line_not_found`, `shipment_not_found` | 404 |
| `courier_required`, `shipment_lines_invalid`, `shipment_quantity_mismatch`, `agreement_required`, `agreement_not_needed`, `reason_required` | 400 `invalid_input` with the field |
| `order_not_in_fulfillment`, `line_not_open`, `line_not_reviewed`, `line_not_packed`, `reservation_missing`, `shipment_status_not_allowed`, `order_delivered`, `line_cancel_not_allowed`, `order_already_cancelled`, `disposition_required`, `disposition_not_allowed`, `order_stale` | 409 |
| unique `shipment_items_store_id_order_item_id_key` | 409 `line_not_open` (a concurrent handover won) |
| trigger `shipments_record_rules` | 409 `shipment_status_not_allowed` |

## R17. Tests

- **`test:db`**:
  - scenarios 8 and 9: `.skip` removed, helpers wired (R2);
  - new `shipping-rules.db-spec.ts`: refusals, agreement, quantity, unique line, trigger moves,
    `settle_order` corners (last line cancelled after delivery), cancel with a delivered
    shipment refused, a concurrent handover of one line;
  - `scenario-05` stays green with the replaced `cancel_order_steps`;
  - `append-only.db-spec.ts` extended to `shipment_items` UPDATE;
  - `row-level-security.db-spec.ts` unchanged (no new table).
- **Jest unit**: `shipments.errors.spec.ts`; the throttle tracker for `trackingNumber`.
- **API e2e as `orderflow_api`**: new `shipments.e2e-spec.ts` (routes, 403 with denial rows,
  409 codes) and `tracking.e2e-spec.ts` (match, three identical misses, 429). Extend
  `scenario-12-tenant-isolation.e2e-spec.ts` to shipments.
- **Vitest**:
  - shared: the four schemas, `maskPhone`, `orderActions` after handover, `lineCancellable`;
  - frontend: the shipping page (agreement shown only when lines stay behind, buttons per
    permission), the tracking page (two lists, Arabic not-found, RTL), the order-detail line
    cancel.
- **Playwright**: `e2e/shipping-and-tracking.spec.ts`: pack, partial handover, the customer
  sees two lists, delivery, then cancel refused.
