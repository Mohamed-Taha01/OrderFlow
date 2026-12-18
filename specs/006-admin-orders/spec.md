# Feature Specification: Admin Orders Register and Manual Orders

**Feature Branch**: `006-admin-orders`

**Created**: 2026-12-18

**Status**: Draft

**Input**: User description: "Week 6 of plan.md §18: Admin orders register. Merchant staff see the store's orders in the admin (list and detail per plan.md §13.4: search by order number, phone, and SKU; filters for status, source/channel, and date; detail shows customer, lines, source, order status, deposit, collection, shipments, and the timeline/status history, with the employee badge from §6.5). Staff with `orders.create_manual` create a manual order (§7.1): source WhatsApp, Instagram, Facebook, Phone, or Other; customer lookup by phone inside the store (`customers.read`, phone normalized per §11.1) that fills name and attaches to the existing customer or creates one; delivery address (governorate from the Egypt list, area, street, optional landmark); lines from published variants with server-calculated prices, an optional manual unit price that requires a reason and keeps the catalog price on the snapshot; flat shipping fee from store settings; order number assigned at creation. An incomplete manual order is saved as `Draft` with its list of missing fields; a complete one is `AwaitingConfirmation`. While `Draft` or `AwaitingConfirmation`, a member with `orders.create_manual` can correct name, phone, address, and lines (remove a line, lower quantity, add a line from a published variant), prices recalculated on the server, and a Draft that becomes complete moves to `AwaitingConfirmation`. Every creation and status change writes a status-history row in the same transaction. No reservation, no confirmation, no deposit or cancellation operations (those are week 7). Arabic default UI with English, RTL/LTR."

**Source of truth**: plan.md §5.1 (manual orders, source required, `Draft` with missing fields), §6.1 (`Draft` and `AwaitingConfirmation`), §6.5 (employee badge), §7.1 (creation, required fields, sources, edits before confirmation, manual price with reason), §10 (`orders.create_manual`, `customers.read`), §11.1 (phone), §11.2 (number at creation, including a draft), §13.4 (orders list and detail), §14 (customer, order, order item, status history), §15 (BR-04, BR-07, BR-10, BR-11, BR-12, BR-17), §17 (scenarios 1, 11, 12, 13), §18 week 6, §21, §24 (E-03, E-05, E-07, E-08, E-09, E-10, E-14). Earlier weeks: `specs/001-data-model` (order tables, completeness and price-reason constraints, `allocate_order_number`), `specs/002-store-onboarding` (members, permission boxes, denial log, shipping fee), `specs/003-product-catalog` (variants, published state, prices), `specs/005-storefront-checkout` (storefront orders, customer per phone, creation in one transaction).

## Clarifications

### Session 2026-12-18

- Q: Who can see the orders list and details, and does searching orders by phone need `customers.read`? → A: Every active member of the store sees the list and details and can search by phone. `customers.read` governs only the customer lookup in the order form (name and order count). Pickers need the register from week 8.
- Q: Before confirmation, may staff raise a line's quantity (plan.md §7.1 says "removed or its quantity lowered")? → A: Yes. Any quantity within the limit while `Draft` or `AwaitingConfirmation`; nothing is reserved yet, and confirmation in week 7 checks availability. Recorded as decision E-16 in plan.md §24.
- Q: When staff type a different name for a known phone, what happens to the customer record's name? → A: The customer record takes the name staff typed, on a new manual order or a correction. A storefront order still never changes it.

## User Scenarios & Testing *(mandatory)*

This week's users are the store's staff. Most orders in the pilot still arrive on WhatsApp,
Instagram, Facebook, or a phone call. A moderator types them into the admin while talking to the
customer, often before every detail is known. Storefront orders from week 5 are already stored;
this week staff can see them.

The owner is the second user. They want one register of every order, whatever its source, that
they can search by the number a customer quotes, by the customer's phone, or by the SKU of a piece.

