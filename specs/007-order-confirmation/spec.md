# Feature Specification: Order Confirmation, Deposit, Reservation, and Cancellation

**Feature Branch**: `007-order-confirmation`

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description: "Week 7 of plan.md §18: Confirmation, deposit, atomic reservation, and cancellation before courier handover — the core stock ledger. Staff with orders.confirm record append-only contact attempts (Confirmed / Refused / NoAnswer / WrongNumber, §7.3); Refused takes the cancellation path with no reservation; NoAnswer and WrongNumber leave the order AwaitingConfirmation. Confirmation follows §7.3 steps 1–6: rejected on Draft, Cancelled, or Ready and later; revalidates published variants and quantities; if a deposit is requested and not received the order stays AwaitingConfirmation with no reservation; otherwise every line is reserved in one transaction (all or nothing), a repeat never reserves twice, and the order becomes Ready. Insufficient stock leaves the order AwaitingConfirmation with a stock-shortage reason, not cancelled. Deposit per §7.4 with orders.deposit: request (amount > 0 and ≤ total, free-text channel, optional reference), mark received (who/when) which triggers reservation and Ready once commercial confirmation exists; balance due = total − received deposit. Cancellation per §8 with orders.cancel before any handover: release each active reservation once, physical unchanged, a repeated release rejected, order kept in history, deposit disposition ReturnedManually / Kept / MovedToNewOrder recorded manually. Confirmation, reservation, and cancellation run as database functions inside one transaction writing status-history rows (E-14, E-17). Admin order detail screen gets the contact attempt, confirm, deposit, and cancel actions, latest attempt shown, badges per §6.5. Closes acceptance scenarios 2, 3, 4, 5, and 15: wire test/db/support/operations.ts helpers and remove .skip without changing expectations."

**Source of truth**: plan.md §6.1 (`AwaitingConfirmation` → `Ready`, `Cancelled`), §6.4 (deposit fields), §6.5 (employee badge), §6.6 (customer label), §7.3 (contact attempts and confirmation steps), §7.4 (deposit), §8 (cancellation), §9 (inventory rules 2, 4–7, 10), §10 (`orders.confirm`, `orders.deposit`, `orders.cancel`), §14 (order, contact attempt, inventory reservation, status history), §15 (BR-01, BR-02, BR-03, BR-04, BR-07, BR-10, BR-11, BR-15), §17 (scenarios 2, 3, 4, 5, 11, 12, 15), §18 week 7, §21, §24 (E-05, E-06, E-08, E-09, E-10, E-14, E-17). Earlier weeks: `specs/001-data-model` (reservation table, one-active-reservation index, one-way reservation rule, balance constraints, deposit constraint, the pending scenario tests), `specs/002-store-onboarding` (permission boxes, denial log), `specs/006-admin-orders` (order register and detail, edits before confirmation, freeze after `Ready`).

## Clarifications

### Session 2026-12-19

- Q: When a member with `orders.confirm` but not `orders.cancel` records "Refused", what happens? → A: Recording "Refused" cancels the order on its own under `orders.confirm`, in the same transaction as the attempt. The order is still `AwaitingConfirmation`, so nothing is reserved and nothing is released. `orders.cancel` still governs every other cancellation. Recorded as decision E-18 in plan.md §24.
- Q: Is cancelling a single line of a `Ready` order part of week 7? → A: No. Week 7 cancels whole orders only, consistent with BR-07. Cancelling one line after `Ready` arrives with discrepancy resolution ("line cancelled") in week 9. Before `Ready`, removing a line stays the week-6 edit.

## User Scenarios & Testing *(mandatory)*

This week's users are the store's moderators and the owner. Week 6 ended with orders that are
`Draft` or `AwaitingConfirmation`, complete and correct. Nothing is reserved yet: two orders can
wait for the same last piece.

This week the moderator calls the customer, records what happened, and when the customer agrees,
the store reserves the pieces. From then on the stock the storefront shows as available already
excludes this order, and the order is on its way to the ready list (week 8). When the customer
must send a deposit first, the order waits for it. When the customer refuses or changes their
mind before the goods leave, the order is cancelled and its pieces return to available stock.

Nothing leaves the store this week: courier handover arrives in week 10. Every cancellation this
week is therefore "before any courier handover" (plan.md §8, first row).

### User Story 1 - The moderator confirms an order and its pieces are reserved (Priority: P1)

