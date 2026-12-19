# Feature Specification: Ready List and Picking per Line

**Feature Branch**: `008-ready-list-picking`

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description: "Week 8 of plan.md §18: Ready list and picking per line — safe preparation. The ready list is the pilot work list (§7.5): orders whose status is Ready, oldest first, with no named batches (§5.2). A member with fulfillment.pick starts one order: the first start moves Ready → InFulfillment, records the current preparer and the time, and writes a status-history row; a second start is rejected. A member with fulfillment.pick can take over an order already InFulfillment: takeover updates the current preparer and time, writes a history row (field-level, E-08), and leaves picked lines as they are. Picking is recorded per order line, never pooled across orders: a picking record (expected quantity, picked quantity, status Picked/Short, picked_by, created_at) per Open line; picking is rejected on Draft, AwaitingConfirmation, Ready-not-started, Cancelled, on Cancelled lines, and by a member who is not the current preparer unless they take over. A short pick on one line does not stop the other lines of that order nor other orders (scenario 6); turning a shortage into a Held line with a discrepancy case, review, packing, and the edit block after Ready close in week 9 — this week records the Short pick and leaves the line state transition for week 9 unless the plan says otherwise. Start, takeover, and picking run as database functions inside one transaction under withTenant (E-14, E-17), with tenant isolation, RLS, append-only history, and permission denials logged. Admin gets a ready-list screen and a preparation screen on the order (Arabic default, RTL/LTR, messages.ts), badges per §6.5 (In fulfillment), customer label جاري التجهيز per §6.6. Closes acceptance scenario 6 (ready list): add test/db scenario-06-ready-list.db-spec.ts covering several Ready orders, a shortage on one order not stopping others, takeover keeping picked lines, and a second start without takeover rejected."

**Source of truth**: plan.md §5.2 (no named batches), §6.1 (`Ready` → `InFulfillment`), §6.2 (line status, `Held`), §6.5 (employee badge), §6.6 (customer label), §7.5 (fulfillment), §7.6 (shortage and stock discrepancy), §9 (inventory: reservation stays, no automatic adjustment), §10 (`fulfillment.pick`), §14 (order, order item, picking record, stock discrepancy, status history), §15 (BR-01, BR-04, BR-05, BR-06, BR-07, BR-10, BR-11), §17 (scenarios 6, 7, 12), §18 weeks 8 and 9, §21, §24 (E-05, E-06, E-08, E-09, E-14, E-17). Earlier weeks: `specs/001-data-model` (picking record table, preparation fields on the order, status values), `specs/002-store-onboarding` (permission boxes, denial log), `specs/006-admin-orders` (order register and detail, freeze after `Ready`), `specs/007-order-confirmation` (reservations, `Ready`, cancellation that already accepts `InFulfillment`).

## Clarifications

### Session 2026-12-19

- Q: Does a short pick move the line to `Held` this week? → A: Yes. In the same transaction as the short picking record, the line moves `Open` → `Held` with a status-history row, and a stock-discrepancy case opens with the expected quantity (the line quantity), the actual quantity (the picked quantity), the reason, and the reporting member. Resolving the case (adjustment, return to `Open`, partial shipment, line cancellation) stays in week 9. Recorded as decision E-19 in plan.md §24.
- Q: Can a line that already has a "picked" record be picked again? → A: No. A "picked" record is final for the line. A later correction goes through reporting a shortage or through review in week 9.

## User Scenarios & Testing *(mandatory)*

This week's users are the store's preparers (warehouse staff) and the owner. Week 7 ended with
orders that are `Ready`: the customer agreed, any requested deposit arrived, and every line holds
its pieces. Nobody has touched the shelf yet.

This week a preparer opens the ready list, takes one order, walks the shelves, and records for
each line how many pieces they found. When a line is short, the other lines and the other orders
go on. When the preparer leaves mid-order, a colleague takes it over and keeps what was already
picked.

Nothing is reviewed, packed, or shipped this week: review, packing, and resolving a shortage arrive
in week 9; shipment and handover in week 10. Stock does not move this week: picking reads the
shelf, it does not change physical or reserved quantities.

### User Story 1 - The preparer sees what is ready and starts one order (Priority: P1)

