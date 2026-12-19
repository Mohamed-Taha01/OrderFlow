# Feature Specification: Fulfillment Close (Hold, Discrepancy, Review, Packing, Edit Block)

**Feature Branch**: `009-fulfillment-close`

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description: "Week 9 of plan.md §18: Hold, discrepancy, review, packing, and the edit block after Ready — fulfillment close. Week 8 (specs/008-ready-list-picking, decision E-19) already moves a short-picked line Open → Held and opens a stock-discrepancy case (expected, actual, reason, reporter) with the reservation kept and no stock movement. This week resolves that case and closes preparation per plan.md §6.2, §7.5, §7.6, §9, §10. (1) Discrepancy resolution: a member with inventory.resolve_discrepancy closes an Open case with one resolution from E-08 — Adjusted (a separate stock movement with a reason and the user, under inventory.adjust, rejected when it would drop physical below reserved, §7.6 step 6), ReturnedToOpen (line Held → Open so it can be picked again or continue), PartialShipment (customer agreement recorded; the line stays out of the first shipment — shipment itself is week 10), or LineCancelled (single-line cancellation after Ready, E-18: line → Cancelled, its reservation released once, status-history rows; if every line is Cancelled and nothing shipped the order becomes Cancelled). Case records resolved_at and the resolver. Nothing adjusts stock automatically. (2) Review: an action on an Open picked line under fulfillment.review with a recorded result; the preparer may review when they hold the permission; when store setting require_different_reviewer is on, review by the current preparer is rejected (the setting's UI arrives in week 11, but the rule is enforced now). Stores the employee and time. Held lines cannot be reviewed. (3) Packing: under fulfillment.pack, per line, rejected before the line is reviewed and on Held or Cancelled lines; stores employee and time. (4) Edit block after Ready: name, phone, delivery address, lines, quantities, prices stay as stored once the order is Ready or later; a correction is cancellation plus a new order — enforce in API and database (week 6 E-17 triggers may already cover part; verify and close gaps) and finish scenario 11's after-Ready expectations. All transitions run as database functions in one transaction under withTenant with status-history rows, RLS, append-only history, and permission denials logged. Admin preparation screen gains discrepancy resolution, review, and packing actions per line, badges per §6.5 (On hold while a line is Held), Arabic default, RTL/LTR, messages.ts. Closes acceptance scenarios 7 (stock discrepancy) and 10 (review): add test/db scenario-07-stock-discrepancy.db-spec.ts and scenario-10-review.db-spec.ts; scenario 11 stays green."

**Source of truth**: plan.md §6.1 (order status), §6.2 (line status, `Held`, review and packing as line actions), §6.5 (employee badge), §7.5 (fulfillment, review, packing, freeze after `Ready`), §7.6 (shortage and stock discrepancy), §7.7 (partial shipment, for what week 10 will need), §8 (single-line cancellation), §9 (inventory rules 9 and 11), §10 (`inventory.adjust`, `inventory.resolve_discrepancy`, `fulfillment.review`, `fulfillment.pack`, `orders.cancel`, `require_different_reviewer`), §14 (order item review and packing fields, stock discrepancy, stock movement, status history), §15 (BR-05, BR-06, BR-07, BR-08, BR-09, BR-10, BR-11), §17 (scenarios 7, 10, 11, 12), §18 week 9, §21, §24 (E-05, E-08, E-09, E-17, E-18, E-19). Earlier weeks: `specs/001-data-model` (discrepancy and review/packing columns, status values), `specs/002-store-onboarding` (permission boxes, denial log), `specs/006-admin-orders` (freeze after `Ready`, scenario 11), `specs/007-order-confirmation` (reservation release, order cancellation), `specs/008-ready-list-picking` (preparation screen, short pick → `Held` with an open case).

## Clarifications

### Session 2026-12-19

- Q: After an "adjusted" resolution, what happens to the line? → A: The adjustment movement is written and, in the same transaction, the line moves `Held` → `Open`, so the preparer picks it again. If it is still short, the new short pick holds it again and opens a new case. Recorded as decision E-20 in plan.md §24.
- Q: What does a "partial shipment" resolution do to the short line? → A: The customer's agreement is recorded on the case, which closes as "partial shipment". The line stays `Held` and keeps its reservation, so it stays out of the shipment week 10 creates (plan.md §7.7: lines outside the shipment keep their status and stay reserved). Later, a member with `inventory.resolve_discrepancy` returns it to `Open` when stock arrives, or a member who also holds `orders.cancel` cancels it. Recorded as decision E-20.
- Q: Which review results exist, and what does a failed review do? → A: Review records one result only, "passed". A reviewer who finds a problem does not review the line. The current preparer reports it as a shortage from picking, which holds the line and opens a case. Recorded as decision E-20.