On an `AwaitingConfirmation` order, a member with `orders.confirm` calls the customer and records
the result "Confirmed", with "no deposit". The store checks every line again, reserves every
line's quantity at once, and the order becomes `Ready`. The badge reads "Ready for fulfillment".

**Why this priority**: This is the core stock ledger of the week (plan.md §18) and scenario 2.
Without it no order can reach preparation.

**Independent Test**: With 10 pieces of a variant on hand and an order for 3, record a confirmed
attempt with no deposit. Reserved becomes 3 and available 7; the order is `Ready`; one active
reservation exists for the line; the timeline shows the attempt, the reservation, and
`AwaitingConfirmation` → `Ready`. Confirm again: refused, and stock and reservations are
unchanged.

**Acceptance Scenarios**:

1. **Given** an `AwaitingConfirmation` order whose lines are all available, **When** a member with `orders.confirm` records "Confirmed" with no deposit, **Then** each open line gets one active reservation of its quantity, each variant's reserved quantity rises by that amount, physical quantity is unchanged, and the order becomes `Ready`, all in one step.
2. **Given** that confirmation, **When** the timeline shows, **Then** it lists the contact attempt, one reservation entry per line, and the order's move to `Ready`, each with the member and the time.
3. **Given** an order already `Ready` or later, **When** anyone confirms it again, **Then** the confirmation is refused, no attempt or reservation is written, and stock is unchanged (plan.md §7.3 steps 1 and 5).
4. **Given** a `Draft` or `Cancelled` order, **When** a member tries to confirm it, **Then** it is refused with the reason, and nothing is written (plan.md §7.3 step 1, BR-04).
5. **Given** a line whose variant was archived or unpublished after the order was taken, **When** the order is confirmed, **Then** nothing is reserved, the order stays `AwaitingConfirmation`, and the member is told which line can no longer be sold, so they can remove it (plan.md §7.3 step 2).
6. **Given** a `Ready` order, **When** any member tries to change its customer, address, or lines, **Then** it is refused (BR-07, scenario 11), as week 6 built.

---

### User Story 2 - Two moderators confirm orders for the last piece at the same time (Priority: P1)

One piece is available. Two orders want it. Two moderators confirm at the same moment. Exactly one
order becomes `Ready` and holds the piece. The other stays `AwaitingConfirmation` and its
moderator is told the piece is no longer available.

**Why this priority**: Overselling the last piece is the failure the product exists to prevent
(plan.md §9, scenario 4, constitution III).

**Independent Test**: With one piece on hand and two orders for one piece each, run both
confirmations concurrently. One order is `Ready`, the other `AwaitingConfirmation`; physical is 1,
reserved is 1, available is 0; the second order has no active reservation.

**Acceptance Scenarios**:

1. **Given** two confirmations racing for stock that covers only one, **When** both run, **Then** exactly one succeeds; reserved never exceeds physical and available never goes below zero.
2. **Given** the confirmation that lost, **When** its result shows, **Then** the order stays `AwaitingConfirmation` with a stock-shortage reason naming each short line, its quantity, and what is available now; it is not cancelled (plan.md §7.3).
3. **Given** an order with two lines where the second is short, **When** it is confirmed, **Then** neither line is reserved: one failing line rolls back the whole attempt (plan.md §7.3 step 4).
4. **Given** a shortage, **When** the moderator removes or lowers the short line and confirms again, **Then** the order is reserved and becomes `Ready` without a new call to the customer being required (see FR-010).

---

### User Story 3 - The customer must send a deposit before the order is prepared (Priority: P1)

The customer agrees, but the store wants a deposit first. The moderator records "Confirmed" and
requests a deposit of an amount, with the channel (Vodafone Cash, InstaPay, a bank transfer, or
whatever they type) and an optional reference. The order stays `AwaitingConfirmation`, with the
badge "Awaiting deposit"; nothing is reserved. When the money arrives, a member with
`orders.deposit` marks the deposit received. The store records who and when, reserves every line,
and the order becomes `Ready`. The balance due is the total minus the deposit.

**Why this priority**: Scenario 3. Deposits are common for expensive or far-away orders in the
pilot, and BR-01 forbids preparing before a requested deposit is received.