A member with `fulfillment.pick` opens the ready list and sees every `Ready` order of their store,
oldest confirmation first, with its number, customer name, number of lines and pieces, and how
long it has been waiting. They start one order. It becomes `InFulfillment`, shows them as the
current preparer with the time, and leaves the ready list. The other orders stay on it.

**Why this priority**: This is the week's work list (plan.md §18) and the first half of
scenario 6. Without it no order moves past `Ready`.

**Independent Test**: With three `Ready` orders, start the second. It is `InFulfillment` with the
member and the time; the timeline shows `Ready` → `InFulfillment`; the ready list shows the other
two. Start it again: refused, nothing changes.

**Acceptance Scenarios**:

1. **Given** several `Ready` orders and orders in other statuses, **When** a member with `fulfillment.pick` opens the ready list, **Then** it shows exactly the store's `Ready` orders, oldest first, and no `Draft`, `AwaitingConfirmation`, `InFulfillment`, or `Cancelled` order.
2. **Given** a `Ready` order, **When** the member starts it, **Then** in one step the order becomes `InFulfillment`, the member and the time are stored as the current preparer, and a status-history row names the member.
3. **Given** an order already `InFulfillment`, **When** any member starts it again (the same member or another), **Then** the start is refused, telling them who is preparing it and since when, and nothing is written (plan.md §7.5).
4. **Given** two members start the same `Ready` order at the same moment, **When** both requests arrive, **Then** exactly one start succeeds and the other is refused as in scenario 3.
5. **Given** a `Draft`, `AwaitingConfirmation`, or `Cancelled` order, **When** a member tries to start it, **Then** it is refused with the reason, and nothing is written (BR-01, BR-04).
6. **Given** a member without `fulfillment.pick`, **When** they open the ready list or start an order, **Then** it is refused and the denial is logged.

---

### User Story 2 - The preparer records what they picked, line by line (Priority: P1)

On an order they are preparing, the current preparer records for each open line the quantity they
took from the shelf. When it equals the line quantity, the line is picked. When it is lower, the
line is short. Each line is recorded on its own; nothing is pooled across orders, even when two
orders want the same variant.

**Why this priority**: Picking per line is the second half of the week's focus and the base for
review, packing, and partial shipment in weeks 9 and 10.

**Independent Test**: On an `InFulfillment` order with lines of 2 and 3 pieces, record 2 on the
first and 1 on the second. The first is picked, the second is short with 3 expected and 1 found;
each record names the preparer and the time; physical and reserved quantities are unchanged; the
reservations are unchanged.

**Acceptance Scenarios**:

1. **Given** an `InFulfillment` order and its current preparer, **When** they record a picked quantity equal to an open line's quantity, **Then** a picking record stores the expected quantity, the picked quantity, the status "picked", the member, and the time.
2. **Given** the same, **When** they record a quantity lower than the line's quantity (zero included), **Then** the record's status is "short" and the line is handled as in User Story 3.
3. **Given** a picked quantity greater than the line's quantity or below zero, **When** it is submitted, **Then** it is refused and nothing is written.
4. **Given** any picking, **When** it completes, **Then** physical quantity, reserved quantity, and the line's reservation are unchanged (plan.md §7.6 steps 2 and 4, BR-06).
5. **Given** an order that is `Draft`, `AwaitingConfirmation`, `Ready` (not started), `Cancelled`, or a line that is `Cancelled`, **When** a member tries to pick, **Then** it is refused and nothing is written.
6. **Given** an `InFulfillment` order, **When** a member with `fulfillment.pick` who is not the current preparer tries to pick a line, **Then** it is refused and they are offered the takeover (User Story 4).
7. **Given** two orders for the same variant, **When** each is picked, **Then** each line has its own record, and a short pick on one does not change the other.
8. **Given** a line that already has a "picked" record, **When** the preparer records a pick again, **Then** it is refused and nothing is written: a "picked" record is final for the line (Clarifications).

---

### User Story 3 - A short line does not stop the rest of the work (Priority: P1)

The preparer finds fewer pieces on the shelf than the line needs. They record it as short, with a reason. That
line is held; the other lines of the same order continue, and every other order on the ready list is
untouched. The order stays `InFulfillment` and its reservations stay.

