# Feature Specification: Data Model and Status Foundation

**Feature Branch**: `001-data-model`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "الأسبوع الأول من plan.md §18: نموذج البيانات، حالات الطلب والبند والشحنة، عدّاد رقم الطلب الشهري، واختبارات قاعدة البيانات للسيناريوهات 2–5 و8–9 كعقد (pending). الاسم المختصر: data-model"

**Source of truth**: plan.md §6 (state machines), §9 (inventory), §11.2 (order number), §14 (data model), §15 (business rules), §17 (scenarios 2–5, 8, 9, 13), §18 week 1.

## User Scenarios & Testing *(mandatory)*

This week has no screens. Its users are the store, whose stock and order records must stay
correct, and the later weeks, which build every operation on this foundation. Each story
below is verified directly against a real database.

### User Story 1 - Stock balances cannot become impossible (Priority: P1)

The store keeps physical, reserved, and available quantity per variant. Whatever an operation
does later, the stored record itself refuses a state where more units are reserved than exist
on the shelf, where reserved quantity is negative, or where one order line holds two active
reservations.

**Why this priority**: Overselling the last unit is the failure the product exists to prevent
(plan.md §9, scenario 4). If the record allows an impossible balance, no later code can be
trusted to prevent it.

**Independent Test**: Write directly to the inventory and reservation records and confirm each
impossible state is rejected while valid states are accepted.

**Acceptance Scenarios**:

1. **Given** a variant with physical quantity 5 and reserved quantity 5, **When** any write tries to set reserved quantity to 6, **Then** the write is rejected and the balance stays 5/5.
2. **Given** a variant with physical quantity 2 and reserved quantity 2, **When** any write tries to set physical quantity to 1, **Then** the write is rejected.
3. **Given** any inventory row, **When** a write tries to set reserved quantity below zero, **Then** the write is rejected.
4. **Given** an order line with one active reservation, **When** a second active reservation is written for the same line, **Then** it is rejected. A released or consumed reservation does not block a new active one.
5. **Given** a stored balance, **When** available quantity is read, **Then** it equals physical minus reserved.

---

### User Story 2 - Every order gets a unique public number that is never reused (Priority: P1)

When an order is created it receives a number like `RUNX-2612-0042`: the store code, the year
and month in Cairo time, and a monthly sequence for that store. Two orders created at the same
moment never share a number, and a cancelled order's number never comes back.

**Why this priority**: Staff and customers identify orders by this number in WhatsApp,
tracking, and courier hand-off (plan.md §11.2, BR-17). A collision or reuse breaks tracking.

**Independent Test**: Allocate numbers for one store concurrently and across a month boundary,
then check uniqueness, format, and sequence.

**Acceptance Scenarios**:

1. **Given** store code `RUNX` and no orders in December 2026 Cairo time, **When** the first number is allocated, **Then** it is `RUNX-2612-0001`.
2. **Given** 20 allocations for the same store started at the same time, **When** they finish, **Then** 20 distinct consecutive numbers exist with no gaps caused by collisions and no duplicates.
3. **Given** an allocation at 23:30 UTC on 31 January, **When** the month is computed, **Then** it uses Cairo time (February), not UTC.
4. **Given** a store whose last number this month is `0042` and whose order `0042` was cancelled, **When** the next number is allocated, **Then** it is `0043`.
5. **Given** two different stores, **When** each allocates its first number of the month, **Then** each gets sequence `0001` under its own code.
6. **Given** a month that already has 9,999 orders, **When** the next number is allocated, **Then** the sequence is `10000` and the full number stays unique.

---

### User Story 3 - Order, line, and shipment statuses follow one agreed rule table (Priority: P2)

The order status, line status, shipment status, deposit status, and collection status each
have one fixed set of values and, for the first three, one table of allowed moves. Every later
operation checks that table before it changes a status. The badge staff see and the label the
customer sees are derived from those stored statuses by fixed rules.

**Why this priority**: Weeks 5–10 all change statuses. One rule table, tested on its own,
stops each week from inventing its own reading of plan.md §6.

**Independent Test**: Run every pair of (current status, requested status) through the rule
table and compare with plan.md §6, without any database or screen.

**Acceptance Scenarios**:

1. **Given** an order in `Draft`, **When** the move to `Ready` is checked, **Then** it is refused; `Draft` → `AwaitingConfirmation` is allowed.
2. **Given** an order in any status before `Delivered`, **When** the move to `Cancelled` is checked, **Then** it is allowed; from `Delivered` or `Cancelled` it is refused.
3. **Given** a line in `Held`, **When** the move to `Shipped` is checked, **Then** it is refused; `Held` → `Open` is allowed.
4. **Given** a shipment in `Failed`, **When** the move to `Delivered` is checked, **Then** it is allowed; any move out of `Delivered` is refused.
5. **Given** the stored statuses of an order, its lines, and its shipments, **When** the staff badge and the customer label are derived, **Then** each matches the first matching row of the tables in plan.md §6.5 and §6.6.
6. **Given** any write that stores a status value outside its defined set, **When** it is saved, **Then** it is rejected.

---

### User Story 4 - The audit trail cannot be rewritten (Priority: P2)

Stock movements, status history, contact attempts, reservation records, and permission denials
can be added but not changed or removed by the application. Orders are never deleted, and order
lines keep their own copy of name, SKU, size, color, and price.

**Why this priority**: The merchant must be able to explain every stock and status change
(BR-10, constitution IV). A trail the application can edit explains nothing.

**Independent Test**: Connect as the application's ordinary role, insert into each append-only
record, then try to update and delete it.

**Acceptance Scenarios**:

1. **Given** a stock movement written by the application, **When** the application tries to update or delete it, **Then** both are refused.
2. **Given** a status-history row, a contact attempt, or a permission-denial row, **When** the application tries to update or delete it, **Then** both are refused.
3. **Given** a reservation, **When** the application changes its state from `Active` to `Released` or `Consumed`, **Then** the change is allowed; deleting it is refused.
4. **Given** an order, **When** the application tries to delete it, **Then** it is refused.
5. **Given** an order line, **When** the product's name or price later changes, **Then** the line still shows the name, SKU, size, color, and price it was created with.

---

### User Story 5 - Every operational record belongs to exactly one store (Priority: P2)

Each operational record carries the store it belongs to, and links between records cannot
cross stores. A customer phone, a SKU, and an order number are unique inside a store, not
across stores.

**Why this priority**: Any merchant can register (plan.md §5.1, BR-11). Isolation added later
means migrating live data; adding it now costs little.

**Independent Test**: Create two stores and try to link a record of one to a record of the
other, and try to reuse a SKU, phone, or order number within and across stores.

**Acceptance Scenarios**:

1. **Given** two stores, **When** each stores the same SKU, the same customer phone, or the same order number, **Then** all are accepted.
2. **Given** one store, **When** a second variant uses an existing SKU or a second customer uses an existing phone, **Then** it is rejected.
3. **Given** an order in store A, **When** a line, reservation, shipment, or history row of store B is linked to it, **Then** the link is rejected.
4. **Given** a new store, **When** it is created, **Then** its slug and its 4-letter store code are unique across all stores and exactly one default warehouse exists for it.

---

### User Story 6 - The acceptance contract for reservation and shipping exists from day one (Priority: P3)

Scenarios 2, 3, 4, 5, 8, and 9 from plan.md §17 are written now as database tests. They are
marked pending with the week they must pass (week 7 for 2–5, week 10 for 8–9), so the suite
stays green until the operations exist and nobody can quietly drop a scenario.

**Why this priority**: The scenarios are the contract (constitution V). Writing them before
the operations fixes their meaning while the rules are fresh.

**Independent Test**: Run the database test suite. Each of the six scenarios is listed as
pending with its target week, and the suite passes.

**Acceptance Scenarios**:

1. **Given** the database test suite, **When** it runs, **Then** scenarios 2, 3, 4, 5, 8, and 9 each appear as pending and the run passes.
2. **Given** a pending scenario, **When** it is read, **Then** its steps and expected outcomes match plan.md §17 and it names the week it must pass.
3. **Given** the week a scenario is due, **When** its pending mark is removed, **Then** it runs against the real database with no rewrite of its expectations.

### Edge Cases

- A reservation write that would push reserved past physical when two writes race: the second write fails, and no partial balance is stored.
- An order number requested exactly at midnight Cairo time on the first of a month: it belongs to the new month.
- An order line whose variant is later archived: the line keeps its snapshot and stays readable.
- A variant with order history: deleting it is refused; archiving is allowed.
- A store's slug changes: its store code and existing order numbers stay unchanged.
- A shipment set to `Failed`, then `Delivered`: both moves are allowed by the rule table, and neither move touches stock.
- An order where every line is `Cancelled` and nothing shipped: the derived badge and label are both "cancelled"; where something shipped, the order is `OutForDelivery`.
- A deposit amount of zero or above the order total when a deposit is requested: rejected.

