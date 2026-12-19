# Feature Specification: Shipping and Customer Tracking

**Feature Branch**: `010-shipping-tracking`

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description: "Week 10 of plan.md §18 — 'Shipping as the customer sees it': partial shipment (plan.md §7.7), courier handover with the physical deduction in one transaction (§7.8, §13.5), shipment Delivered or Failed with source and time (§6.3), customer tracking by public order number plus +20 phone with rate limiting and the Arabic labels of §6.6, including the partial-shipment label with both lists and the tracking number when recorded (§12.5), and cancellation until delivery (§8). Closes acceptance scenarios 8 and 9 (plan.md §17): wire test/db/support/operations.ts helpers to the real operations and remove .skip without changing expectations (decision E-06)."

**Source of truth**: plan.md §6.1 (order status: `OutForDelivery`, `Delivered`, `Cancelled`), §6.2 (line status `Shipped`), §6.3 (shipment status), §6.4 (collection is not changed by delivery), §6.6 (customer labels), §7.7 (partial shipment), §7.8 (courier handover), §8 (cancellation until delivery), §9 (physical quantity decreases only at handover), §10 (`shipping.handover`, `shipping.update`, `orders.cancel`), §12.5 (tracking), §13.5 (shipping in the MVP), §14 (shipment, shipment item, stock movement, status history), §15, §17 (scenarios 8, 9, 12), §18 week 10, §21, §24 (E-05, E-06, E-08, E-09, E-18, E-20, E-21). Earlier weeks: `specs/001-data-model` (shipment tables, `ShipmentIssue` movement, customer-label rule in the shared package), `specs/004-storefront` (store resolved from the slug, request limits), `specs/005-storefront-checkout` (public order number shown at checkout), `specs/007-order-confirmation` (reservation release and order cancellation), `specs/009-fulfillment-close` (review, packing, line cancellation, "partial shipment" case resolution).

## Clarifications

### Session 2026-12-19

- Q: Does a line always ship whole, or can one line's quantity be split across shipments? → A: A line ships whole: shipped quantity equals the line quantity, no split. Packing is recorded on the whole line (week 9) and a line has one status; a short quantity goes through the discrepancy path. Recorded as decision E-21 in plan.md §24, narrowing §7.7's "shipped quantity cannot exceed packed quantity not already shipped".
- Q: How is "a list the store maintains" (§13.5) built this week? → A: Free text with suggestions taken from courier names this store used on earlier shipments. No courier table and no settings screen; a managed list can come later if the merchant needs it. Recorded in decision E-21.
- Q: What does the tracking page show once the number and phone match? → A: The customer label; the lines (name, size, color, quantity, unit price); the total, the deposit, and the balance due as stored; per shipment, the courier and the tracking number when recorded; the governorate only from the address (no area, street, or landmark); and the phone masked so only the mobile network code and the last three digits show (`+20 10•• ••• 678`).
- Q: When one shipment is already `Delivered` and a line is still being prepared, what does cancelling the order do? → A: Whole-order cancellation is refused once any shipment of the order is `Delivered`. The remaining lines are cancelled one by one (line cancellation, FR-016), so the order moves to `OutForDelivery`, and to `Delivered` when every shipment is delivered. Recorded in decision E-21.
- Q: Can a member with `orders.cancel` cancel a single `Open` (not held) line after `Ready`, or only `Held` lines as built in week 9? → A: Yes. Any unshipped line, `Open` or `Held`, can be cancelled on its own under `orders.cancel` alone, with a reason: its active reservation is released once, and the order then follows the usual rules (`Cancelled` when nothing shipped and every line is cancelled; otherwise `OutForDelivery`, or `Delivered` when every shipment is delivered). Week 9's case-resolution path (`inventory.resolve_discrepancy` with `orders.cancel`) stays as it is. Recorded in decision E-21.

## User Scenarios & Testing *(mandatory)*