## User Scenarios & Testing *(mandatory)*

This week's users are the store's preparers, the reviewer and packer (often the same person in the
pilot), and the owner who resolves shortages. Week 8 ended with orders `InFulfillment`: lines are
picked, and a short line is `Held` with an open discrepancy case. Nothing can move further yet.

This week the owner decides what to do with each held line, a reviewer checks each picked line,
and a packer packs it. At the end of the week a line can be `Open`, picked, reviewed, and packed:
ready for the shipment that week 10 creates. Nothing ships this week, and physical stock changes
only through an explicit, permitted adjustment.

### User Story 1 - The owner resolves a held line (Priority: P1)

A member with `inventory.resolve_discrepancy` opens an order with a held line and sees its case:
expected quantity, quantity found, reason, who reported it and when. They close the case with one
decision: correct the stock record (adjust), return the line to work, agree a partial shipment with
the customer, or cancel the line. The case records the decision, the member, and the time; the
line moves accordingly; the timeline shows it.

**Why this priority**: A held line otherwise blocks the order forever. This is scenario 7 and the
second half of plan.md §7.6.

**Independent Test**: With an `InFulfillment` order whose line of 3 was picked short at 1, return
it to work: the case is resolved "returned to open" with the member and time, the line is `Open`
with a history row, the reservation is unchanged, no stock movement exists. Repeat with a second
order and cancel the line: the line is `Cancelled`, its reservation released once, the order stays
`InFulfillment` while other lines remain.

**Acceptance Scenarios**:

1. **Given** an open case on a `Held` line, **When** a member with `inventory.resolve_discrepancy` returns the line to work, **Then** in one step the case becomes resolved with resolution "returned to open", the member, and the time; the line moves `Held` → `Open` with a status-history row; reservation and stock are unchanged.
2. **Given** an open case, **When** the member chooses "adjust" with a quantity change and a reason, **Then** in one step a stock movement of type adjustment is written with the quantity, the reason, the member, and a reference to the case; physical quantity changes by that amount; reserved quantity is unchanged; the case is resolved "adjusted"; and the line moves `Held` → `Open` with a status-history row, to be picked again (Clarifications).
3. **Given** an "adjust" that would leave physical quantity below reserved quantity, **When** it is submitted, **Then** it is refused, and nothing is written: no movement, no case change, no line change (plan.md §7.6 step 6, §9 rule 11).
4. **Given** an "adjust" by a member who holds `inventory.resolve_discrepancy` but not `inventory.adjust`, **When** it is submitted, **Then** it is refused and the denial is logged.
5. **Given** an open case, **When** the member chooses "partial shipment" with the customer's agreement note, **Then** the case is resolved "partial shipment" with the member, time, and note, and the line stays `Held` with its active reservation, outside any shipment, until a member returns it to `Open` or cancels it (scenario 11 below, Clarifications).
6. **Given** an open case, **When** a member with both `inventory.resolve_discrepancy` and `orders.cancel` cancels the line with a reason, **Then** in one step the case is resolved "line cancelled", the line moves `Held` → `Cancelled` with a status-history row, and its active reservation is released once with its own history row (plan.md §8).
7. **Given** that cancelled line was the order's last line not yet `Cancelled`, and nothing has shipped, **When** it is cancelled, **Then** the order becomes `Cancelled` in the same step with a status-history row, as week 7's order cancellation does (plan.md §6.1, §8).
8. **Given** a member without `orders.cancel`, **When** they choose "cancel the line", **Then** it is refused and the denial is logged (plan.md §8: a fulfillment employee without cancel permission cannot cancel).
9. **Given** a case already resolved, **When** anyone tries to resolve it again, **Then** it is refused and nothing is written. A resolved case never changes again.
10. **Given** a member without `inventory.resolve_discrepancy`, **When** they try to resolve a case, **Then** it is refused and the denial is logged.
11. **Given** a `Held` line whose case was resolved "partial shipment", **When** a member with `inventory.resolve_discrepancy` returns it to `Open`, **Then** the line moves `Held` → `Open` with a status-history row and the resolved case is unchanged; **When** a member who also holds `orders.cancel` cancels it with a reason, **Then** it is cancelled and its reservation released exactly as in scenarios 6 and 7.