**Independent Test**: An order of 2 × 500 plus a 60 fee (total 1,060). Confirm with a deposit of
200 by Vodafone Cash. The order is `AwaitingConfirmation`, deposit `AwaitingTransfer`, nothing
reserved, badge "Awaiting deposit". Mark it received: the order is `Ready`, deposit `Received`,
2 pieces reserved, balance due 860, and the timeline shows the request and the receipt with their
authors.

**Acceptance Scenarios**:

1. **Given** an `AwaitingConfirmation` order, **When** a member with `orders.confirm` and `orders.deposit` records "Confirmed" with a deposit request, **Then** the deposit is `AwaitingTransfer` with its amount, channel, and optional reference, the payment method becomes cash on delivery with deposit, nothing is reserved, and the order stays `AwaitingConfirmation`.
2. **Given** a deposit amount, **When** it is zero, negative, above the order total, or has more than two decimals, **Then** it is refused with a message on the amount (plan.md §7.4, E-10).
3. **Given** a deposit `AwaitingTransfer` on a confirmed order, **When** a member with `orders.deposit` marks it received, **Then** the deposit becomes `Received` with the member and the time, every line is reserved as in US1, the order becomes `Ready`, and balance due becomes total minus deposit, all in one step.
4. **Given** marking received when a line is now short, **When** it runs, **Then** the deposit is still recorded as received (the money arrived), nothing is reserved, and the order stays `AwaitingConfirmation` with the stock-shortage reason; once the line is fixed, confirming again reserves and moves the order to `Ready`.
5. **Given** a deposit `AwaitingTransfer`, **When** a member with `orders.deposit` corrects its amount, channel, or reference, **Then** the new values are kept and the timeline records the change.
6. **Given** a deposit `AwaitingTransfer`, **When** a member with `orders.deposit` withdraws the request because the customer will pay everything on delivery, **Then** the deposit returns to "not requested", the payment method to cash on delivery, the timeline records it, and, since the commercial confirmation exists, the lines are reserved and the order becomes `Ready` as in US1.
7. **Given** a deposit `Received`, **When** anyone tries to change its amount or mark it received again, **Then** it is refused; a received deposit is settled only through the cancellation disposition (US5).
8. **Given** an order with no confirmed attempt, **When** a member tries to request or mark a deposit, **Then** it is refused: the deposit follows the customer's agreement (plan.md §7.3, §7.4).

---

### User Story 4 - The moderator records every call, answered or not (Priority: P1)

Not every call ends in a yes. The moderator records "No answer" or "Wrong number" with an optional
note. The order stays `AwaitingConfirmation` and can be called again. For a wrong number, the
moderator corrects the phone with the week-6 edit, then calls again. A later "Confirmed" attempt
still reserves. The order screen shows the latest attempt at the top: result, who, when, and the
note; the full list is in the timeline.

**Why this priority**: Scenario 15, and plan.md §7.3: each attempt is an append-only record the
owner reads to see how hard the team tried.

**Independent Test**: Record "No answer", then "Wrong number", then correct the phone, then
"Confirmed". After each of the first two, the order is `AwaitingConfirmation` with no reservation
and one more attempt row. After the last, the lines are reserved and the order is `Ready`. The
detail shows the latest attempt; three attempts exist, none edited.

**Acceptance Scenarios**:

1. **Given** an `AwaitingConfirmation` order, **When** a member with `orders.confirm` records "No answer" or "Wrong number", **Then** an attempt is stored with the result, member, time, and optional note (up to 500 characters), and the order, its stock, and its reservations are unchanged.
2. **Given** a stored attempt, **When** anyone tries to change or delete it, **Then** it is refused (constitution IV, E-05).
3. **Given** earlier attempts without an answer, **When** a later attempt is "Confirmed", **Then** confirmation proceeds as in US1 or US3.
4. **Given** an order with attempts, **When** the detail shows, **Then** the latest attempt is shown with result, member, time, and note, and every attempt is in the timeline.
5. **Given** a `Draft`, `Ready`, later, or `Cancelled` order, **When** a member tries to record an attempt, **Then** it is refused: calls are recorded only while the order awaits confirmation.

---

### User Story 5 - Staff cancel an order before it leaves the store (Priority: P1)

The customer changes their mind, or the moderator records "Refused". A member with
`orders.cancel` cancels the order with a reason. Every line still open is closed, each active
reservation is released once, and those pieces are available again. Physical stock does not
change. The order stays in the register with its number, badge "Cancelled". If a deposit was
received, the member records what happened to it: returned by hand, kept, or moved to a new order.