This week's users are the shipping staff who hand parcels to the courier, the owner who cancels
when a customer changes their mind, and the customer who wants to know where the order is.

Week 9 ended with lines reviewed and packed, and short lines either back to work, cancelled, or
held with the customer's agreement to receive the rest later. Nothing has left the store yet, and
physical stock has never decreased. This week the goods leave: physical stock falls exactly once,
at handover, and only for what left. Nothing that happens afterwards (failure, cancellation, late
delivery) moves stock again. The customer can look the order up and see the same story.

### User Story 1 - Staff hand a shipment to the courier (Priority: P1)

A member with `shipping.handover` opens an order in preparation and sees which lines are packed and
not yet shipped. They choose the lines and quantities that leave now, pick the courier (typed, or
chosen from the couriers the store has used before), enter a tracking number if the courier gave
one, and record the handover. If any line that is not cancelled stays behind, they also record that
the customer agreed, with a short note. In one step the stock leaves the books: physical and
reserved quantities fall by what left, the reservation is consumed, a shipment-issue movement is
written, and the lines become `Shipped`. When no `Open` or `Held` line remains, the order becomes
`OutForDelivery`.

**Why this priority**: This is the only moment physical stock decreases (plan.md §9). Scenario 8,
and the first half of scenario 9, depend on it.

**Independent Test**: An order with two lines, one packed (quantity 2) and one still `Open`
(quantity 1), on variants with 5 each. Hand over the packed line with an agreement note: the
shipped variant shows physical 3, reserved 0, available 3; the other shows physical 5, reserved 1,
available 4. The shipped line's reservation is `Consumed` with a history row, a `ShipmentIssue`
movement of −2 exists, lines are `Shipped` and `Open`, and the order stays `InFulfillment`.

**Acceptance Scenarios**:

1. **Given** an `InFulfillment` order whose every non-cancelled line is reviewed and packed, **When** a member with `shipping.handover` hands over all of them with a courier name, **Then** in one step: a shipment is recorded with status `HandedOver`, the courier, the optional tracking number, the member, and the time; each included line is linked with its quantity; for each line, physical and reserved quantities fall by that quantity, the line's active reservation becomes `Consumed` with a status-history row, a `ShipmentIssue` stock movement is written with the negative quantity and a reference to the shipment, and the line moves `Open` → `Shipped` with a status-history row; the order moves `InFulfillment` → `OutForDelivery` with a status-history row. No customer agreement is required; an agreement note sent with such a shipment is refused and nothing is written (FR-005).
2. **Given** an order where at least one non-cancelled line is not in the shipment (still `Open`, or `Held`), **When** the member hands over the packed lines with a customer agreement note, **Then** the shipment stores the agreement note, the member who recorded it, and the time; only the included lines change; the lines left behind keep their status and their active reservations; the order stays `InFulfillment` (scenario 8).
3. **Given** the same order, **When** the member hands over without an agreement note, **Then** it is refused and nothing is written (plan.md §7.7).
4. **Given** a line that is not yet reviewed, or reviewed but not packed, or `Held`, or `Cancelled`, or already `Shipped`, **When** it is included in a shipment, **Then** the whole handover is refused and nothing is written (plan.md §7.7, §6.2).
5. **Given** a packed line, **When** the shipment lists a quantity other than that line's quantity (zero, less, or more), **Then** the handover is refused. A line leaves whole: shipped quantity equals the line quantity (Clarifications, E-21).
6. **Given** an order that is not `InFulfillment` (for example `Ready`, `OutForDelivery`, `Delivered`, or `Cancelled`), **When** a handover is attempted, **Then** it is refused.
7. **Given** a member without `shipping.handover`, **When** they attempt a handover, **Then** it is refused and the denial is logged.
8. **Given** a shipment without a courier name, or with lines from another order, **When** it is submitted, **Then** it is refused.
9. **Given** an order where one shipment already left and the remaining lines are now packed, **When** a second shipment hands them over, **Then** it needs no agreement note (nothing non-cancelled stays behind), and the order moves to `OutForDelivery` (plan.md §7.7).
10. **Given** a handover that fails part-way (for example a stock constraint), **When** it is refused, **Then** no shipment, movement, reservation change, line change, or order change survives.