---

### User Story 2 - A reviewer checks each picked line (Priority: P1)

A member with `fulfillment.review` opens an order in preparation and reviews each line that was
picked in full: they record it as passed. The line stores who reviewed it and when. The preparer may
review their own work when they hold the permission, unless the store requires a different
reviewer.

**Why this priority**: Packing and shipping are refused before review (BR-09). This is scenario 10.

**Independent Test**: A member with `fulfillment.pick` and `fulfillment.review` picks a line and
reviews it: the line stores the result, the member, and the time. A member without
`fulfillment.review` is refused and a denial row is written. Turn the store's different-reviewer
setting on: the current preparer's review is refused, a colleague's is accepted.

**Acceptance Scenarios**:

1. **Given** an `InFulfillment` order and an `Open` line whose latest pick is complete, **When** a member with `fulfillment.review` records a review result, **Then** the line stores the result, the member, and the time, and a history row records the review.
2. **Given** a member without `fulfillment.review`, **When** they try to review, **Then** it is refused, the denial is logged, and nothing is written (scenario 10).
3. **Given** the different-reviewer setting is off, **When** the current preparer reviews with the permission, **Then** it is accepted (BR-08).
4. **Given** the different-reviewer setting is on, **When** the current preparer reviews, **Then** it is refused with the reason; **When** another member with the permission reviews, **Then** it is accepted (plan.md §10).
5. **Given** a `Held` or `Cancelled` line, or an `Open` line with no complete pick, **When** anyone tries to review it, **Then** it is refused and nothing is written (plan.md §6.2).
6. **Given** a line already reviewed, **When** anyone reviews it again, **Then** it is refused; the first review stands.
7. **Given** a review, **When** it is recorded, **Then** its result is "passed"; no other result is accepted. A reviewer who finds a problem does not review the line; the current preparer reports it as a shortage from picking, which holds the line and opens a case (Clarifications).

---

### User Story 3 - A packer packs each reviewed line (Priority: P1)

A member with `fulfillment.pack` packs each reviewed line. The line stores who packed it and when.
When every line that is not cancelled is packed, the order is ready for the shipment that week 10
creates.

**Why this priority**: Packing closes preparation; week 10 refuses a shipment of unpacked lines
(plan.md §7.7, BR-09).

**Independent Test**: Pack a reviewed line: it stores the member and time with a history row. Try
to pack an unreviewed line: refused. A member without `fulfillment.pack` is refused and logged.

**Acceptance Scenarios**:

1. **Given** an `Open`, reviewed line on an `InFulfillment` order, **When** a member with `fulfillment.pack` packs it, **Then** the line stores the member and the time, and a history row records the packing.
2. **Given** an `Open` line that is not reviewed, **When** anyone tries to pack it, **Then** it is refused and nothing is written (plan.md §7.5).
3. **Given** a `Held` or `Cancelled` line, or a line already packed, **When** anyone tries to pack it, **Then** it is refused and nothing is written.
4. **Given** a member without `fulfillment.pack`, **When** they try to pack, **Then** it is refused and the denial is logged.
5. **Given** packing, **When** it completes, **Then** stock, reservations, and line status are unchanged; the line stays `Open` until it ships in week 10.

---

### User Story 4 - Nothing about the order changes after `Ready` (Priority: P1)

Once an order is `Ready` or later, the customer's name, phone, delivery address, the lines, their
quantities, variants, and prices stay as stored. The screens no longer offer those edits, and the
server refuses them. A correction is a cancellation plus a new order.

**Why this priority**: BR-07 and scenario 11. Picking, review, and packing rely on lines that do not
move under them.

**Independent Test**: For an order in each of `Ready`, `InFulfillment`, and `Cancelled`, try to
change the phone, the address, a line's quantity, variant, or price, and to add a line, through the
API and directly in the database as the app role: every attempt is refused and nothing changes. The
order screens show no edit action for them.

**Acceptance Scenarios**:

1. **Given** an order `Ready`, `InFulfillment`, or later, **When** a member (owner included) tries to change customer name, phone, delivery address, a line's quantity, variant, or price, or to add a line, **Then** the API refuses it with the reason, and the database refuses it even when the API is bypassed (scenario 11).
2. **Given** such an order, **When** the order detail is viewed, **Then** no edit action for those fields is offered, and the screen explains that a correction is a cancellation plus a new order.
3. **Given** such an order, **When** line status, review, packing, preparer, or discrepancy fields change through this week's actions, **Then** they are accepted: the freeze covers content, not progress.