Confirmation, deposit, reservation, and cancellation arrive in week 7. This week ends with orders
that are `Draft` or `AwaitingConfirmation`, complete and correct, and ready to be confirmed.

### User Story 1 - Staff see every order of the store in one list (Priority: P1)

A staff member opens Orders in the admin. They see the store's orders, newest first: number,
date, customer name, phone, source, number of active lines, total, and the employee badge. They search by
order number, phone, or SKU, and filter by status, source, and date range.

**Why this priority**: The register is the week's output (plan.md §18) and closes the admin half
of scenario 1: the storefront order "appears in admin with its public number".

**Independent Test**: In a store with a storefront order and two manual orders (one `Draft`), open
Orders; search `RUNX-2612-0001`, then `01012345678`, then a SKU on one order; filter by source
`WhatsApp`, by status `Draft`, and by today's date. Each search and filter shows exactly the
matching orders. A member of another store sees none of them.

**Acceptance Scenarios**:

1. **Given** a store with orders, **When** a member opens Orders, **Then** the list shows that store's orders only, newest first, in pages, with number, creation date and time in the store's timezone, customer name, phone, source, number of active lines, total, and badge.
2. **Given** an order number typed in full or in part, in any letter case, **When** the member searches, **Then** the orders whose number contains it are shown.
3. **Given** a phone in any accepted form (`01012345678`, `+20 10 1234 5678`, Arabic-Indic digits), **When** the member searches, **Then** it is normalized and the orders with that phone are shown.
4. **Given** a SKU, **When** the member searches, **Then** the orders with a line whose SKU contains it, in any letter case, are shown.
5. **Given** filters for status, source, and a date range, **When** the member applies one or more, **Then** only orders matching all of them are shown, the date read as calendar days in the store's timezone.
6. **Given** no order matches, **When** the list shows, **Then** it says so and offers to clear the search and filters.
7. **Given** a storefront order created in week 5, **When** the list shows, **Then** it is there with source `Storefront` and the badge "Awaiting confirmation".

---

### User Story 2 - Staff open an order and see all of it (Priority: P1)

From the list, the staff member opens an order. They see the number, badge, source, and creation
time and author; the customer's name and phone; the delivery address; the lines with photo,
product name, SKU, size, color, quantity, unit price, line total, and line status; the subtotal,
shipping fee, total, and balance due; the deposit and collection state; shipments; the notes; for
a draft, what is missing; and the timeline of what happened to the order, who did it, and when.

**Why this priority**: Staff confirm, prepare, and ship from this screen in the next weeks
(plan.md §13.4). Scenario 1 needs the variant snapshot visible in admin.

**Independent Test**: Open a storefront order and a manual order with a manual price. The detail
shows the snapshot (name, SKU, size, color, price as at creation, even after the merchant renamed
the product and changed its price), the catalog price beside the manual price with its reason, the
deposit "not requested", collection "pending", no shipments, and a timeline that starts with the
creation.

**Acceptance Scenarios**:

1. **Given** an order, **When** its detail opens, **Then** it shows every field in the story above, and the lines show the snapshots taken at creation or at the last edit, not the catalog's current values.
2. **Given** a line with a manual unit price, **When** the detail shows it, **Then** the catalog price and the reason are shown beside the price charged.
3. **Given** a `Draft`, **When** the detail opens, **Then** it lists each missing item in the member's language.
4. **Given** an order's history, **When** the timeline shows, **Then** every entry has the time, the author (or "customer" for a storefront creation), and what changed, oldest to newest.
5. **Given** an order of another store, by id or by number, **When** a member asks for it, **Then** the answer is "not found", the same as an order that does not exist.
6. **Given** an order this week, **When** the detail shows the deposit, collection, and shipments, **Then** they are read-only; the actions that change them arrive in weeks 7 and 10.

---