**Why this priority**: Scenario 5 and plan.md §8. A reserved order that cannot be cancelled would
lock stock forever.

**Independent Test**: With 5 on hand, confirm an order for 2 (reserved 2, available 3). Cancel it
with the reason "customer changed mind". Reserved is 0, available 5, physical 5; the reservation
is `Released` with its time; the timeline shows the release and `Ready` → `Cancelled` with the
author and reason. Cancel again: refused, and stock is unchanged. The order is still in the list
with its number.

**Acceptance Scenarios**:

1. **Given** an order in `Draft`, `AwaitingConfirmation`, `Ready`, or `InFulfillment` with nothing handed to a courier, **When** a member with `orders.cancel` cancels it with a reason, **Then** in one step every non-cancelled line becomes `Cancelled`, each active reservation becomes `Released` with its time, each variant's reserved quantity falls by that amount, physical quantity is unchanged, and the order becomes `Cancelled`.
2. **Given** that cancellation, **When** the timeline shows, **Then** it lists one release per reservation, each line's change, and the order's change, each with the member, time, and reason.
3. **Given** a `Cancelled` order, **When** anyone cancels it again, **Then** it is refused and nothing is released twice (plan.md §8, scenario 5).
4. **Given** an order with a deposit `Received`, **When** it is cancelled, **Then** the member must choose the disposition — returned manually, kept, or moved to a new order — with an optional note, and it is stored with the cancellation; no money moves in the system (plan.md §7.4).
5. **Given** an order with a deposit `AwaitingTransfer`, **When** it is cancelled, **Then** no disposition is asked, because nothing was received.
6. **Given** a cancelled order, **When** the list or a search shows it, **Then** it is there with its number, badge "Cancelled", lines, and history; its number is never reused (BR-17).
7. **Given** an order `Delivered`, or one with a line handed to a courier, **When** cancellation is asked, **Then** this week refuses it; cancellation after handover arrives in week 10 (scenario 9).
8. **Given** a member who has `orders.confirm` but not `orders.cancel`, **When** they record "Refused", **Then** the attempt is stored and the order becomes `Cancelled` in the same step, with the reason "customer refused" and the member as author; nothing is reserved or released (Clarifications, E-18).

---

### User Story 6 - Everyone sees the same state in Arabic or English (Priority: P2)

The new actions, the deposit panel, the latest attempt, the shortage message, and the
cancellation form follow the admin language, Arabic right to left by default and English left to
right. The badge on the list and the detail moves with the order: "Awaiting confirmation",
"Awaiting deposit", "Ready for fulfillment", "Cancelled". The customer's tracking label (week 10)
already follows from the same state.

**Why this priority**: Moderators work in Arabic; the badge must be the same words everywhere
(plan.md §6.5, E-09).

**Independent Test**: Walk an order through no answer, confirmed with deposit, deposit received,
and cancellation in Arabic and in English, at phone and desktop width. Each badge and message
matches the state.

**Acceptance Scenarios**:

1. **Given** each state this week reaches, **When** the list and detail show, **Then** the badge follows plan.md §6.5 from the shared rule.
2. **Given** a member, **When** the detail shows, **Then** only the actions the member's permissions and the order's state allow are offered; a direct request for a hidden action is refused, and a refusal for a missing permission is also written to the permission-denial log.
3. **Given** Arabic or English, **When** the screens show, **Then** text, amounts in Egyptian pounds, and times in the store's timezone follow the language; reference numbers and order numbers read left to right.

---

### Edge Cases

- The moderator taps "confirm" twice or retries after a dropped connection: one attempt, one set of reservations, and the second answer reports the order already `Ready`.
- A line was removed in week 6 (status `Cancelled`): it is never reserved and never released.
- Two lines of different variants, one short: neither is reserved (all or nothing).
- An order line quantity larger than the physical stock of a variant that has no reservations: shortage, not an error.
- Stock received (week 3 goods receipt) after a shortage: confirming again now succeeds.
- A variant's stock adjusted down below what is reserved: refused, as since week 3 (plan.md §9 rule 11); confirmation never lowers physical stock.
- A deposit equal to the total: allowed; balance due becomes 0.
- The order total changes after a deposit is requested (a line removed before confirmation completes): a deposit above the new total is refused at the edit; the member lowers the deposit first.
- Cancelling a `Draft` (abandoned by the customer): allowed, nothing to release; its number stays used.
- Cancelling an `AwaitingConfirmation` order with no reservation: allowed, nothing released.
- Two members cancel the same order at once: one succeeds, the other is told it is already cancelled; reservations are released once.
- A member confirms while another cancels: whichever finishes first wins; the second is refused, and stock stays consistent.
- A disabled member's request: refused, as every request of a disabled member is (constitution II).
- An order of another store, by id: answered as not found for every action (scenario 12).