**Why this priority**: This is the core of scenario 6 ("a shortage on one order holds that line and
does not stop the other orders") and BR-05.

**Independent Test**: With two `InFulfillment` orders and one `Ready` order, record a short pick on
one line of the first. That line is `Held` with an open discrepancy case; the other line of the first order can still be picked; the second order can
still be picked; the `Ready` order can still be started; the first order stays `InFulfillment`;
every reservation is unchanged.

**Acceptance Scenarios**:

1. **Given** a short pick on one line, **When** it is recorded, **Then** in one step the line moves `Open` → `Held` with a status-history row, and a stock-discrepancy case opens with the expected quantity (the line quantity), the actual quantity (the picked quantity), the preparer's reason, and the reporting member (plan.md §7.6 steps 1 and 3, Clarifications, E-19).
5. **Given** a `Held` line, **When** anyone tries to pick it again, **Then** it is refused; it returns to `Open` only through discrepancy resolution in week 9.
2. **Given** that short line, **When** the preparer picks the order's other open lines, **Then** they are accepted.
3. **Given** that short line, **When** other orders are started or picked, **Then** they are accepted and nothing about them changes.
4. **Given** that short line, **When** the order is viewed, **Then** it is still `InFulfillment`, the short line keeps its active reservation, and no stock adjustment was written (plan.md §7.6 steps 1, 2, 4).

---

### User Story 4 - A colleague takes over an order in progress (Priority: P1)

The preparer leaves mid-order. A colleague with `fulfillment.pick` opens the order and takes it
over. They become the current preparer from now on. What was already picked stays as it was,
still credited to the member who picked it.

**Why this priority**: Scenario 6 requires takeover, and in a small store one person often
finishes what another started.

**Independent Test**: Member A starts an order and picks one of two lines. Member B takes over. The
order shows B as current preparer with the new time; the timeline shows the takeover from A to B;
the first line's record still names A; B can pick the second line; A can no longer pick on it
without taking it back.

**Acceptance Scenarios**:

1. **Given** an `InFulfillment` order prepared by A, **When** B (with `fulfillment.pick`) takes it over, **Then** in one step the current preparer becomes B with the time, and a history row records the change from A to B by B.
2. **Given** that takeover, **When** the lines are viewed, **Then** every existing picking record is unchanged, including its member and time.
3. **Given** the current preparer, **When** they "take over" their own order, **Then** it is refused as nothing to change, and nothing is written.
4. **Given** an order that is not `InFulfillment`, **When** a member tries to take it over, **Then** it is refused; a `Ready` order is started, not taken over.
5. **Given** two members take over the same order at the same moment, **When** both requests arrive, **Then** both are applied one after the other with a history row each, and the last one is the current preparer; neither request changes picking records.

---

### User Story 5 - Everyone sees the same state in Arabic or English (Priority: P2)

The owner and staff see on the order register and detail that an order is being prepared, by whom
and since when, and each line's picking state. The badge reads "In fulfillment" (or "On hold" when
a line is held). The customer-facing label for the order is "جاري التجهيز". Every new screen works
in Arabic right-to-left by default and in English left-to-right.

**Why this priority**: The work is usable without it through the ready list, but the owner needs
to see where each order stands.

**Independent Test**: Switch the locale on the ready list and preparation screen: all text changes
language and direction, no text is missing in either language.

**Acceptance Scenarios**:

1. **Given** an `InFulfillment` order, **When** it shows in the register or detail, **Then** its badge follows plan.md §6.5 ("On hold" when a line is `Held`, otherwise "In fulfillment"), and it shows the current preparer and the start or takeover time.
2. **Given** the order's timeline, **When** it is viewed, **Then** it lists the start, each takeover, and each pick with member and time.
3. **Given** an `InFulfillment` order with no shipped line, **When** its customer label is derived, **Then** it is "جاري التجهيز" (plan.md §6.6). The tracking page itself arrives in week 10.
4. **Given** Arabic or English, **When** the ready list or preparation screen opens, **Then** direction and text follow the locale.

---

### Edge Cases