---

### User Story 5 - Everyone sees where each line stands, in Arabic or English (Priority: P2)

The preparation screen shows, per line, its status, its latest pick, its open or resolved case, its
review, and its packing, with the actions the member may take. The order badge reads "On hold"
while a line is `Held` and "In fulfillment" otherwise. The timeline lists each resolution, review,
and packing. Every new text works in Arabic right-to-left by default and English left-to-right.

**Why this priority**: The work can be done through the actions alone, but the owner needs to see
what blocks an order.

**Independent Test**: On an order with one held, one reviewed, and one packed line, the screen
shows each state and only the allowed actions; switching locale changes text and direction with no
missing text.

**Acceptance Scenarios**:

1. **Given** an order with a `Held` line, **When** it shows in the register or detail, **Then** its badge is "On hold"; after the case is resolved and no line is `Held`, it is "In fulfillment" (plan.md §6.5).
2. **Given** a held line, **When** a member with `inventory.resolve_discrepancy` opens it, **Then** they see expected and found quantities, the reason, the reporter and time, current physical, reserved, and available quantities of the variant, and the resolutions they may choose.
3. **Given** the order's timeline, **When** it is viewed, **Then** it lists each case resolution, adjustment, line cancellation, review, and packing with member and time.
4. **Given** Arabic or English, **When** the preparation screen opens, **Then** direction and text follow the locale.

---

### Edge Cases

- A line returned to `Open` after a short pick is picked again by the current preparer; its earlier "short" record stays, and the new record decides the line's picking state. A new short pick holds it again and opens a new case.
- An order whose only remaining open line is cancelled by a resolution, while other lines are `Cancelled`, becomes `Cancelled`; every other active reservation on it was already released.
- The whole order is cancelled (week 7) while a case is open: the order's reservations are released and its lines cancelled, but the case stays open, because the shelf count is still wrong (week 8 research R10, BR-06). A member with `inventory.resolve_discrepancy` then closes it as "adjusted" (stock corrected; the line stays `Cancelled`) or "line cancelled" (no stock change). Returning to work and partial shipment are refused on a cancelled order.
- Cancelling the last remaining line cancels the order; when the order has a received deposit, the request must carry its disposition and the member must also hold `orders.deposit`, as for a whole-order cancellation in week 7.
- "Partial shipment" is refused when the held line is the only line not `Cancelled`: nothing else would leave.
- An adjustment that raises physical quantity (the pieces were found elsewhere) is always allowed under the permission; one that lowers it is allowed only down to the reserved quantity.
- Two members resolve the same case at the same moment: exactly one succeeds; the other is refused as already resolved.
- Review and packing happen only while the order is `InFulfillment`; on `Ready` (not started) or `Cancelled` they are refused.
- Review and packing are not tied to the current preparer: any member with the permission may act, subject to the different-reviewer setting for review.
- A takeover after review or packing changes nothing on those lines. With the different-reviewer setting on, a reviewer who later takes over the order does not invalidate their earlier review.
- The different-reviewer setting has no screen until week 11; it is read from the store record and set directly in tests.
- An id from another store is answered as not found for resolve, adjust, review, and pack, and nothing is written (scenario 12).

## Requirements *(mandatory)*

### Functional Requirements

**Discrepancy resolution**