---

### User Story 2 - Staff see the courier record (Priority: P1)

After the handover, staff open the shipment and see what the courier needs: recipient name, phone
in `+20` form, governorate, area, street, landmark when present, and the lines on this shipment with
their quantities, plus the courier, the tracking number, who handed it over, and when. Staff can
copy or print the page from the browser; no waybill document is generated.

**Why this priority**: The courier record is what physically leaves with the parcel (plan.md §7.8,
§13.5). Without it, staff re-type the address by hand.

**Independent Test**: After a handover, the shipment view shows the order's recipient, phone,
address fields, and exactly the lines and quantities that left, not the lines left behind.

**Acceptance Scenarios**:

1. **Given** a handed-over shipment, **When** a member of the store opens the order, **Then** each shipment shows its courier record: recipient name, `+20` phone, governorate, area, street, landmark when present, courier, tracking number when present, handover member and time, status, and its own lines and quantities.
2. **Given** an order with two shipments, **When** staff open it, **Then** each shipment lists only its own lines.
3. **Given** a member of another store, **When** they request this shipment, **Then** it is refused even with the identifiers known (scenario 12).

---

### User Story 3 - Staff record delivery or failure (Priority: P1)

A member with `shipping.update` marks a handed-over shipment `Delivered` or `Failed`, when the
courier reports it. Each update stores the member and the time. A failed shipment can later be
marked `Delivered` if the courier completes delivery. None of these changes moves stock. When every
shipment of an order that has nothing left to ship is `Delivered`, the order becomes `Delivered`.

**Why this priority**: Closes the order cycle (plan.md §6.1, §6.3) and the second half of scenario 9.

**Independent Test**: Hand over a single-line order (stock 3 → 2). Mark the shipment `Failed`:
physical 2, reserved 0. Mark it `Delivered`: physical still 2, the order is `Delivered`, and a
cancel attempt is refused.

**Acceptance Scenarios**:

1. **Given** a `HandedOver` shipment, **When** a member with `shipping.update` marks it `Failed`, **Then** the shipment becomes `Failed` with the member and time and a status-history row; stock does not change; the order status does not change.
2. **Given** a `HandedOver` or `Failed` shipment, **When** the member marks it `Delivered`, **Then** it becomes `Delivered` with the member and time and a status-history row; stock does not change.
3. **Given** an `OutForDelivery` order, **When** its last shipment not yet `Delivered` becomes `Delivered`, **Then** in the same step the order moves to `Delivered` with a status-history row.
4. **Given** an `InFulfillment` order with one delivered shipment and a line still `Open` or `Held`, **When** that shipment is `Delivered`, **Then** the order stays `InFulfillment`; it is `Delivered` only after the remaining lines ship (and their shipments are delivered) or are cancelled.
5. **Given** a `Delivered` shipment, **When** anyone tries to mark it `Failed` or `Delivered` again, **Then** it is refused. `Delivered` is final.
6. **Given** a `Failed` shipment, **When** it is marked `Failed` again, **Then** it is refused and nothing is written.
7. **Given** a member without `shipping.update`, **When** they try to update a shipment, **Then** it is refused and the denial is logged.
8. **Given** a delivered order paid on delivery, **When** it becomes `Delivered`, **Then** its collection status stays `Pending`: delivery does not mark the money collected (plan.md §6.4).

---

### User Story 4 - Cancellation until delivery (Priority: P1)

A member with `orders.cancel` can cancel an order at any point before it is `Delivered`. Before
anything has left, week 7's cancellation applies unchanged. After a shipment has left, cancelling
releases the reservations of lines that have not left, marks every outbound shipment
"cancellation requested", and never puts stock back: goods that come back return through a manual
adjustment after inspection. After `Delivered`, the action is unavailable.