## Requirements *(mandatory)*

### Functional Requirements

**Contact attempts**

- **FR-001**: A member with `orders.confirm` MUST be able to record a contact attempt on an `AwaitingConfirmation` order with a result of `Confirmed`, `Refused`, `NoAnswer`, or `WrongNumber`, and an optional note of up to 500 characters. The attempt MUST store the member and the time (plan.md §7.3, §14).
- **FR-002**: Contact attempts MUST be append-only: never changed or deleted (constitution IV, E-05).
- **FR-003**: `NoAnswer` and `WrongNumber` MUST leave the order, its deposit, its stock, and its reservations unchanged. Correcting a wrong phone uses the week-6 edit, allowed while the order is `AwaitingConfirmation`.
- **FR-004**: `Refused` MUST cancel the order as in FR-021 in the same transaction as the attempt, under `orders.confirm` alone, with the reason "customer refused" and the attempt's note. The order is `AwaitingConfirmation`, so nothing is reserved or released. When a deposit is already `Received` (a shortage kept the order `AwaitingConfirmation`, FR-019), the member MUST record its disposition as in FR-023, which also needs `orders.deposit` (FR-027) (Clarifications, E-18).
- **FR-005**: Attempts MUST be refused on orders that are `Draft`, `Ready` or later, or `Cancelled`.
- **FR-006**: The order detail MUST show the latest attempt (result, member, time, note), and the timeline MUST list every attempt.

**Confirmation and reservation**

- **FR-007**: A `Confirmed` attempt MUST be refused, with nothing written, when the order is `Draft`, `Cancelled`, or `Ready` or later (plan.md §7.3 step 1).
- **FR-008**: Confirmation MUST revalidate every open line: the variant still belongs to the store, is published and not archived, and the quantity is valid. A line that fails MUST stop the reservation, keep the order `AwaitingConfirmation`, and name the line to the member (plan.md §7.3 step 2).
- **FR-009**: When a deposit is requested and not yet received, confirmation MUST record the attempt and the deposit request, MUST NOT reserve, and MUST leave the order `AwaitingConfirmation` (plan.md §7.3 step 3, BR-01).
- **FR-010**: When no deposit is pending, confirmation MUST reserve every open line in one transaction: each line's whole quantity or nothing for the whole order. On success the order MUST become `Ready` in the same transaction (plan.md §7.3 steps 4 and 6, §9 rule 4). Once a `Confirmed` attempt exists, a member with `orders.confirm` MAY retry the reservation after fixing a shortage, without recording a new call.
- **FR-011**: A line MUST have at most one active reservation; a repeated confirmation, a retry, or a race MUST NOT reserve a line twice (plan.md §9 rule 5, constitution III).
- **FR-012**: Reservation MUST raise reserved quantity by the line quantity and MUST NOT change physical quantity. Reserved MUST never exceed physical, and available (physical minus reserved) MUST never go below zero, under any concurrency (plan.md §9 rule 2, scenario 4).
- **FR-013**: When any line is short, nothing MUST be reserved and the order MUST stay `AwaitingConfirmation` with a stock-shortage reason naming each short line, the quantity wanted, and the quantity available. The order MUST NOT be cancelled automatically (plan.md §7.3). The shortage MUST be recorded in the timeline.
- **FR-014**: Reservations MUST NOT expire (plan.md §9 rule 6).
- **FR-015**: Each reservation created MUST write a status-history row for the reservation, and the move to `Ready` a status-history row for the order, both naming the member, in the same transaction (constitution I, IV, E-05).
- **FR-016**: Confirmation and reservation MUST run as database functions inside one transaction, so the database decides and records them together (plan.md §6, E-14, E-17).

**Deposit**