- An order cancelled while `InFulfillment` (week 7 cancellation already accepts it) leaves the ready list and the preparation screen; later starts, takeovers, and picks on it are refused, and its picking records stay.
- A line cancelled before `Ready` (week 6) shows on the preparation screen as cancelled and cannot be picked.
- An order started by a member who is later disabled stays `InFulfillment`; that member is rejected on every request, and a colleague takes over.
- A member whose `fulfillment.pick` box is removed mid-order cannot pick any more; the order is taken over by a colleague.
- A picked quantity of zero is a short pick, not an error, and holds the line like any short pick.
- A short line is `Held`, so the order's badge is "On hold" while the order stays `InFulfillment`.
- The ready list shows only the caller's store; an order id from another store is answered as not found for start, takeover, and pick, and nothing is written (scenario 12).
- An order with every line short stays `InFulfillment`; nothing moves it automatically.
- Starting an order does not check stock again: the reservation made at confirmation is the guarantee, and the shelf check is the picking itself.
- Customer details, address, and lines stay frozen during preparation, as week 6 built after `Ready` (BR-07).

## Requirements *(mandatory)*

### Functional Requirements

**Ready list**

- **FR-001**: A member with `fulfillment.pick` MUST be able to see the ready list: every `Ready` order of their store and only those, oldest first by the time it became `Ready`, showing number, customer name, line count, piece count, deposit state, and time waiting (plan.md §7.5).
- **FR-002**: The ready list MUST NOT group orders into named batches or assign them ahead of time (plan.md §5.2, §7.5).
- **FR-003**: The ready list MUST stay usable at 200 `Ready` orders (paged or scrolled), consistent with the week-6 register.

**Start and takeover**

- **FR-004**: A member with `fulfillment.pick` MUST be able to start a `Ready` order. Starting MUST, in one transaction, move the order to `InFulfillment`, store the member and the time as the current preparer, and write a status-history row naming the member (plan.md §6.1, §7.5).
- **FR-005**: Starting MUST be refused, with nothing written, on an order that is not `Ready`. A refusal on `InFulfillment` MUST name the current preparer and the time. Concurrent starts of the same order MUST result in exactly one success.
- **FR-006**: A member with `fulfillment.pick` MUST be able to take over an `InFulfillment` order whose current preparer is someone else. Takeover MUST, in one transaction, replace the current preparer and the time and write a history row with the previous and the new preparer and the member who acted (plan.md §7.5, E-08).
- **FR-007**: Takeover MUST NOT change, remove, or reassign any picking record, line status, or reservation.
- **FR-008**: Takeover MUST be refused on an order that is not `InFulfillment`, and by the current preparer on their own order.

**Picking**

- **FR-009**: Only the current preparer of an `InFulfillment` order MUST be able to record a pick, on one of its `Open` lines, with a whole picked quantity from zero to the line quantity. Picking MUST be refused, with nothing written, on any other order status, on a `Cancelled` or `Held` line, by anyone else, or with a quantity out of range.
- **FR-010**: A pick MUST write a picking record with the line, the expected quantity (the line quantity), the picked quantity, the status "picked" when equal or "short" when lower, the member, and the time (plan.md §14). Picking records MUST be append-only (constitution IV).
- **FR-011**: A pick MUST be recorded on the order line only, never on a quantity pooled across orders (plan.md §7.5).
- **FR-012**: Picking MUST NOT change physical quantity, reserved quantity, or any reservation, and MUST NOT write a stock movement or adjustment (plan.md §7.6 steps 2 and 4, §9, BR-06).
- **FR-013**: A short pick on a line MUST NOT block picking the order's other lines, nor starting, taking over, or picking any other order (plan.md §6.2, §7.5, BR-05).
- **FR-014**: After a short pick, the order MUST stay `InFulfillment` and the short line MUST keep its active reservation (plan.md §7.6 steps 1 and 2).
- **FR-015**: A short pick MUST require a reason (1 to 200 characters) and MUST, in the same transaction as its picking record, move the line `Open` → `Held` with a status-history row and open a stock-discrepancy case with the variant, the expected quantity (the line quantity), the actual quantity (the picked quantity), the reason, the reporting member, and the time. No stock movement or adjustment is written (plan.md §7.6 steps 1–4, BR-05, BR-06, E-19). Resolving the case is week 9.
- **FR-016**: A line that already has a "picked" record, or that is `Held`, MUST NOT be picked again; the pick is refused and nothing is written (Clarifications).