- **FR-001**: A member with `inventory.resolve_discrepancy` MUST be able to resolve an open case on a `Held` line of an `InFulfillment` order with exactly one resolution: adjusted, returned to open, partial shipment, or line cancelled (plan.md §7.6 step 5, E-08). On a cancelled order, FR-009 limits the choice.
- **FR-002**: Resolving MUST store the resolution, the member, and the time on the case, and MUST be refused, with nothing written, on a case already resolved. Concurrent resolutions of the same case MUST result in exactly one success.
- **FR-003**: On an `InFulfillment` order, "returned to open" and "adjusted" MUST move the line `Held` → `Open` with a status-history row, and MUST NOT change the reservation. "Returned to open" MUST NOT change stock; "adjusted" changes it only as FR-004 states.
- **FR-004**: "Adjusted" MUST additionally require `inventory.adjust`, a whole non-zero quantity change, and a reason (1 to 200 characters), and MUST write one stock movement of type adjustment with the quantity, the reason, the member, the time, and a reference to the case. Physical quantity changes by that amount; reserved quantity does not (plan.md §9 rules 10 and 11).
- **FR-005**: An adjustment that would make physical quantity lower than reserved quantity MUST be refused, with nothing written (plan.md §7.6 step 6). This MUST be guaranteed by the database.
- **FR-006**: "Partial shipment" MUST require the customer's agreement note (1 to 200 characters) and store it with the member and time on the case. The line MUST stay `Held` with its active reservation (plan.md §7.7).
- **FR-006a**: A `Held` line whose case was resolved "partial shipment" MUST be returnable to `Open` by a member with `inventory.resolve_discrepancy`, and cancellable as in FR-007 by a member who also holds `orders.cancel`. Either action writes a status-history row and leaves the resolved case unchanged. A `Held` line with an open case MUST be changed only by resolving that case.
- **FR-007**: "Line cancelled" MUST additionally require `orders.cancel` and a reason, and MUST in one transaction move the line `Held` → `Cancelled` with a status-history row and release its active reservation once with its own history row. When no line of the order remains other than `Cancelled` and nothing has shipped, the order MUST become `Cancelled` in the same transaction with a status-history row (plan.md §8, E-18).
- **FR-008**: No resolution, and nothing else this week, MUST adjust stock automatically; stock changes only through an explicit "adjusted" resolution (plan.md §7.6 step 4, §9 rule 9, BR-06).
- **FR-009**: Cancelling a whole order MUST leave its open cases open. On a cancelled order a case MUST be resolvable only as "adjusted" or "line cancelled", and neither changes the line, which is already `Cancelled`. Closing it as "line cancelled" still requires `orders.cancel`, as FR-007 does, so one route keeps one rule.

**Review**

- **FR-010**: A member with `fulfillment.review` MUST be able to review an `Open` line of an `InFulfillment` order whose latest picking record is complete and that is not yet reviewed, recording the result, the member, and the time on the line with a history row (plan.md §6.2, §7.5).
- **FR-011**: Review MUST be refused, with nothing written, on a `Held` or `Cancelled` line, a line without a complete pick, a line already reviewed, or an order that is not `InFulfillment`.
- **FR-012**: When the store's "reviewer must be a different person" setting is on, review by the order's current preparer MUST be refused. When it is off, the preparer MAY review with the permission (BR-08). The setting defaults to off.
- **FR-013**: The only review result MUST be "passed". A problem found at review goes through a short pick by the current preparer (week 8), not through review.

**Packing**

- **FR-014**: A member with `fulfillment.pack` MUST be able to pack an `Open`, reviewed, not yet packed line of an `InFulfillment` order, storing the member and the time with a history row.
- **FR-015**: Packing MUST be refused, with nothing written, on a line not reviewed, a `Held` or `Cancelled` line, a line already packed, or an order that is not `InFulfillment` (plan.md §7.5, BR-09).
- **FR-016**: Review and packing MUST NOT change stock, reservations, or line status.

**Edit block after `Ready`**

- **FR-017**: Once an order is `Ready` or later, customer name, phone, delivery address, lines, quantities, variants, and prices MUST be refused by the API and by the database for every member, the owner included (plan.md §7.5, BR-07, scenario 11).
- **FR-018**: The admin screens MUST NOT offer those edits on such an order and MUST say that a correction is a cancellation plus a new order.
- **FR-019**: The freeze MUST still allow this week's progress fields: line status, review, packing, preparer, and discrepancy fields.

**Integrity, isolation, and audit**

- **FR-020**: Resolve (each resolution), review, and pack MUST each run as a database function inside one transaction under the caller's store, so the database decides the state and writes the history together (plan.md §6).
- **FR-021**: Every line status change, case resolution, adjustment, reservation release, review, and packing MUST write an append-only history row or stock movement naming the member and time (constitution I, IV, BR-10). Resolved cases, review, and packing fields MUST NOT be changeable afterwards.
- **FR-022**: Every action MUST be scoped to the caller's store; an id from another store MUST be answered as not found and write nothing (constitution II, scenario 12).
- **FR-023**: Every refusal for a missing permission (`inventory.resolve_discrepancy`, `inventory.adjust`, `orders.cancel`, `fulfillment.review`, `fulfillment.pack`) MUST be logged in the permission-denial log (plan.md §10).
- **FR-024**: A disabled member MUST be rejected on every request, as built in week 2.

**Screens and language**