**Why this priority**: Scenario 9. A cancel that restocks goods still with the courier is the
classic way stock goes wrong (plan.md §22).

**Independent Test**: Hand over a single-line order (stock 3 → 2). Cancel it: stock stays physical
2, reserved 0; the shipment is marked cancellation requested; the order is `Cancelled`.

**Acceptance Scenarios**:

1. **Given** an `OutForDelivery` order with a `HandedOver` or `Failed` shipment, **When** a member with `orders.cancel` cancels it with a reason, **Then** in one step the order becomes `Cancelled` with a status-history row; each of its shipments not yet `Delivered` is marked cancellation requested; no stock movement is written and physical and reserved quantities do not change; `Shipped` lines stay `Shipped`.
2. **Given** an `InFulfillment` order with a shipped line and an `Open` or `Held` line still reserved, **When** it is cancelled, **Then** the unshipped lines move to `Cancelled` and their active reservations are released once, each with a history row; the shipped line stays `Shipped`; outbound shipments are marked cancellation requested; the order becomes `Cancelled`.
3. **Given** a `Delivered` order, **When** a cancel is attempted, **Then** it is refused and the order stays `Delivered`; the admin screen does not offer the action.
4. **Given** a cancelled order with a shipment, **When** that shipment is later marked `Failed` or `Delivered`, **Then** the update is recorded with no stock movement, and the order stays `Cancelled`.
5. **Given** an order with a shipped line and one remaining non-cancelled line, **When** a member with `orders.cancel` cancels that last remaining line on its own, whether `Open` or `Held`, **Then** its reservation is released once and the order moves to `OutForDelivery`; if every shipment is already `Delivered`, the order moves on to `Delivered` in the same step (plan.md §8, §6.1).
6. **Given** a member without `orders.cancel`, **When** they try to cancel, **Then** it is refused and the denial is logged.
7. **Given** an `InFulfillment` order with one `Delivered` shipment and a line still `Open` or `Held`, **When** a member cancels the whole order, **Then** it is refused and nothing changes; the screen offers line cancellation for the remaining lines instead, which moves the order to `OutForDelivery` and then `Delivered` (Clarifications).

---

### User Story 5 - The customer tracks the order (Priority: P2)

On the store's storefront, the customer enters the public order number and their phone. If both
match an order of this store, they see the order's label in Arabic (or English when they switch),
its lines, and, once something has shipped, the shipped lines with the courier and tracking number
when recorded. During a partial shipment they see two lists: what was shipped and what is still
being prepared. Too many lookups from one place are slowed down.

**Why this priority**: The customer-facing half of the week's title. It reads data the staff
stories write, so it comes after them.

**Independent Test**: Look up a partially shipped order with its number and the phone written
`01012345678`: the page shows "تم شحن جزء من الطلب", the shipped list with the tracking number,
and the remaining list. With a wrong phone, the page says the order was not found, with no hint
whether the number exists.

**Acceptance Scenarios**:

1. **Given** an order of this store, **When** the customer enters its public number and its phone in any accepted form (`01012345678`, `+20 10 1234 5678`), **Then** the order is found and shown with its customer label from plan.md §6.6.
2. **Given** a wrong phone, a wrong number, or an order of another store, **When** the customer looks it up, **Then** the same "not found" message is shown in each case, in Arabic by default; the page never reveals that a number exists.
3. **Given** a partial shipment (some lines `Shipped`, some `Open` or `Held`), **When** the customer looks it up, **Then** the label is "تم شحن جزء من الطلب" and two lists are shown: shipped lines (with each shipment's courier and tracking number when recorded) and lines still being prepared. Held lines appear in the "still being prepared" list without any mention of a hold or discrepancy (plan.md §6.6).
4. **Given** an `OutForDelivery` order with a `Failed` shipment, **When** the customer looks it up, **Then** the label is "تم الشحن"; failure is not shown to the customer.
5. **Given** an order with a deposit requested and not received, **When** the customer looks it up, **Then** the label is "بانتظار العربون".
6. **Given** a cancelled order, **When** the customer looks it up, **Then** the label is "ملغي". Cancelled lines are not listed as being prepared.
7. **Given** many lookups from one client address, or many lookups against one order number, **When** the limit is passed, **Then** further lookups are refused for a while with an Arabic message to try again later (Assumptions).
8. **Given** the tracking page, **When** it is shown, **Then** it shows the line names, size, color, quantities, and unit prices, the total, deposit, and balance due as stored, the governorate, and the phone masked so only the mobile network code and the last three digits show (`+20 10•• ••• 678`); it never shows internal notes, staff names, the customer agreement note, discrepancies, stock, the area, street, or landmark, or the full phone (Clarifications).
9. **Given** checkout has just succeeded, **When** the customer sees the confirmation, **Then** it links to the tracking page for that order.

---

### User Story 6 - Staff see shipping state at a glance (Priority: P3)

On the order list and order detail, staff see the order's shipping state: badges for `Out for
delivery` and `Delivered`, each shipment with its status and a "cancellation requested" mark, and
which lines left on which shipment. Arabic by default, English on switch, both directions.

**Why this priority**: Useful, but the operations above work without it.

**Independent Test**: Filter the order list to `OutForDelivery`, open one with a failed shipment
and a cancellation request: both marks appear on that shipment.

**Acceptance Scenarios**:

1. **Given** orders in each new state, **When** staff view the list, **Then** each shows its badge from the shared rule, and the list can be filtered by `OutForDelivery` and `Delivered`.
2. **Given** an order, **When** staff open it, **Then** the timeline shows handover, delivery, failure, and cancellation-requested events with member and time.

---

### Edge Cases

- Two members hand over the same packed line at the same time: exactly one succeeds; the other is refused and writes nothing. Physical stock falls once.
- A handover that would drop physical below reserved, or reserved below zero, is refused by the stock rules, and nothing is written.
- A line was packed, then the order was cancelled before handover: the line is `Cancelled` and cannot be shipped.
- The courier list: the name is free text; the screen suggests names this store used before. Leading and trailing spaces are trimmed; an empty name is refused.
- A tracking number is optional; an empty value is stored as none.
- A cancelled order's shipment stays visible to staff with "cancellation requested", and can still be marked `Failed` or `Delivered` for the record, with no stock change.
- A second cancellation of an already `Cancelled` order is refused, and no reservation is released twice.
- An order whose only remaining lines are `Held` after a partial-shipment agreement stays `InFulfillment` until each held line returns to `Open` (and ships) or is cancelled.
- The customer looks up an order whose number is typed in lower case or with spaces: it is matched after trimming and upper-casing.
- The tracking lookup is made on store A's storefront with an order number of store B: "not found".
- A disabled member is rejected on every shipping action.

## Requirements *(mandatory)*

### Functional Requirements

**Handover and partial shipment**

- **FR-001**: The system MUST let a member with `shipping.handover` create a shipment for an `InFulfillment` order and record its courier handover as one action, choosing the included lines, a courier name, and an optional tracking number. A shipment exists only once handed over; there is no "label created" or in-transit state (plan.md §6.3).
- **FR-002**: In one transaction, for each line on the shipment, the system MUST: reduce physical and reserved quantity by the line quantity; mark the line's active reservation `Consumed` with a status-history row; write a `ShipmentIssue` stock movement with the negative quantity, the member, and a reference to the shipment; move the line `Open` → `Shipped` with a status-history row. It MUST store the courier, the tracking number when present, the member, and the time on the shipment, and link each line with its quantity.
- **FR-003**: When no `Open` or `Held` line remains after the handover, the system MUST move the order `InFulfillment` → `OutForDelivery` in the same transaction with a status-history row.
- **FR-004**: The system MUST refuse a shipment that includes a line that is not `Open`, not reviewed, or not packed, or whose shipped quantity differs from the line quantity, or that belongs to another order.
- **FR-005**: When at least one non-cancelled line of the order is not on the shipment and not already shipped, the system MUST require a customer agreement note and store it on the shipment with the member and the time. Otherwise no agreement is required, and a note sent anyway MUST be refused, so a stored agreement always means something stayed behind.
- **FR-006**: Lines outside the shipment MUST keep their status and their active reservations.
- **FR-007**: Concurrent handovers of the same line MUST result in at most one shipment of it, and physical stock MUST decrease once.
- **FR-008**: The courier name MUST be required and trimmed. The admin screen MUST suggest courier names this store has used on earlier shipments; no courier table and no courier settings screen are built (Clarifications).

**Courier record**

- **FR-009**: Each shipment MUST show staff its courier record: recipient name, `+20` phone, governorate, area, street, landmark when present, courier, tracking number when present, handover member and time, status, cancellation-requested mark, and its own lines with quantities and variant snapshots.

**Delivery and failure**

- **FR-010**: A member with `shipping.update` MUST be able to move a shipment `HandedOver` → `Delivered`, `HandedOver` → `Failed`, or `Failed` → `Delivered`. Each change stores the member and the time and writes a status-history row. `Delivered` is final.
- **FR-011**: No shipment status change MUST write a stock movement or change physical or reserved quantity.
- **FR-012**: When an `OutForDelivery` order's shipments are all `Delivered`, the system MUST move the order to `Delivered` in the same transaction with a status-history row. A `Cancelled` order stays `Cancelled` whatever happens to its shipments.
- **FR-013**: Delivery MUST NOT change the order's collection status.

**Cancellation until delivery**

- **FR-014**: A member with `orders.cancel` MUST be able to cancel an order in any status before `Delivered`. After `Delivered`, or once any shipment of the order is `Delivered`, whole-order cancellation MUST be refused and the action not offered; remaining lines are then cancelled through line cancellation (FR-016).
- **FR-015**: Cancelling an order with shipments MUST, in one transaction: move every `Open` or `Held` line to `Cancelled` and release its active reservation once, with history rows; leave `Shipped` lines and their consumed reservations unchanged; mark every shipment not yet `Delivered` as cancellation requested, with a history row; move the order to `Cancelled` with a status-history row; and write no stock movement.
- **FR-016**: A member with `orders.cancel` MUST be able to cancel a single unshipped line (`Open` or `Held`) of a `Ready` or `InFulfillment` order with a reason: the line moves to `Cancelled` and its active reservation is released once, each with a history row. When it was the last non-cancelled, non-shipped line: if nothing shipped, the order becomes `Cancelled`; otherwise it moves to `OutForDelivery`, and on to `Delivered` when every shipment is already `Delivered` (Clarifications).
- **FR-017**: A second cancellation MUST be refused and MUST NOT release any reservation again.

**Customer tracking**

- **FR-018**: The storefront MUST offer an order lookup by public order number and phone. The phone is normalized with the shared `+20` rule; the number is trimmed and upper-cased. A match requires both to belong to the same order of the store resolved from the storefront address.
- **FR-019**: A failed lookup MUST return one generic "not found" answer, in Arabic by default, whether the number does not exist, belongs to another store, or the phone does not match.
- **FR-020**: Lookups MUST be rate-limited per client address and per order number; a refused lookup shows an Arabic "try again later" message.
- **FR-021**: A found order MUST show the customer label computed by the shared rule from plan.md §6.6, the order number, the lines with snapshots (name, size, color, unit price) and quantities, the stored total, deposit, and balance due, the governorate, and the phone masked so only the mobile network code and the last three digits show (`+20 10•• ••• 678`). When some lines are `Shipped` and some are `Open` or `Held`, it MUST show two lists: shipped lines grouped by shipment with courier and tracking number when recorded, and lines still being prepared. Cancelled lines are not in the "being prepared" list.
- **FR-022**: The tracking answer MUST NOT include staff names, internal notes, the agreement note, holds, discrepancies, failed-shipment status, stock, the area, street, or landmark, or the unmasked phone.
- **FR-023**: The tracking page MUST be Arabic RTL by default and English LTR on switch, and the checkout confirmation MUST link to it.

**Common rules**

- **FR-024**: Every operation above MUST run in one transaction scoped to the caller's store, write its status-history rows, and be refused for members without the named permission, with the denial logged. A disabled member MUST be refused.
- **FR-025**: The staff order list MUST show the shipping badges (`out_for_delivery`, `delivered`, `partially_shipped`, `delivery_failed`). The order detail MUST show the same badge, each shipment's status and cancellation-requested mark, and the shipping events in the timeline. All text comes from the feature's message files in Arabic and English.
- **FR-026**: Acceptance scenarios 8 and 9 MUST pass against a real database with their expectations unchanged, by wiring the pending test operations to the real operations and removing the skip (decision E-06). Scenarios 2–7 and 10–15 MUST stay green.

### Key Entities *(include if feature involves data)*

- **Shipment**: one dispatch of one order. Courier name, optional tracking number, status (`HandedOver`, `Delivered`, `Failed`), handover member and time, last status-update member and time, customer agreement (member, time, note) when lines stayed behind, cancellation-requested flag. Never deleted. Exists in the week-1 schema.
- **Shipment item**: a line of the order and the quantity that left on this shipment.
- **Stock movement** (`ShipmentIssue`): the append-only record of the physical deduction, one per shipped line, referring to the shipment.
- **Inventory reservation**: moves `Active` → `Consumed` at handover, or `Active` → `Released` at cancellation of an unshipped line; once, one way.
- **Status history**: rows for each line, order, reservation, and shipment change, including cancellation requested.
- **Tracking view**: what the customer sees, derived from the order, its lines, and its shipments; not stored.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Acceptance scenarios 8 and 9 pass with their expectations unchanged, and every other scenario and database test stays green.
- **SC-002**: Across every path tested this week (handover, failure, late delivery, cancellation before and after handover), physical stock for a variant equals its opening and received quantities, plus adjustments, minus shipped quantities: no path restocks automatically and no path deducts twice.
- **SC-003**: Staff can record a handover of a packed order, from opening the order to seeing the courier record, in under one minute.
- **SC-004**: A customer can find their order with the number and phone and read its state in under 30 seconds, on a phone, in Arabic.
- **SC-005**: A wrong phone, wrong number, and another store's number produce answers a customer cannot tell apart.
- **SC-006**: Every refused action by a member without permission leaves exactly one denial record and no other change.

## Assumptions

- **Handover is one action.** Creating a shipment and recording handover happen together: §6.3 has no state before `HandedOver`, and the week-1 shipment record requires the handover member. The scenario test helpers `createShipment` and `handOver` are wired so that the pair performs this one action; the plan decides how. Recorded in decision E-21.
- **Tracking limits.** Lookups are limited to 10 a minute per client address and 20 lookups per 15 minutes per order number, whatever the address, in the same style as the checkout limit (wide per address because carriers share addresses). The per-number limit counts every lookup, not only failures, because the limiter does not see the outcome (research.md R12).
- **Delivered is final** for a shipment. Correcting a mistaken `Delivered` is outside the MVP.
- **Cancelled orders** keep their shipments for the record; staff may still mark them `Failed` or `Delivered`, which changes nothing else.
- **Collection** (`payments.collect`, recording cash collected or failed) is not in week 10's list and stays for a later week; delivery leaves it `Pending`.
- **Waybill** is not generated (decision 9); the courier record is a screen staff can copy or print from the browser.
- **No courier integration, no in-transit status, no named batches, no combined waybills** (plan.md §5.2, §7.7).
- **Customer notifications** (SMS, WhatsApp) are out of scope; the customer checks the tracking page.
