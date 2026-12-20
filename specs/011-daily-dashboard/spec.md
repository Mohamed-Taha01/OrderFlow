# Feature Specification: Daily Dashboard and Store Settings

**Feature Branch**: `011-daily-dashboard`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "Week 11 of plan.md §18 — 'Daily dashboard': counters, shipping fee, reviewer setting, low-stock threshold. (1) An operational counter dashboard for the current store only (plan.md §13.2, §5.1): new orders awaiting confirmation, awaiting a deposit, ready for fulfillment, in fulfillment, on hold, out for delivery, and variants under the low-stock threshold (§9: threshold is a store setting, default 3, shown on the counter dashboard, no external alert). Each counter links to the matching filtered list. No business-intelligence dashboards. Counters are computed on the server, scoped by the caller's store through withTenant. (2) A store settings screen under the `settings.manage` permission (§10): store identity (name, logo, primary color, default language — slug and store code rules from §13.1/§11.3 stay as they are), the flat shipping fee (≥ 0, numeric(12,2), copied onto new orders only, never changing existing orders, §7.1), the low-stock threshold, and `require_different_reviewer` (§10, BR-08, off by default; when on, review is rejected for the current preparer — already enforced by fulfillment in week 9, now editable). The store columns already exist from week 1 (§14 Store); the store creation form already fills the defaults (§13.1). A member without `settings.manage` is refused with 403 and a permission_denials row. Arabic RTL and English LTR admin text. Closes the week-11 slice of §21 Definition of Done; scenario 10 (review with the different-reviewer setting) should be exercised through the setting being changed from the screen."