- **FR-025**: The preparation screen MUST show, per line, status, latest pick, open or resolved case, review, and packing, and offer only the actions the member may take; the server MUST still refuse the others.
- **FR-026**: The case view MUST show the variant's current physical, reserved, and available quantities so the resolver can judge an adjustment.
- **FR-027**: The register, detail, badge, and timeline MUST reflect resolutions, review, and packing; the badge MUST follow plan.md §6.5 using the shared status rules (E-09).
- **FR-028**: All new text MUST exist in Arabic and English; Arabic right-to-left is the default and English is left-to-right, with no fixed direction.

**Acceptance**

- **FR-029**: Acceptance scenario 7 MUST be covered by a database test against a real database: a short report holds the line, the order stays `InFulfillment`, the reservation stays, no automatic adjustment is written, and an adjustment below reserved is refused.
- **FR-030**: Acceptance scenario 10 MUST be covered against a real database. A database test covers the reviewer rule: the preparer can review, and with the different-reviewer setting on the same person is refused. Because the permission is checked by the API, an API test covers its refusal and the logged denial.
- **FR-031**: Acceptance scenario 11 MUST stay green and cover `InFulfillment` as well as `Ready`.
- **FR-032** (added after implementation): A member holding any of `fulfillment.pick`, `fulfillment.review`, `fulfillment.pack`, or `inventory.resolve_discrepancy` MUST find the orders in preparation, and the cancelled orders whose stock case is still open, from the admin menu, without the ready list. Each order shows its badge, its preparer, and how many lines wait to be picked, reviewed, packed, or resolved. The list is scoped to the member's store; a member without any of these keys is refused and the denial is logged.

### Key Entities *(include if feature involves data)*

- **Stock discrepancy case**: gains its resolution: one of adjusted, returned to open, partial shipment, line cancelled; the resolving member and time; and the customer agreement note for a partial shipment. Resolved once, never changed again.
- **Order line**: `Held` → `Open` through "returned to open" or "adjusted", `Held` → `Cancelled` through "line cancelled"; stays `Held` after "partial shipment" until returned or cancelled. Gains its review (result "passed", member, time) and packing (member, time). Content stays frozen.
- **Stock movement**: an adjustment written by an "adjusted" resolution, referencing the case.
- **Reservation**: released once when its line is cancelled by a resolution; otherwise unchanged.
- **Order**: becomes `Cancelled` when its last remaining line is cancelled and nothing shipped.
- **Store**: its existing "reviewer must be a different person" setting is enforced.
- **Status history**: every line change, resolution, release, review, and packing, with member and time.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An owner resolves a held line from the preparation screen in under 30 seconds; a reviewer or packer completes one line in under 5 seconds.
- **SC-002**: 100% of concurrent resolutions of the same case result in exactly one success.
- **SC-003**: 0 adjustments leave physical quantity below reserved quantity, through the screens or directly in the database.
- **SC-004**: Stock changes in 0% of resolutions other than "adjusted", and in 0% of reviews and packings.
- **SC-005**: 100% of packings of an unreviewed line, and 100% of reviews by the current preparer while the different-reviewer setting is on, are refused.
- **SC-006**: 100% of edits to customer, address, or line content on an order `Ready` or later are refused.
- **SC-007**: 100% of resolutions, adjustments, reviews, and packings appear in the timeline with their member, and none can be edited or deleted.
- **SC-008**: Acceptance scenarios 7 and 10 pass in CI against a real database, and scenario 11 stays green.

## Assumptions

- A line is reviewed and packed as a whole: its full quantity. Picking short holds the line (week 8), so a line reaching review was picked in full.
- Review and packing are open to any member holding the permission, not only the current preparer; plan.md ties only review to the different-reviewer setting.
- Review records "passed" only (Clarifications). Review and packing are final once recorded; plan.md gives no undo, and a problem found later goes through cancellation.
- An adjustment is resolved on the variant's single default warehouse balance (plan.md §9 rule 13).
- The general stock adjustment from week 3 (`inventory.adjust`, refused below reserved) stays as it is; this week adds the adjustment tied to a case, which references the case and resolves it in the same transaction.
- The different-reviewer setting's screen arrives in week 11; this week enforces the stored value.
- Shipments, handover, and the physical deduction are week 10; this week ends with lines packed and ready to ship.
- The edit block already exists in the database since week 6 (E-17); this week verifies it for every status from `Ready` on, aligns the API and screens with it, and adds tests where it is not yet covered.