**Integrity, isolation, and audit**

- **FR-017**: Start, takeover, and pick MUST each run as a database function inside one transaction under the caller's store, so the database decides the state and writes the history together (plan.md §6, E-14, E-17).
- **FR-018**: Every start, takeover, and line status change MUST write an append-only status-history row naming the member and the time (constitution I, IV, BR-10).
- **FR-019**: Every action MUST be scoped to the caller's store; an id from another store MUST be answered as not found and write nothing (constitution II, scenario 12).
- **FR-020**: Every refusal for a missing `fulfillment.pick` permission MUST be logged in the permission-denial log (plan.md §10).
- **FR-021**: A disabled member MUST be rejected on every request, as built in week 2.
- **FR-022**: Customer details, delivery address, lines, quantities, and prices MUST stay unchangeable while the order is `InFulfillment`, as for `Ready` (BR-07).

**Screens and language**

- **FR-023**: The admin MUST offer a ready-list screen and a preparation view on the order that shows the current preparer, the start or takeover time, and for each line its quantity, status, latest picking record, and the actions allowed to the member.
- **FR-024**: Actions the member may not perform MUST be hidden or disabled in the screen, and the server MUST still refuse them.
- **FR-025**: The order register, detail, badge, and timeline MUST show start, takeover, and picking; the badge MUST follow plan.md §6.5 and the customer label §6.6, using the shared status rules (E-09).
- **FR-026**: All new text MUST exist in Arabic and English; Arabic right-to-left is the default and English is left-to-right, with no fixed direction.

**Acceptance**

- **FR-027**: Acceptance scenario 6 MUST be covered by a database test against a real database: several `Ready` orders, a shortage on one order that does not stop the others, a takeover that keeps picked lines, and a second start without takeover refused.

### Key Entities *(include if feature involves data)*

- **Order**: gains its first move past `Ready`. Its current preparer and the start or takeover time are fields on the order; each change is in status history.
- **Order line**: stays `Open` when picked in full; moves to `Held` on a short pick (E-19). Its quantity is the expected quantity of every pick.
- **Picking record**: one row per pick on a line: expected and picked quantity, "picked" or "short", member, time. Append-only.
- **Stock discrepancy case**: expected quantity, actual quantity, reason, reporting member; opened `Open` by a short pick this week. Resolution is week 9.
- **Status history**: start (`Ready` → `InFulfillment`), takeover (preparer field, old and new), and line status changes, each with member and time.
- **Reservation**: unchanged by everything this week.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A preparer goes from opening the ready list to a started order in under 10 seconds, and records a pick on a line in under 5 seconds.
- **SC-002**: In 100% of concurrent start attempts on the same order, exactly one succeeds.
- **SC-003**: A short pick on one line leaves 100% of other lines and other orders actionable.
- **SC-004**: 100% of takeovers leave every existing picking record unchanged.
- **SC-005**: Stock (physical and reserved) and reservations are unchanged by 100% of starts, takeovers, and picks.
- **SC-006**: 100% of starts, takeovers, and picks appear in the order's timeline with their member, and none can be edited or deleted.
- **SC-007**: 100% of actions on another store's order are answered as not found and write nothing.
- **SC-008**: Acceptance scenario 6 passes in CI against a real database.

## Assumptions

- "Oldest first" means by the time the order became `Ready`, so the customer who waited longest is served first.
- A member may prepare more than one order at a time; the pilot has one preparer and plan.md sets no limit. Each order has one current preparer.
- The preparer is credited per pick: a takeover changes who picks next, not who picked before.
- A takeover needs no reason; the history row records who, from whom, and when.
- Picked quantity above the line quantity is refused: extra pieces are not the line's concern.
- Releasing an order back to the ready list (un-starting) is not offered: plan.md has no `InFulfillment` → `Ready` move. A colleague takes over instead.
- The ready list and preparation screens are admin pages; picking on a phone in the warehouse uses the same responsive pages.
- Review, packing, the different-reviewer setting, discrepancy resolution, adjustment, and line cancellation after `Ready` are week 9. Shipments and handover are week 10.