**Source of truth**: plan.md §5.1 (operational counter dashboard, flat shipping fee that may be zero, store identity), §5.2 (no reports or analytics), §6.1 (order status), §6.2 (line `Held`), §6.4 (deposit status), §6.5 (staff badge), §7.1 (fee copied onto the order), §9 (available = physical − reserved; low-stock threshold, default 3, on the counter dashboard, no external alert), §10 (`settings.manage`, `require_different_reviewer`, permission-denial log), §13.1 (defaults filled at store creation, slug and store code), §13.2 (the counter list), §14 (Store columns), §15 (BR-08), §17 (scenarios 10, 12), §18 week 11, §21, §24 (E-08, E-09, E-15, E-20). Earlier weeks: `specs/002-store-onboarding` (permissions, denial log, store creation defaults), `specs/003-product-catalog` (variants, stock), `specs/004-storefront` (the storefront's low-stock label uses the same threshold), `specs/005-storefront-checkout` (fee on the quote; checkout refused when the fee changed), `specs/006-admin-orders` (order list and filters), `specs/009-fulfillment-close` (review rule that reads the reviewer setting).

## Clarifications

### Session 2026-12-20

- Q: Is store identity editing (name, logo, primary color, default language) in week 11? → A: No. Week 11 is the counters and the three settings named in §18: shipping fee, low-stock threshold, and the different-reviewer setting. Store identity editing moves to week 12, in the open.

## User Scenarios & Testing *(mandatory)*

This week's users are the owner, who opens the admin each morning and wants to know what needs
attention, and the staff who work through that list. Until now the admin opened on a welcome page
with the store address. This week it opens on a short set of counters: what is waiting for a call,
what is waiting for money, what is ready to prepare, what is stuck, what is on the road, and which
variants are running out. Each number is a door to the list behind it.

The owner can also, for the first time, change three store settings that were fixed at creation:
the flat shipping fee, the low-stock threshold that drives the stock counter and the storefront's
"only N left" label, and whether a different person must review what someone prepared.

### User Story 1 - The owner sees today's work at a glance (Priority: P1)

A member opens the admin and lands on the dashboard. They see seven counters for their own store
only: new orders awaiting confirmation, orders awaiting a deposit, orders ready for fulfillment,
orders in fulfillment, orders on hold, orders out for delivery, and variants under the low-stock
threshold. Each counter shows a number and a label in the member's language. Selecting a counter
opens the matching list already filtered, and the list holds exactly as many entries as the
counter said.

**Why this priority**: It is the week's named output and the first screen of every working day.
It turns the order cycle built in weeks 5–10 into a daily routine.

**Independent Test**: Seed a store with orders in each state, one order with a held line, and a
few variants around the threshold. Open the dashboard and compare each number with the seed;
select each counter and compare the list length with the number. Seed a second store and confirm
none of its records changes the first store's numbers.

**Acceptance Scenarios**:

1. **Given** a store with two storefront orders `AwaitingConfirmation` without a deposit request
   and one `Draft`, **When** the owner opens the dashboard, **Then** "awaiting confirmation" shows
   2 (drafts are not counted).
2. **Given** an order `AwaitingConfirmation` with a deposit requested and not received, **When**
   the dashboard loads, **Then** it is counted under "awaiting deposit" and not under "awaiting
   confirmation".
3. **Given** three `Ready` orders, two `InFulfillment` orders, and one `OutForDelivery` order,
   **When** the dashboard loads, **Then** "ready for fulfillment" shows 3, "in fulfillment" shows
   2, and "out for delivery" shows 1.
4. **Given** an `InFulfillment` order with one `Held` line, **When** the dashboard loads, **Then**
   "on hold" counts it once, whatever the number of held lines.
5. **Given** a threshold of 3 and active variants with 0, 2, 3, and 4 units available, **When**
   the dashboard loads, **Then** the low-stock counter shows 3 (available at or below the
   threshold, including zero).
6. **Given** the dashboard shows 4 under "ready for fulfillment", **When** the member selects that
   counter, **Then** the order list opens filtered to those orders and shows exactly 4.
7. **Given** two stores, **When** a member of store A opens the dashboard, **Then** no order or
   variant of store B is counted (scenario 12).
8. **Given** the counters are on screen, **When** another member confirms an order, **Then** the
   numbers update no later than the next refresh described in FR-006, without the member reloading
   the page.

---

### User Story 2 - The owner sets the shipping fee (Priority: P1)

A member with `settings.manage` opens the store settings and changes the flat shipping fee, for
example from 0 to 60 EGP. New storefront quotes and new orders use 60. Orders already created keep
the fee they were created with. A customer who had a quote at the old fee is asked to review the
new total before ordering, as checkout already does since week 5.

**Why this priority**: The fee is on every order. It was fixed at zero when the store was created,
so a merchant who charges delivery cannot sell correctly until it can be changed.

**Independent Test**: Create an order, change the fee, then create a second order. The first
keeps its fee and total; the second uses the new fee. A checkout started on the old quote is
refused with the fee-changed answer.

**Acceptance Scenarios**:

1. **Given** a fee of 0 and an existing order, **When** the owner sets the fee to 60.00 and saves,
   **Then** the settings show 60.00, the next storefront quote shows 60.00, and the existing order
   still shows 0.00 and its original total.
2. **Given** a customer holding a quote at the old fee, **When** they place the order after the
   change, **Then** checkout is refused with the fee-changed reason and the customer sees the new
   total before trying again.
3. **Given** the fee form, **When** the owner enters a negative number, more than two decimals,
   letters, or an amount above the money limit, **Then** the save is refused with a message on the
   field and nothing changes.
4. **Given** the fee form, **When** the owner enters 0, **Then** it is accepted (a free-delivery
   store).
5. **Given** a manual order being created, **When** the fee changed a moment before, **Then** the
   manual order uses the fee in force when it is created.

---

### User Story 3 - The owner sets the low-stock threshold (Priority: P2)

A member with `settings.manage` changes the low-stock threshold, for example from 3 to 5. The
dashboard's low-stock counter and the storefront's "only N left" label both follow the new value.

**Why this priority**: It feeds one counter and the storefront label. The default of 3 works
until the merchant wants a different warning point.

**Independent Test**: With variants at 4 and 6 units available, change the threshold from 3 to 5
and confirm the counter goes from 0 to 1 and the storefront shows the low label on the 4-unit
variant.

**Acceptance Scenarios**:

1. **Given** a threshold of 3 and a variant with 4 available, **When** the owner sets 5 and saves,
   **Then** the low-stock counter includes that variant and the storefront shows its low label.
2. **Given** the threshold form, **When** the owner enters a negative number, a fraction, or a
   value above the allowed maximum, **Then** the save is refused with a message on the field.
3. **Given** a threshold of 0, **When** the dashboard loads, **Then** only variants with nothing
   available are counted.

---

### User Story 4 - The owner requires a different reviewer (Priority: P2)

A member with `settings.manage` turns on "reviewer must be a different person". From then on, the
member who is the current preparer of an order cannot review its lines, even with
`fulfillment.review`; another member with that permission can. Turning it off restores the
default, where the preparer may review (scenario 10).

**Why this priority**: The rule has been enforced since week 9, but the switch had no screen, so
the store could not use it.

**Independent Test**: Run scenario 10 through the screen: with the setting off, the preparer
reviews successfully; turn it on from the settings screen; the same preparer is refused; a second
member with the review permission succeeds; a member without the permission is refused and the
denial is logged.

**Acceptance Scenarios**:

1. **Given** the setting off, **When** the preparer, who holds `fulfillment.review`, reviews a
   picked line, **Then** the review is recorded.
2. **Given** the owner turned the setting on from the settings screen, **When** the current
   preparer tries to review, **Then** the review is refused with a message that a different person
   must review.
3. **Given** the setting on, **When** another member with `fulfillment.review` reviews, **Then**
   the review is recorded.
4. **Given** the setting on and a line under review, **When** the owner turns it off, **Then** the
   next review attempt by the preparer is accepted.

---

### User Story 5 - A member without the permission cannot change settings (Priority: P1)

A member without `settings.manage` does not see the settings entry in the admin navigation. If
they reach the settings address anyway, they see a not-allowed message. If they send a change
directly, it is refused and the denial is written to the permission-denial log. They still see the
dashboard counters.

**Why this priority**: Settings change money on every future order and the review rule. The
permission must hold on the server, not only in the menu (§10, constitution II).

**Independent Test**: As a member with every permission except `settings.manage`, send a change
to the fee; confirm the refusal, the unchanged fee, and the new denial row.

**Acceptance Scenarios**:

1. **Given** a member without `settings.manage`, **When** they send a change to any setting,
   **Then** it is refused as forbidden, nothing changes, and one permission-denial row is written.
2. **Given** the same member, **When** they open the admin, **Then** the dashboard loads and the
   settings entry is not shown.
3. **Given** a disabled member, **When** they request the dashboard or the settings, **Then** the
   request is refused as for every other admin request.
4. **Given** a member of store A with `settings.manage`, **When** they try to change store B's
   settings by any means, **Then** only store A can be affected (scenario 12).

---

### Edge Cases

- An order moves between states while the dashboard is open: the numbers can be briefly behind;
  the list opened from a counter is always current, so a counter and its list can differ for a
  moment, and both agree after the next refresh.
- An order whose only held line was cancelled or returned to `Open` leaves "on hold".
- An order with a held line is also counted in its status counter (for example "in fulfillment"):
  "on hold" overlaps the status counters and is not added to them.
- An order with a `Failed` shipment that is still `OutForDelivery` is counted under "out for
  delivery".
- An order in fulfillment with some lines already shipped (partially shipped) stays under "in
  fulfillment" until it moves to `OutForDelivery`.
- `Delivered`, `Cancelled`, and `Draft` orders are on no counter.
- Archived variants, and variants of archived products, are never in the low-stock counter: they
  cannot be sold.
- A variant with no stock row yet (never received) counts as zero available, and so is low.
- A counter at zero still shows, with 0, so the screen keeps its shape.
- A store with no orders and no products: every counter shows 0 and nothing fails.
- Two members save settings at the same time: the later save wins; each setting saved is whole and
  valid.
- The fee changes while an order is in a manual-order form: the order uses the fee in force when
  it is created, and the form shows the fee from the server, not a value the browser kept.
- The threshold is changed: the storefront label and the counter follow it on their next load; no
  alert, email, or message is sent.
- The reviewer setting is turned on while the preparer already reviewed some lines: earlier reviews
  stay; only later review attempts are checked.

## Requirements *(mandatory)*

### Functional Requirements

**Dashboard**

- **FR-001**: The admin MUST open on a dashboard for the member's current store, showing seven
  counters: awaiting confirmation, awaiting deposit, ready for fulfillment, in fulfillment, on
  hold, out for delivery, and low-stock variants.
- **FR-002**: The order counters MUST be defined as:
  - Awaiting confirmation: orders `AwaitingConfirmation` without a deposit that is requested and
    not received.
  - Awaiting deposit: orders `AwaitingConfirmation` with a deposit requested and not received.
  - Ready for fulfillment: orders `Ready`.
  - In fulfillment: orders `InFulfillment`.
  - On hold: orders not `Delivered` or `Cancelled` with at least one line `Held`, each order once.
  - Out for delivery: orders `OutForDelivery`.
- **FR-003**: The low-stock counter MUST count active variants of non-archived products whose
  available quantity (physical minus reserved) is at or below the store's low-stock threshold,
  the same rule the storefront uses for its low label.
- **FR-004**: Every counter MUST be computed on the server from the current data of the caller's
  store only. The browser never adds, derives, or caches a count as the truth.
- **FR-005**: Each counter MUST link to a list filtered to exactly the records it counts: the five
  order counters and "on hold" to the order list with the matching filter, and the low-stock
  counter to a product or stock list filtered to low-stock variants. The order list MUST gain the
  filters needed for "awaiting deposit" and "on hold", which the status filter alone cannot
  express.
- **FR-006**: The dashboard MUST refresh its counters when it is opened, when the window regains
  focus, and at a fixed interval while open (at most one minute), with a visible loading state the
  first time and an error state with a retry if the counters cannot be loaded.
- **FR-007**: Every active member of the store MUST see the dashboard, whatever their permissions.
  A counter whose list the member cannot open is shown without a link.
- **FR-008**: The dashboard MUST show only these counters: no charts, revenue, trends, rankings,
  or exports (§5.2, §13.2).

**Settings**

- **FR-009**: A member with `settings.manage` MUST be able to view and change the flat shipping
  fee, the low-stock threshold, and the different-reviewer setting of their store.
- **FR-010**: The shipping fee MUST be a non-negative amount in EGP with at most two decimals and
  within the money limit used for prices. Zero is allowed.
- **FR-011**: A fee change MUST apply only to quotes and orders created after it. Existing orders
  MUST keep their stored fee, subtotal, total, and balance. A checkout based on a quote with the
  old fee MUST be refused with the existing fee-changed answer.
- **FR-012**: The low-stock threshold MUST be a whole number from 0 to 1000. The dashboard's
  low-stock counter and the storefront's low-stock label MUST both use it.
- **FR-013**: The different-reviewer setting MUST default to off. When on, a review by the current
  preparer of the order MUST be refused; when off, the preparer may review with
  `fulfillment.review` (BR-08). The rule is checked at the moment of review, against the setting
  in force then.
- **FR-014**: Every settings change MUST be validated on the server with the same rules the form
  uses, and refused as a whole when any field is invalid.
- **FR-015**: A settings change without `settings.manage` MUST be refused as forbidden and MUST
  write one permission-denial row. Reading the settings screen MUST also require
  `settings.manage`.
- **FR-016**: The store a setting applies to MUST come from the member's session. No request
  carries a store id or a slug to choose which store to change.

**Interface**

- **FR-017**: The admin navigation MUST show "Dashboard" to every member and "Settings" only to
  members with `settings.manage`.
- **FR-018**: All dashboard and settings text MUST exist in Arabic and English, follow the
  locale's direction, and show amounts in EGP with the store's number format.
- **FR-019**: The settings form MUST show a loading state, field-level validation messages, a
  saving state, a success confirmation, and an error message when the save fails.

### Key Entities *(include if feature involves data)*

- **Store settings**: the store's flat shipping fee, low-stock threshold, and different-reviewer
  switch. These already exist on the store record from week 1 (§14). Identity, slug, store code,
  currency, and timezone are not changed here.
- **Dashboard counters**: seven numbers computed on request for one store. Nothing is stored.
- **Permission denial**: the existing append-only log row, written when a settings change is
  refused.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For a seeded store, every counter equals the number of records in the list it opens,
  in 100% of the seven counters.
- **SC-002**: The dashboard shows its counters within 2 seconds of opening for a store with
  10,000 orders and 2,000 variants.
- **SC-003**: The owner changes the shipping fee and sees it on a new storefront quote in under
  1 minute, with no existing order changed.
- **SC-004**: Scenario 10 passes end to end with the setting changed from the settings screen.
- **SC-005**: 100% of settings changes attempted without `settings.manage` are refused and logged.
- **SC-006**: No record of another store affects any counter or setting (scenario 12).
- **SC-007**: The owner can answer "what needs attention today?" from one screen in under
  10 seconds, without opening a list.

## Assumptions

- Counters follow order status and the held-line fact, not the staff badge of §6.5. The badge
  picks one label per order; the counters need each order on the counter that names its next
  action, so "on hold" overlaps the status counters and partially shipped orders stay under "in
  fulfillment".
- "New orders awaiting confirmation" excludes drafts: a draft is incomplete and cannot be confirmed
  (§6.1).
- "Under the low-stock threshold" means at or below it, matching the storefront label built in
  week 4, so the two never disagree about the same variant.
- Counters refresh by polling. Live push is not required for a store run by a handful of people.
- Settings changes keep no separate history: §14 names no settings log, and the fee in force is
  copied onto each order.
- Two members saving at once: the later save wins.
- Store identity editing (name, logo, primary color, default language, and the description and
  contact details of §5.1) moves to week 12. The slug, store code, currency, and timezone stay
  fixed; changing the slug moves the storefront address and is not named in the week plan.
- The welcome content of the current store home page (storefront address, copy and open) stays
  available on the dashboard.
- No external alerts: no email, SMS, or push for low stock (§9).