## Requirements *(mandatory)*

### Functional Requirements

**Records**

- **FR-001**: The system MUST store every entity listed in plan.md §14 with the fields listed there: store, user, store membership, category, product, product variant, product image, warehouse, inventory, stock movement, customer, order, order item, order counter, inventory reservation, contact attempt, picking record, stock discrepancy, shipment, shipment item, order status history, and permission denial log.
- **FR-002**: Every operational record MUST carry the store it belongs to, linked to that store, and lookups by store MUST be indexed.
- **FR-003**: Links between records MUST stay inside one store: a record cannot reference a record of another store.
- **FR-004**: Records use internal UUID identifiers. The public order number is never used as a link between records.

**Uniqueness**

- **FR-005**: Store slug and store code MUST be unique across all stores. The store code is 4 uppercase letters.
- **FR-006**: SKU MUST be unique per store. Customer phone (E.164) MUST be unique per store. Order number MUST be unique per store.
- **FR-007**: Each store MUST have exactly one default warehouse, and one inventory row per variant per warehouse.
- **FR-008**: A store MUST NOT have more than one owner membership. The store-creation transaction (week 2) writes the owner, so each store ends up with exactly one.

**Inventory integrity**

- **FR-009**: The stored record MUST reject physical quantity below reserved quantity and reserved quantity below zero.
- **FR-010**: The stored record MUST reject a second `Active` reservation for the same order line.
- **FR-011**: Reservation quantity MUST be greater than zero.

**Order number**

- **FR-012**: The system MUST allocate order numbers in the form `{STORE_CODE}-{YYMM}-{sequence}`, where `YYMM` is the year and month in `Africa/Cairo` at creation time and the sequence is at least four digits, zero-padded.
- **FR-013**: The sequence MUST come from one counter row per store and month, locked during allocation. Deriving it from the highest existing order number is forbidden.
- **FR-014**: Allocated numbers MUST never be reused, including after cancellation.

**Statuses**

- **FR-015**: The system MUST define these value sets exactly: order status (`Draft`, `AwaitingConfirmation`, `Ready`, `InFulfillment`, `OutForDelivery`, `Delivered`, `Cancelled`); line status (`Open`, `Held`, `Shipped`, `Cancelled`); shipment status (`HandedOver`, `Delivered`, `Failed`); deposit status (`NotRequested`, `AwaitingTransfer`, `Received`); deposit disposition (`ReturnedManually`, `Kept`, `MovedToNewOrder`); collection status (`Pending`, `Collected`, `Failed`); reservation status (`Active`, `Released`, `Consumed`); order source (`Storefront`, `WhatsApp`, `Instagram`, `Facebook`, `Phone`, `Other`); payment method (`Cod`, `CodWithDeposit`); contact result (`Confirmed`, `Refused`, `NoAnswer`, `WrongNumber`); stock movement type (`Opening`, `Receipt`, `Adjustment`, `ShipmentIssue`, `ReturnInspection`); membership status (`Active`, `Disabled`); history subject (`Order`, `Line`, `Shipment`, `Reservation`).
- **FR-016**: The stored record MUST reject any status or type value outside its set.
- **FR-017**: The system MUST define the allowed moves for order, line, and shipment status as a single rule table matching plan.md §6.1–6.3, with tests covering every allowed and every refused move.
- **FR-018**: The system MUST derive the staff badge (plan.md §6.5) and the customer tracking label (plan.md §6.6) from stored statuses with the precedence those tables give. Neither is stored.
- **FR-019**: The value sets, the rule table, and the derivations MUST be shared by the server and the web app from one definition.

**Audit trail**

- **FR-020**: Stock movements, status history, contact attempts, and permission denials MUST reject update and delete by the application's ordinary role.
- **FR-021**: Reservations MUST reject delete by the application's ordinary role. Their status may change once, one way, from `Active` to `Released` or `Consumed`, with the release time. Nothing else on the row changes (constitution IV).
- **FR-022**: Orders, order lines, shipments, and customers MUST reject delete by the application's ordinary role.
- **FR-023**: Order lines MUST store snapshots of product name, SKU, size, color, catalog unit price, and unit price; the order MUST store snapshots of the customer name, phone, governorate, area, street, and landmark.
- **FR-024**: A variant with order history MUST NOT be deletable.
- **FR-024a**: A store's code, an order's number, and every record's id and store MUST NOT change after the record is created.