- **FR-017**: A member with `orders.deposit` MUST be able to request a deposit as part of a `Confirmed` attempt (which also needs `orders.confirm`), or on an order that already has a `Confirmed` attempt and is still `AwaitingConfirmation`. A request MUST have an amount greater than zero and at most the order total with two decimals at most, a channel (free text, 1 to 60 characters), and an optional reference (up to 100 characters). It sets the deposit to `AwaitingTransfer` and the payment method to cash on delivery with deposit (plan.md §7.4, E-10).
- **FR-018**: While the deposit is `AwaitingTransfer`, a member with `orders.deposit` MUST be able to correct its amount, channel, or reference, or withdraw the request. Withdrawal MUST set the deposit to not requested and the payment method to cash on delivery, and then reserve as in FR-010 in the same transaction.
- **FR-019**: A member with `orders.deposit` MUST be able to mark an `AwaitingTransfer` deposit received. That MUST record the member and the time, set balance due to total minus the deposit, and reserve as in FR-010 in the same transaction. If reservation fails for a shortage, the receipt MUST still be kept and the order MUST stay `AwaitingConfirmation` with the shortage reason (FR-013). A `Received` deposit MUST NOT be changed or received again. Each deposit change MUST write a history row on the order (plan.md §14).

**Cancellation**

- **FR-020**: A member with `orders.cancel` MUST be able to cancel an order in `Draft`, `AwaitingConfirmation`, `Ready`, or `InFulfillment` when no line has been handed to a courier, with a reason of 1 to 200 characters (plan.md §8).
- **FR-021**: Cancellation MUST, in one transaction, set every non-cancelled line to `Cancelled`, release each active reservation once (status `Released` with its time), lower each variant's reserved quantity by that amount, leave physical quantity unchanged, set the order to `Cancelled`, and write a history row for each release, each line, and the order, naming the member and the reason (plan.md §8, §9 rule 7, BR-03).
- **FR-022**: A second cancellation, or any second release of a reservation, MUST be refused and change nothing (plan.md §8, scenario 5).
- **FR-023**: When the deposit is `Received`, cancellation MUST require a disposition of `ReturnedManually`, `Kept`, or `MovedToNewOrder`, with an optional note, stored with a history row. No money moves (plan.md §7.4). When no deposit was received, no disposition is stored.
- **FR-024**: A cancelled order, its lines, its reservations, and its number MUST stay on record and stay findable in the register; nothing is deleted or reused (constitution IV, BR-17).
- **FR-025**: Cancellation MUST be refused when the order is `Delivered` or `OutForDelivery`, or when any line is `Shipped`; those paths arrive in week 10.
- **FR-026**: Cancellation MUST run as a database function inside one transaction (plan.md §6, E-17).

**Permissions, isolation, concurrency**

- **FR-027**: Recording attempts (including the cancellation a `Refused` result causes, FR-004) and confirming MUST require `orders.confirm`; requesting, correcting, withdrawing, and receiving a deposit and recording a disposition MUST require `orders.deposit`; every other cancellation MUST require `orders.cancel`. A refusal MUST return 403 and write a permission-denial row (plan.md §10). The screens MUST offer only the actions the member's permissions and the order's state allow.
- **FR-028**: Every action MUST be scoped to the member's store from their membership; an order of another store MUST be answered as not found and nothing written (constitution II, scenario 12).
- **FR-029**: Concurrent actions on the same order (two confirmations, a confirmation and a cancellation, two cancellations, a deposit receipt and a cancellation) MUST end in one consistent result: the second is refused with the order's current state, and stock is changed at most once.
- **FR-030**: Every action MUST be safe to repeat after a dropped connection: a repeat writes nothing new and returns the order's current state.
- **FR-031**: Phone, name, address, and deposit references MUST NOT reach error reports or logs (constitution VII).

**Screens**

- **FR-032**: The order detail MUST offer, as permissions and state allow: record an attempt (with the deposit request inside a `Confirmed` result), retry the reservation after a shortage, the deposit panel (request, correct, withdraw, mark received), and cancel (with reason and, when needed, disposition). After an action the detail and list MUST show the new state without a manual reload.
- **FR-033**: The detail MUST show the deposit amount, channel, reference, status, who received it and when, the balance due, and, after cancellation, the disposition.
- **FR-034**: A shortage MUST be shown on the detail beside each short line, with the quantity available now, until the order is reserved or cancelled.
- **FR-035**: The badge MUST follow plan.md §6.5 through the shared rule (E-09) on the list and the detail. Screens MUST follow the admin language and direction, with a loading, error-with-retry, and success state for each action.