### User Story 3 - A moderator types in an order from WhatsApp, Instagram, Facebook, or a call (Priority: P1)

A member with `orders.create_manual` starts a new order. They pick the source. They type the
customer's phone; if the store already knows that phone, the customer's name is filled in. They
type or correct the name, pick the governorate, type the area, street, and an optional landmark
and notes. They add lines by searching the store's products and choosing a size and color with a
quantity. The price comes from the catalog; they may type a different unit price with a reason.
The screen shows subtotal, the store's shipping fee, and total, as the store computes them. They
save. The order gets its number at once and is `AwaitingConfirmation`.

**Why this priority**: Manual orders are most of the pilot's volume (plan.md §5.1, §7.1). This is
the week's core.

**Independent Test**: As a member with `orders.create_manual` and `customers.read`, create a
WhatsApp order for `01012345678` (a known customer), 2 × black M at 450 with a fee of 50, and one
white S at a manual price of 300 (catalog 350) with the reason "returning customer". The order is
`AwaitingConfirmation` with source `WhatsApp`, a number under the store's code, subtotal 1,200,
total 1,250, attached to the existing customer, the white S line keeping catalog 350 and unit 300
with its reason, one creation history row naming the member, and no reservation.

**Acceptance Scenarios**:

1. **Given** a complete manual order, **When** the member saves it, **Then** it is stored as `AwaitingConfirmation` with the chosen source, the member as author, a public number from the store's counter, cash on delivery, deposit not requested, collection pending, and balance due equal to total.
2. **Given** the source list, **When** the member picks a source, **Then** only `WhatsApp`, `Instagram`, `Facebook`, `Phone`, and `Other` are offered; `Storefront` cannot be chosen, and an order with no source cannot be saved (BR-12).
3. **Given** a line, **When** it is saved, **Then** the store sets its unit price from the catalog (variant price when set, otherwise the product's base price) and snapshots name, SKU, size, color, and catalog price; a price, total, or fee sent by the screen is not trusted.
4. **Given** a manual unit price, **When** it differs from the catalog price, **Then** a reason is required, the line keeps both prices and the reason, and the totals use the manual price; with no reason the save is refused with a message on that line.
5. **Given** the store's flat shipping fee, **When** the order is saved, **Then** the fee is copied onto the order and the total is subtotal plus fee.
6. **Given** a variant that is not published, archived, or of another store, **When** the member tries to add it, **Then** it is not offered, and a save naming it is refused as not found.
7. **Given** a saved manual order, **When** stock is read, **Then** physical and reserved quantities are unchanged and no reservation exists.
8. **Given** the line picker, **When** the member chooses a size and color, **Then** the screen shows its current available quantity for information; a quantity above it is still allowed, because confirmation in week 7 decides.

---

### User Story 4 - An order taken before every detail is known is saved as a draft (Priority: P1)

The customer on WhatsApp has sent the items but not yet the address. The moderator saves what
they have. The order is saved as `Draft` with its number and the list of what is missing. Later
they open it, fill in the rest, and save; the order becomes `AwaitingConfirmation`.

**Why this priority**: plan.md §6.1 and §7.1: an incomplete manual order is saved as `Draft`, not
refused. Moderators otherwise keep half-orders in chat.

**Independent Test**: Save a manual order with source `Instagram`, a phone, one line, and no
address. It is `Draft`, numbered, with missing "governorate, area, street", and a creation history
row to `Draft`. Fill in the address and save: it is `AwaitingConfirmation`, with a second history
row `Draft` → `AwaitingConfirmation` naming the member, and the same number.

**Acceptance Scenarios**:

1. **Given** a manual order with a source but missing any of name, phone, governorate, area, street, or a line, **When** the member saves it, **Then** it is stored as `Draft` with each missing item recorded, and it receives its public number (plan.md §11.2).
2. **Given** a draft, **When** the member completes the missing items and saves, **Then** the order becomes `AwaitingConfirmation` in the same save, the missing list is emptied, and one history row records the change and its author.
3. **Given** a draft, **When** the member saves it still incomplete, **Then** it stays `Draft` with the updated missing list and writes no status change.
4. **Given** a draft with a phone, **When** it is saved, **Then** it is attached to the store's customer for that phone, created if needed; a draft with no phone has no customer until a phone is given.
5. **Given** a field that is present but invalid (a phone that is not an Egyptian mobile after normalization, a governorate not on the list, a quantity of 0, a name over the length limit), **When** the member saves, **Then** the save is refused with that field's message; an invalid value is never stored as "missing".
6. **Given** a draft, **When** the list shows it, **Then** its badge is "Draft", and it can be found by the filter for `Draft`. A draft is never on the ready list (plan.md §6.1).

---

### User Story 5 - Staff correct an order before it is confirmed (Priority: P1)

The customer calls back: the phone was mistyped, the street is different, one item is not wanted,
and they want one more. While the order is `Draft` or `AwaitingConfirmation`, a member with
`orders.create_manual` corrects the name, phone, address, notes, and lines. This applies to
storefront orders too. After the order is `Ready` nothing of this can change.

**Why this priority**: Scenario 11 and plan.md §7.1. In week 7 a short line is removed before
confirming again; that removal is built now.

**Independent Test**: On an `AwaitingConfirmation` storefront order, change the phone, change the
street, remove one line, lower another from 3 to 1, raise a third, and add a new line. The order keeps its number
and source; the removed line stays on record as cancelled and out of the totals; the totals are
recomputed by the store; the order now belongs to the customer of the new phone; the timeline shows
each change with its author. Then set the order to `Ready` directly in the test database: every
edit is refused.

**Acceptance Scenarios**:

1. **Given** an order in `Draft` or `AwaitingConfirmation`, **When** a member with `orders.create_manual` changes the name, phone, governorate, area, street, landmark, or notes, **Then** the order keeps the new values and the timeline records who changed which part and when.
2. **Given** a corrected phone, **When** it is saved, **Then** it is normalized, and the order is attached to the store's customer with that phone, created if needed.
3. **Given** a line on such an order, **When** the member removes it, **Then** the line is kept on record with the status `Cancelled`, it no longer counts in the totals, a line history row records the removal and its author. A `Draft` may lose its last line and stays `Draft` (missing a line); the last line of an `AwaitingConfirmation` order cannot be removed, because an order never moves back to `Draft` (plan.md §6.1). Dropping such an order is a cancellation (week 7).
4. **Given** a line, **When** the member lowers or raises its quantity, **Then** the line total and order totals are recomputed by the store.
5. **Given** a line, **When** the member raises its quantity, **Then** it is allowed up to the limit in FR-020, because nothing is reserved before confirmation; the totals are recomputed by the store (Clarifications).
6. **Given** a new line, **When** the member adds it, **Then** it must be a published variant of the store, it is priced and snapshotted as in US3, and a manual price still requires a reason.
7. **Given** an edit, **When** it is saved, **Then** the line prices are recalculated from the catalog at that moment except lines with a manual price, the store's current shipping fee is applied, and the totals are recomputed.
8. **Given** an `AwaitingConfirmation` order, **When** an edit would leave a required field empty, **Then** the save is refused; an order never goes back from `AwaitingConfirmation` to `Draft` (plan.md §6.1).
9. **Given** an order in `Ready` or any later status, or `Cancelled`, **When** any member tries to change its customer, address, or lines, **Then** the change is refused and nothing is written (BR-07, scenario 11).
10. **Given** two members editing the same order at once, **When** the second saves, **Then** the save is refused as out of date and the member is shown the current order, so neither edit is lost silently.

---

### User Story 6 - Staff find a customer by phone while typing an order (Priority: P2)

While creating or correcting an order, a member with `customers.read` types a phone. If the store
knows it, the screen shows the customer's name and how many orders they have, and fills the name.
A member without `customers.read` can still type a phone; the order still attaches to the right
customer, but the screen shows nothing about them.

**Why this priority**: Duplicate customers are a listed risk (plan.md §11.1, §19), and a known
name saves the moderator time. The order is correct without it, so it is P2.

**Independent Test**: As a member with `customers.read`, type `+20 10 1234 5678` for a known
customer: the name and order count appear. As a member without it, the lookup is refused and
logged, and saving the order still attaches it to the same customer. Type the same phone as a
member of another store: nothing is found.

**Acceptance Scenarios**:

1. **Given** a phone in any accepted form, **When** a member with `customers.read` looks it up, **Then** the phone is normalized and the store's customer with that phone is shown with name and number of orders, or "new customer" when none exists.
2. **Given** a member without `customers.read`, **When** a lookup is attempted, **Then** it is refused with a 403 and a permission-denial row is written; the order form still works.
3. **Given** a known customer, **When** the member types a different name on the order, **Then** the order keeps the name typed, and the customer record takes that name too; a storefront order still never changes it (Clarifications).
4. **Given** the same phone in another store, **When** a member looks it up, **Then** nothing of the other store is shown (scenario 12).

---

### User Story 7 - The admin order screens read in Arabic or in English (Priority: P2)

The list, detail, and order form follow the admin language: Arabic right to left by default,
English left to right.

**Why this priority**: The admin is used by Arabic-speaking moderators, and the badge and status
names must be the same words on every screen (plan.md §6.5, E-09).

**Independent Test**: Go through the list, a detail, and a draft-then-complete manual order in
Arabic and in English, at phone width and desktop width.

**Acceptance Scenarios**:

1. **Given** Arabic, **When** the screens show, **Then** every interface text, badge, source, status, missing-field name, and governorate is in Arabic, right to left, with amounts in Egyptian pounds and dates in the store's timezone.
2. **Given** English, **When** the same screens show, **Then** the interface text is in English, left to right; product names, notes, and addresses stay as typed.
3. **Given** a phone number, order number, or SKU, **When** the page is right to left, **Then** it reads left to right.

---

### Edge Cases

- The moderator taps "save" twice on a new order, or the network drops and they retry: one order is created with one number.
- A draft saved and abandoned: it keeps its number forever; numbers are never reused (BR-17). Cancelling a draft arrives in week 7.
- A variant added to a draft is archived or unpublished before the draft is completed: the line stays and is shown as no longer for sale; the order may still become `AwaitingConfirmation`, and confirmation in week 7 revalidates it (plan.md §7.3 step 2). A new line can never use it.
- The merchant changes a product's price after a line was added: the stored line keeps its snapshot until the order is next edited, when catalog-priced lines are repriced (US5 scenario 7). The screen shows the new totals before saving.
- The store's shipping fee changes between creation and an edit: the edit applies the current fee, shown before saving.
- The same variant is added twice: the form merges it into one line with the quantities added, unless the two carry different unit prices. The store refuses two lines of one variant at the same price, so a merge never depends on the screen alone.
- A manual price of 0 (a gift): allowed with a reason. A negative price: refused.
- A manual price equal to the catalog price: treated as no manual price; no reason needed.
- The phone typed belongs to a customer who has orders in `Cancelled` only: still the same customer.
- A phone changed on an order to another known customer's phone: the order moves to that customer; the first customer's other orders are untouched.
- A member is disabled while the order form is open: the save is refused, as every request of a disabled member is (constitution II).
- A member without `orders.create_manual` opens the order list: they see the orders but no "new order" or edit actions; a direct request to create or edit is refused and logged.
- Text of only spaces counts as empty; leading and trailing spaces are trimmed; text above the limits is refused with a message, not cut.
- Search with text that is neither a number, a phone, nor a SKU: no results, no error.
- A month with more than 9,999 orders: the number grows to five digits and search still finds it (plan.md §11.2).

## Requirements *(mandatory)*

### Functional Requirements

**Orders list**

- **FR-001**: Every active member of a store MUST be able to see that store's orders list and order detail. No permission box is needed to view orders or to search the list by phone; `customers.read` governs only the customer lookup in the order form (FR-023, Clarifications).
- **FR-002**: The list MUST show the store's orders newest first, in pages of 25, with number, creation date and time in the store's timezone, customer name, phone, source, number of active lines, total, and the employee badge (plan.md §6.5).
- **FR-003**: The list MUST be searchable by order number (full or part, any case), by phone (normalized by the shared phone rule before searching), and by SKU (on any line of the order), from one search box.
- **FR-004**: The list MUST be filterable by order status (one or more), source (one or more), and a creation date range read in the store's timezone. Search and filters MUST combine, and MUST be kept in the page address so a filtered list can be reloaded or shared with a colleague in the same store.
- **FR-005**: The badge MUST be computed by the shared badge rule (E-09), never stored, and MUST show the same text on the list and the detail.

**Order detail**

- **FR-006**: The detail MUST show the number, badge, order status, source, creation time and author (or "customer" for a storefront order), the customer's name and phone as stored on the order, the delivery address, the notes, the lines with their snapshots and line status, subtotal, shipping fee, total, balance due, deposit state, collection state, shipments, and, for a draft, the missing items (plan.md §13.4).
- **FR-007**: A line with a manual unit price MUST show its catalog price and the reason beside the price charged.
- **FR-008**: The detail MUST show a timeline built from the order's history: creation, each status change of the order or a line, and each edit, each with time, author, and what changed, oldest first.
- **FR-009**: Deposit, collection, and shipments MUST be read-only this week.

**Manual order creation**

- **FR-010**: A member with `orders.create_manual` MUST be able to create an order with a source from `WhatsApp`, `Instagram`, `Facebook`, `Phone`, `Other`. `Storefront` MUST be refused for a manual order, and a source MUST always be present (BR-12).
- **FR-011**: The required items for a complete order are: full name, a phone valid after normalization, governorate from the Egypt list, area, street, and at least one active line with a quantity above zero (plan.md §7.1). Landmark and notes are optional. Field formats and lengths MUST match the storefront's (`specs/005-storefront-checkout` FR-010, FR-013), checked on the screen and decided by the store.
- **FR-012**: A manual order with every required item MUST be saved as `AwaitingConfirmation`. A manual order with a source and at least one missing required item MUST be saved as `Draft`, with the missing items recorded on the order (plan.md §6.1). A present but invalid value MUST be refused, never saved as missing.
- **FR-013**: Every manual order, draft or not, MUST receive its public number at creation from the store's monthly counter (plan.md §11.2, E-07). The order, its lines, its customer link, its number, and its creation history row MUST be written in one transaction, or not at all (E-14).
- **FR-014**: The creation MUST write one status-history row from no status to `Draft` or `AwaitingConfirmation`, naming the member as author. The order MUST record the member as its creator.
- **FR-015**: Each line MUST be a published variant of the store at the moment it is added. The store MUST set its catalog price (variant price when set, otherwise the product's base price) and snapshot product name, SKU, size, color, and catalog price (constitution IV).
- **FR-016**: A member MAY set a line's unit price different from the catalog price. A reason (1 to 200 characters) MUST then be given; the line MUST keep both prices and the reason. A price MUST be zero or more, with two decimals at most.
- **FR-017**: The shipping fee MUST be the store's flat fee at the moment of saving. Subtotal MUST be the sum of active line totals, total MUST be subtotal plus fee, and balance due MUST equal total (plan.md §7.1, E-10). The screen MUST show the totals as the store computes them, and MUST NOT be their source.
- **FR-018**: A manual order MUST be cash on delivery, with deposit not requested and collection pending. Deposit arrives in week 7.
- **FR-019**: Creating or editing a manual order MUST NOT change physical or reserved stock and MUST NOT create a reservation (plan.md §9). Available stock MAY be shown in the line picker for information; it MUST NOT block saving.
- **FR-020**: A manual order MUST allow up to 50 lines and up to 999 pieces per line.
- **FR-021**: Sending the same new order twice (double tap, retry after a dropped connection) MUST create one order and return it.

**Customer**

- **FR-022**: An order with a phone MUST be attached to the store's customer with that normalized phone, created with the order's name if none exists (plan.md §11.1). Two concurrent orders with the same new phone MUST end with one customer.
- **FR-023**: A member with `customers.read` MUST be able to look up a phone and see the customer's name and number of orders in that store, or that the phone is new. Without the permission the lookup MUST be refused with 403 and logged in the permission-denial log; creating and editing the order MUST still work.
- **FR-024**: When staff save a name on a new manual order or a correction, the attached customer record MUST take that name, in the same transaction. A storefront order MUST NOT change an existing customer's name (`specs/005-storefront-checkout` FR-022, Clarifications).

**Edits before confirmation**

- **FR-025**: While an order is `Draft` or `AwaitingConfirmation`, a member with `orders.create_manual` MUST be able to change its name, phone, governorate, area, street, landmark, notes, and lines, on manual and storefront orders alike (plan.md §7.1, §10). The source and the number MUST NOT change.
- **FR-026**: Removing a line MUST keep it on record with line status `Cancelled`, exclude it from totals, and write a line history row naming the author. Lines are never deleted (E-05).
- **FR-027**: A line's quantity MUST be changeable to any value from 1 to the limit in FR-020, lower or higher, while the order is `Draft` or `AwaitingConfirmation` (Clarifications).
- **FR-028**: An added line MUST follow FR-015 and FR-016.
- **FR-029**: On each saved edit, catalog-priced lines MUST be repriced from the catalog at that moment, manually priced lines MUST keep their price and reason, the store's current shipping fee MUST be applied, and the totals MUST be recomputed. The screen MUST show the new figures before saving.
- **FR-030**: A saved edit that completes a `Draft` MUST move it to `AwaitingConfirmation` in the same transaction, with a status-history row naming the author. An edit to an `AwaitingConfirmation` order that empties a required field or removes its last active line MUST be refused; the order never moves back to `Draft` (plan.md §6.1).
- **FR-031**: Every saved edit MUST write a history entry naming the author, the time, and the parts changed (customer details, address, notes, lines), in the same transaction as the change (constitution I, IV).
- **FR-032**: An edit to an order in `Ready` or any later status, or `Cancelled`, MUST be refused and write nothing (BR-07, scenario 11).
- **FR-033**: An edit MUST be refused as out of date when the order changed since the member loaded it, and the member MUST be shown the current order.

**Permissions and isolation**

- **FR-034**: Creating and editing orders MUST require `orders.create_manual`; a refusal MUST return 403 and write a permission-denial row (plan.md §10). The screens MUST hide actions the member cannot perform.
- **FR-035**: Every list, search, detail, lookup, creation, and edit MUST be scoped to the member's store from their membership; no request carries a store id or slug (constitution II). An order, customer, or variant of another store MUST be answered as not found, even with a known id (scenario 12, E-03).
- **FR-036**: The phone, name, and address MUST NOT reach error reports or logs (constitution VII).

**Language and states**

- **FR-037**: The list, detail, and form MUST follow the admin language and direction, Arabic right to left by default and English left to right, using the shared status, source, and badge keys with text from the feature's messages. Phone, order number, and SKU MUST read left to right in both directions.
- **FR-038**: Every screen MUST have a loading state, an error state with a retry, and the list an empty state.

**Tests**

- **FR-039**: Scenario 1 MUST close: a storefront order appears in the admin list and detail with its public number and the variant snapshot, and no reservation.
- **FR-040**: Scenario 11 MUST pass for the part this week can reach, against a real database: on an `AwaitingConfirmation` order, remove a line and correct the phone and address; with the order set to `Ready` by the test, changing the address, a quantity, or a variant is refused. The confirmation step of scenario 11 is wired in week 7.
- **FR-041**: Scenario 13 MUST be extended to manual orders: both phone forms attach to one customer, and concurrent manual and storefront orders receive different numbers.
- **FR-042**: Scenario 12 MUST be extended to the admin order list, detail, lookup, creation, and edit with known ids of another store.
- **FR-043**: Draft completeness (FR-012, FR-030) and the manual price rule (FR-016) MUST each have tests against a real database; creating a draft, completing it, and seeing it in the list MUST be covered end to end.

**Out of scope this week** (arrive with their week in plan.md §18, or after the pilot)

- Contact attempts, confirmation, deposit, reservation, and cancellation, including cancelling a draft (week 7).
- The ready list and preparation (week 8 onward); shipments and customer tracking (week 10).
- A customers screen, customer merge, and customer history beyond the order count.
- Edits after `Ready` (plan.md §5.2), CSV export of orders or customers, and printing.
- Payment methods other than cash on delivery, and any integration with WhatsApp, Instagram, or Facebook (plan.md §5.2).

### Key Entities *(include if feature involves data)*

All exist since week 1 (plan.md §14, E-01). This week adds staff writes and reads.

- **Order**: now also created by staff, with a source other than `Storefront`, an author, and possibly `Draft` with its missing items. Edited while `Draft` or `AwaitingConfirmation`.
- **Order line**: as in week 5, plus a manual unit price with a reason beside the catalog price. A removed line stays with status `Cancelled`.
- **Customer**: one per normalized phone in a store. Looked up by staff; attached to manual orders.
- **Status history**: the timeline. Creation, `Draft` → `AwaitingConfirmation`, line removal, and edits, each with author and time.
- **Permission denial**: written when a member without the permission tries to create, edit, or look up.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A moderator enters a complete two-line WhatsApp order in under 2 minutes, including the phone lookup.
- **SC-002**: A member finds an order by its number, by the customer's phone in any accepted form, or by a SKU in one search, in 100% of checks.
- **SC-003**: 100% of manual orders have a source, a number, an author, snapshots on every line, a reason on every manually priced line, totals equal to the store's computation, a creation history row, and no reservation.
- **SC-004**: 0 incomplete manual orders are stored as anything but `Draft`, and 0 complete ones remain `Draft` after saving.
- **SC-005**: 0 edits succeed on an order in `Ready` or later, and every successful edit appears in the timeline with its author.
- **SC-006**: 100% of requests by a member of store A for store B's orders, customers, or variants are answered as not found and write nothing.
- **SC-007**: The list, detail, and form render correctly in Arabic right to left and English left to right, at phone and desktop width.

## Assumptions

- The store's shipping fee is whatever the store holds, 0 until the week-11 settings screen (`specs/005-storefront-checkout` Assumptions).
- A manual order does not check available stock to save: two orders can wait for the last unit, and confirmation in week 7 decides (plan.md §7.2). The picker shows availability so the moderator can warn the customer.
- Limits of 50 lines and 999 pieces per line are wider than the storefront's because staff take larger orders by hand (`specs/005-storefront-checkout` Clarifications).
- "Missing items" are the six required items in FR-011. The source is never missing, since BR-12 requires it on every order.
- The list page size is 25; staff on a phone scroll pages rather than one long list.
- Storefront orders are edited by staff with the same rules as manual orders; the customer still cannot edit (plan.md §7.1).
- The badge rows for later states (on hold, partially shipped, and so on) already exist in the shared rule; this week's orders only show "Draft" and "Awaiting confirmation".