**Money**

- **FR-025**: Money amounts MUST be stored as exact decimal values in the store currency, never as floating point. Quantities and amounts that cannot be negative MUST be rejected when negative.
- **FR-026**: When a deposit is requested, its amount MUST be greater than zero and not greater than the order total.

**Contract tests**

- **FR-027**: Database tests for scenarios 2, 3, 4, 5, 8, and 9 MUST exist, run against a real database, and be marked pending with the week they must pass (7 for 2–5, 10 for 8–9).
- **FR-028**: The constraints in FR-005 to FR-016 and FR-020 to FR-024a MUST be covered by database tests that pass this week.
- **FR-029**: Order number allocation MUST be covered by a passing database test that allocates concurrently and checks uniqueness and sequence (the order-number part of scenario 13).

**Out of scope this week** (arrive with their week in plan.md §18)

- Row Level Security policies and the per-request store context (week 2).
- Sign-up, login, and permission checks (week 2).
- Operations that change statuses or stock: confirmation, deposit, reservation, cancellation (week 7); picking, hold, review, packing (weeks 8–9); shipment and handover (week 10). This week provides the records and rules they use.
- Any screen or API endpoint.

### Key Entities *(include if feature involves data)*

Full field lists are in plan.md §14. The relationships that matter for this week:

- **Store**: the tenant. Owns every operational record. Has a unique slug and store code, currency `EGP`, timezone `Africa/Cairo`, shipping fee, low-stock threshold, and the different-reviewer setting.
- **User / Store membership**: a person, and their role in one store (owner flag, status, permission keys).
- **Catalog**: category → product → variant (unique SKU per store) and product images (optionally per color).
- **Warehouse / Inventory**: one default warehouse per store; one balance per variant (physical, reserved).
- **Stock movement**: append-only record of every change to physical quantity.
- **Customer**: one per normalized phone per store.
- **Order**: belongs to a customer; holds source, statuses, deposit and collection fields, totals, and the address snapshot; has a public number.
- **Order item**: one line of an order with its snapshot, price, quantity, line status, and review and packing fields.
- **Order counter**: one row per store and month holding the last sequence.
- **Inventory reservation**: links a line to a variant quantity; at most one active per line.
- **Contact attempt, picking record, stock discrepancy**: records of confirmation calls and preparation events per order or line.
- **Shipment / Shipment item**: what left in one dispatch, with courier, tracking number, agreement, and status.
- **Order status history**: append-only log of every order, line, and shipment status change.
- **Permission denial log**: append-only record of refused actions.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of the impossible stock states in User Story 1 are rejected by the stored record itself, verified by tests that write directly without application code.
- **SC-002**: 1,000 order numbers allocated concurrently for one store produce 1,000 distinct numbers with no duplicates and no gaps.
- **SC-003**: Every pair of current and requested status for orders, lines, and shipments (49 + 16 + 9 pairs) has a test, and each result matches plan.md §6.
- **SC-004**: Every append-only record refuses update and delete from the application's role in 100% of attempts.
- **SC-005**: The full test suite, including the six pending scenarios, passes in CI, and the pending list names scenarios 2, 3, 4, 5, 8, and 9 with their target weeks.
- **SC-006**: Week 2 can start sign-up and store creation without changing any entity defined this week, except additive changes.

## Assumptions

The points below were open readings of plan.md. They are now recorded as decisions in plan.md
§24 and are not reopened in later weeks.

- The full plan.md §14 schema is created this week (E-01), with the review additions in E-08.
- Row Level Security arrives in week 2 with the store context and the API's login role (E-02).
  This week gives every operational record its store link and index.
- Status-changing database functions arrive with their operations (weeks 7–10). This week
  defines the value sets and the allowed-move rule table (E-09).
- Scenarios 2–5 and 8–9 are skipped with their due week until then (E-06).
- The user record holds an authentication reference whose provider is chosen in week 2. This
  week stores it as an opaque value.
- Phone normalization already exists in the shared package and is reused, not rewritten.