**Tests**

- **FR-036**: Scenarios 2, 3, 4, and 5 MUST pass against a real database with their week-1 expectations unchanged; the helpers `confirmOrder`, `markDepositReceived`, and `cancelOrder` are wired to the real operations and `.skip` is removed (E-06).
- **FR-037**: Scenario 15 MUST be added as a database scenario test: no answer and wrong number each leave the order `AwaitingConfirmation` with an attempt row, and a later confirmed attempt reserves.
- **FR-038**: The pending case of scenario 11 ("refuses the edit after a real confirmation") MUST pass with `.skip` removed.
- **FR-039**: Scenario 12 MUST be extended to the attempt, confirm, deposit, and cancel actions with known ids of another store.
- **FR-040**: The confirm-with-deposit-then-receive path and the cancel path MUST be covered end to end through the admin screens.

**Out of scope this week** (arrive with their week in plan.md §18, or after the pilot)

- Cancelling a single line of a `Ready` order on its own: arrives with discrepancy resolution in week 9 (Clarifications, BR-07). Before `Ready`, removing a line is the week-6 edit.
- The ready list, preparation, takeover, picking, holds, review, and packing (weeks 8–9).
- Shipments, courier handover, cancellation after handover, delivered or failed, customer tracking (week 10).
- Cash collection (`payments.collect`, week 10/11).
- Any payment gateway, automatic refund, or messaging the customer (plan.md §5.2).
- Editing an order after `Ready` (plan.md §5.2, BR-07).

### Key Entities *(include if feature involves data)*

All exist since week 1 (plan.md §14, E-01). This week adds their first writes.

- **Contact attempt**: one call result on an order (result, note, member, time). Append-only; the latest is shown on the order.
- **Inventory reservation**: the hold of one order line's quantity on its variant. `Active` from confirmation; `Released` once at cancellation; `Consumed` at handover in week 10. One active per line; moves once, one way.
- **Inventory balance**: per variant, physical and reserved quantity. Reserved rises at confirmation and falls at cancellation; physical is untouched this week.
- **Order**: moves `AwaitingConfirmation` → `Ready`, or to `Cancelled`; carries the deposit fields (status, amount, channel, reference, received by and at, disposition), the balance due, and the latest shortage reason.
- **Order line**: becomes `Cancelled` when the order is cancelled.
- **Status history**: one row per order, line, and reservation change and per deposit change, with member, time, and reason.
- **Permission denial**: written when a member without the permission tries an action.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A moderator records a call result and, when the customer agrees, has the order `Ready` in under 30 seconds from opening the order.
- **SC-002**: In 100% of concurrent confirmation runs on the last piece, at most one order holds it, and available stock is never negative.
- **SC-003**: 0 orders reach `Ready` with a requested deposit not received, and 100% of `Ready` orders have one active reservation for every open line.
- **SC-004**: 100% of cancellations before handover return the reserved pieces to available stock exactly once, with physical stock unchanged.
- **SC-005**: 100% of confirmations, reservations, deposit changes, releases, and cancellations appear in the order's timeline with their author, and none of them can be edited or deleted.
- **SC-006**: 100% of actions on another store's order are answered as not found and write nothing.
- **SC-007**: Acceptance scenarios 2, 3, 4, 5, and 15 pass in CI against a real database.

## Assumptions

- Cancellation requires a reason (1 to 200 characters), so the owner can read why an order ended; plan.md leaves the reason open and status history has a place for it.
- A shortage is not a state of its own: it is the reason the latest confirmation did not reserve, shown until the order is reserved or cancelled.
- A retry of the reservation after a shortage uses the existing `Confirmed` attempt; a new call is recorded only when the moderator calls again.
- Requesting a deposit needs both `orders.confirm` (the customer's agreement) and `orders.deposit` (the money) when done in the same step; the moderator preset holds both.
- The payment method follows the deposit: cash on delivery with deposit while a deposit is requested or received, cash on delivery otherwise (the week-1 constraint ties them).
- `InFulfillment` cannot be reached until week 8; cancellation accepts it now so week 8 needs no change to it.
- Available quantity on the storefront and in the line picker already reads physical minus reserved (week 4), so reservations show there with no storefront change.
