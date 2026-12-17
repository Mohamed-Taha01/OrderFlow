# Feature Specification: Storefront Cart and Guest Checkout

**Feature Branch**: `005-storefront-checkout`

**Created**: 2026-12-17

**Status**: Draft

**Input**: User description: "Week 5 of plan.md §18: storefront order creation. Cart and guest checkout on the storefront: the customer adds variants to a cart persisted per store slug (variant ids and quantities only), sees prices, availability and totals fetched from the API, and checks out as a guest with name, +20 phone normalized to E.164 by the shared Zod schema, and address. The server prices the order, applies the store's flat shipping fee, assigns an order number from the locked per-store monthly counter, snapshots line name/SKU/size/color/price, writes status history, and creates the order with no stock reservation. The customer sees a confirmation with the order number. Arabic RTL by default and English LTR."

**Source of truth**: plan.md §2 (decisions 1, 10, 11, 14, 15), §5.1 (cart, guest checkout, cash on delivery, flat fee, phone, order number, snapshots), §6.1 (a storefront order starts `AwaitingConfirmation`), §7.1 (creation), §7.2 (cart), §9 (rules 2–3), §11.1 (phone), §11.2 (order number), §12.4 (cart and checkout), §14 (customer, order, order item, order counter, status history), §15 (BR-10, BR-11, BR-12, BR-13, BR-17), §17 (scenarios 1, 12, 13), §18 week 5, §21, §24 (E-03, E-07, E-09, E-10). Earlier weeks: `specs/001-data-model` (the order tables and `allocate_order_number`), `specs/002-store-onboarding` (the store's shipping fee, 0 until week 11), `specs/004-storefront` (what is for sale, the price, the availability, the address).

## Clarifications

### Session 2026-12-17

- Q: How is the number of storefront orders limited, so fake orders are stopped without blocking real customers? → A: Two limits together: 3 orders per hour for the same phone in a store, and 30 orders per 10 minutes from the same network address. Egyptian mobile carriers put many customers behind one address, so the address limit stays wide.
- Q: What happens when a cart price or the shipping fee changed between the summary the customer saw and "send order"? → A: The order is refused, nothing is written, and the current summary is shown for the customer to send again. An order is never created at a price the customer did not see, and never at a price the server did not decide.
- Q: How does the customer see their order again after a reload, until tracking arrives in week 10? → A: The order number and the summary are kept on the customer's device only, so the confirmation survives a reload on that device. The store offers no way to read an order back this week, so no name, phone, or address can be read from it.
- Q: What is the most a customer can order from the storefront in one order? → A: Up to 10 pieces of the same size and color, and up to 20 lines in the cart. Larger orders go through staff as manual orders from week 6.
- Q: When a returning customer orders with the same phone but a different name, what happens to the name on the customer record? → A: The customer record keeps its existing name; the new order keeps the name typed this time. Only staff change the customer record, from week 6.

## User Scenarios & Testing *(mandatory)*

This week's user is the customer again. They arrive from the store's WhatsApp or Instagram link,
on a phone, and do not sign in. In week 4 they could look; this week they can order. They put one
or more size and color pairs in a cart, give a name, a phone, and an address, and send the order.
They pay cash on delivery. The store calls or messages them later to confirm.

The merchant is the second user. A storefront order reaches the store complete, priced by the
store's own prices, with a number staff can say on WhatsApp, and attached to one customer per
phone. Staff screens for orders arrive in week 6, so this week the merchant's side is the stored
order, not a screen.

### User Story 1 - A customer puts items in a cart and reviews it (Priority: P1)

On the product page, the customer picks a size and a color that is in stock, chooses a quantity,
and adds it to the cart. The cart shows each item with its photo, name, size, color, quantity,
price, and line total, then the subtotal, the shipping fee, and the total. The customer can change
a quantity or remove an item. The cart stays on the phone when they leave and come back.

**Why this priority**: There is no order without a cart (plan.md §7.2, §12.4). It is the first
half of scenario 1.

**Independent Test**: In a store with a product in black M (3 available) and white S (0
available), add 2 black M, try to add white S, leave the store, come back, open the cart, raise
the quantity to 3, then try 4, then remove the line.

**Acceptance Scenarios**:

1. **Given** a product page with an in-stock pair selected, **When** the customer adds it with a quantity, **Then** the cart holds that pair and quantity, and the cart count in the header shows the number of items.
2. **Given** a pair with no available stock, **When** the product page shows it, **Then** it cannot be added to the cart.
3. **Given** the same pair added twice, **When** the cart opens, **Then** it shows one line with the quantities added together, up to the limit in FR-005.
4. **Given** a cart with items, **When** the customer opens it, **Then** the prices, availability, line totals, subtotal, shipping fee, and total are fetched from the store at that moment, not remembered from when the item was added.
5. **Given** a cart line, **When** the customer changes its quantity or removes it, **Then** the totals update from the store's prices; a quantity above the shown number cannot be chosen when the pair shows "only N left", and otherwise a quantity above what is available marks the line as not enough stock before checkout (`specs/004-storefront` FR-012).
6. **Given** a cart, **When** the customer leaves the store and comes back on the same phone, **Then** the cart is still there; the cart of store A never appears in store B.
7. **Given** an empty cart, **When** the customer opens it, **Then** it says the cart is empty and offers a way back to the products.

---

### User Story 2 - A customer checks out as a guest and gets an order number (Priority: P1)

From the cart, the customer goes to checkout. They type their full name and mobile number, pick a
governorate from the list, and type the area and street; a landmark and notes are optional. The
page shows the summary: items, subtotal, shipping fee, total, and "cash on delivery". They send the
order. The store creates it and the customer sees a confirmation with the order number, such as
`RUNX-2612-0042`, and a note that the store will contact them to confirm. The cart is emptied.

**Why this priority**: This is week 5's output, storefront order creation (plan.md §18), and
the core of scenario 1.

**Independent Test**: With 2 black M at 450 EGP each and a store shipping fee of 50 EGP, check
out with the phone `01012345678`. The confirmation shows an order number under the store's code;
the stored order is `AwaitingConfirmation`, from the storefront, cash on delivery, with subtotal
900, fee 50, total 950, phone `+201012345678`, one line with the variant's name, SKU, size, color,
and price, one status-history row, and no reservation; available stock for black M is unchanged.

**Acceptance Scenarios**:

1. **Given** a cart with in-stock items and a complete checkout form, **When** the customer sends the order, **Then** one order is created in the store, and the customer sees its public number on a confirmation page in their language.
2. **Given** a new order, **When** it is stored, **Then** its status is `AwaitingConfirmation`, its source is `Storefront`, its payment method is cash on delivery, no deposit is requested, collection is pending, and the balance due equals the total.
3. **Given** a new order, **When** it is stored, **Then** each line keeps the variant's product name, SKU, size, color, and unit price as they were at that moment, the line total is unit price × quantity, the subtotal is the sum of the lines, the shipping fee is the store's flat fee at that moment, and the total is subtotal plus fee.
4. **Given** a new order, **When** it is stored, **Then** the name, phone, governorate, area, street, landmark, and notes the customer sent are kept on the order as typed (the phone in `+20` form).
5. **Given** a new order, **When** stock is read afterwards, **Then** neither physical nor reserved quantity has changed and no reservation exists for its lines (plan.md §9 rule 3).
6. **Given** a new order, **When** its history is read, **Then** one status-history row records its creation as `AwaitingConfirmation`, with no staff member as author.
7. **Given** a store whose shipping fee is 0, **When** the customer checks out, **Then** the summary shows free shipping and the total equals the subtotal.
8. **Given** the confirmation page, **When** the customer reloads it on the same phone, **Then** it still shows the order number and the summary; the cart stays empty.

---

### User Story 3 - An order that cannot be created is refused with a clear reason (Priority: P1)

If the form is incomplete, the phone is not an Egyptian mobile number, an item is no longer for
sale, the quantity is more than what is available, or a price changed since the customer saw it,
no order is created. The customer sees what to fix, in Arabic by default, and keeps what they
typed.

**Why this priority**: An incomplete storefront submission must never become an order (plan.md
§7.1), and the price the customer pays must be the one they saw and the one the server decided
(constitution I).

**Independent Test**: Send the checkout with no street, with the phone `0101234`, with a pair
archived after it was added, with a quantity of 5 where 3 are available, and after the merchant
raised a price. Each is refused with its reason, and the store has no new order and no used order
number.

**Acceptance Scenarios**:

1. **Given** a missing name, phone, governorate, area, or street, **When** the customer sends the order, **Then** the form points to each missing field and no order is created.
2. **Given** a phone that is not a valid Egyptian mobile number after normalization (plan.md §11.1), **When** the customer sends the order, **Then** the phone field says the number is not valid and no order is created.
3. **Given** a cart line whose product or variant is archived, or no longer exists, **When** the cart opens or the order is sent, **Then** the line is marked no longer available, the order cannot be sent until it is removed, and no order is created.
4. **Given** a cart line whose quantity is above the available stock at the moment of sending, **When** the customer sends the order, **Then** no order is created, and the cart shows the current availability so the customer can lower the quantity or remove the line.
5. **Given** a price or the shipping fee that changed after the customer's summary was shown, **When** the customer sends the order, **Then** no order is created, and the summary is shown again with the new figures for the customer to send again.
6. **Given** a refusal, **When** the form shows again, **Then** everything the customer typed is still there.
7. **Given** a submission that tries to set a price, a total, a fee, a status, a source, or a store, **When** the store receives it, **Then** those values are ignored or refused; only variant ids, quantities, and the customer's details are taken from the customer.

---

### User Story 4 - The same phone is the same customer in that store (Priority: P1)

A customer who orders twice, once typing `01012345678` and once `+20 10 1234 5678`, is one
customer in that store. The same phone in another store is a different customer there.

**Why this priority**: Staff look customers up by phone from week 6, and duplicate customers are
a listed risk (plan.md §11.1, §19, scenario 13, BR-17).

**Independent Test**: In store A, send two orders with the two phone forms above; in store B, send
one with the same phone. Store A has one customer with two orders; store B has its own customer.

**Acceptance Scenarios**:

1. **Given** no customer with that phone in the store, **When** an order is created, **Then** a customer is created with the typed name and the phone in `+20` form, and the order is attached to them.
2. **Given** a customer with that phone in the store, **When** an order is created with any accepted form of the same number, **Then** the order is attached to that customer and no second customer is created.
3. **Given** a returning customer who types a different name, **When** the order is created, **Then** the order keeps the name typed this time, and the customer record keeps its existing name.
4. **Given** the same phone in two stores, **When** each store receives an order, **Then** each store has its own customer, and neither store can see the other's.
5. **Given** two orders sent at the same moment with the same new phone, **When** both are created, **Then** they attach to one customer, not two.

---

### User Story 5 - Two orders at the same moment get different numbers (Priority: P1)

Many customers can order at once. Each order gets its own number, in sequence for that store and
month, and a number is never given twice or reused.

**Why this priority**: Colliding numbers cause confusion on WhatsApp (plan.md §11.2, §19,
scenario 13).

**Independent Test**: Send 50 orders to one store at the same moment. 50 orders exist, with 50
different numbers under the store's code and the current month in Cairo.

**Acceptance Scenarios**:

1. **Given** concurrent orders in one store, **When** they are created, **Then** each has a different number, from the store's monthly counter.
2. **Given** a refused submission (US3), **When** the next order is created, **Then** no number was used up by the refusal.
3. **Given** an order created at 01:30 on the first of a month in Cairo, **When** its number is assigned, **Then** the number carries that month, not the previous month in UTC.

---

### User Story 6 - The cart and checkout read in Arabic or in English (Priority: P1)

The cart, checkout, and confirmation follow the storefront language from week 4: Arabic right to
left by default, English left to right on the customer's choice.

**Why this priority**: The Definition of Done requires every storefront screen in both directions
(plan.md §21 item 8), and storefront errors in Arabic (constitution VII).

**Independent Test**: Go through the cart, a refused checkout, a successful checkout, and the
confirmation in Arabic and in English, on a phone-width and a desktop-width screen.

**Acceptance Scenarios**:

1. **Given** Arabic, **When** the cart, checkout, and confirmation show, **Then** every interface text, field label, error, and the governorate list are in Arabic, right to left, and amounts are in Egyptian pounds.
2. **Given** English, **When** the same pages show, **Then** the interface text and the governorate list are in English, left to right; product names stay as the merchant typed them.
3. **Given** a phone number field, **When** the page is right to left, **Then** the number is still typed and shown left to right.

---

### Edge Cases

- The customer taps "send order" twice, or the network drops after the store received the order and the customer retries: one order is created, and the retry shows the same confirmation.
- Two customers order the last unit of a pair at the same time: both orders are created as `AwaitingConfirmation`, because the cart and checkout do not reserve; confirmation in week 7 decides who gets it (plan.md §7.2).
- Stock that other unconfirmed orders are waiting for is still counted as available; only reserved stock lowers availability (plan.md §9 rule 2).
- The store is disabled while a customer has a cart: the storefront shows "store not found" and no order is created.
- A cart saved on the phone holds an id that is not a variant of this store (an edited saved cart, another store's variant): the line is treated as no longer available, exactly as a variant that does not exist.
- A cart line whose saved quantity is now above the available stock: the cart shows the current availability and asks to lower it before checkout.
- A cart left for weeks: it is still there, and every price and availability is read again when it opens.
- Phone typed with Arabic-Indic digits (٠١٠١٢٣٤٥٦٧٨), spaces, or dashes: it is accepted as the same number.
- A name, area, street, landmark, or notes with only spaces counts as empty; leading and trailing spaces are trimmed.
- A very long name, address, or note is refused above the limits in FR-013 with a message, not cut silently.
- The cart has more lines or a larger quantity than the limits in FR-005: the cart says so and refuses the extra.
- The confirmation page is opened directly, on another phone, or after the phone's storage was cleared: it shows nothing about any order and offers a way back to the store.
- Someone sends many orders with one phone, or floods the store from one network address: past either limit in FR-024, further orders are refused for a while with a message in the customer's language. Many customers on one mobile network address ordering after the same post stay under the wider address limit.

## Requirements *(mandatory)*

### Functional Requirements

**Cart**

- **FR-001**: The customer MUST be able to add an in-stock, for-sale pair (as `specs/004-storefront` FR-006 and FR-012 define them) to a cart with a quantity, from the product page. A pair with no available stock MUST NOT be added.
- **FR-002**: The cart MUST be kept on the customer's device, separately for each store, and MUST hold only which pairs and how many. Prices, names, photos, availability, and totals MUST NOT be stored in it as a source of truth.
- **FR-003**: Each time the cart opens, and when the order is sent, the store MUST supply the current name, photo, size, color, price, and availability of each line, the line totals, the subtotal, the shipping fee, and the total (plan.md §7.2). The storefront MUST NOT compute any of them as a source of truth.
- **FR-004**: The customer MUST be able to change a line's quantity and remove a line. Adding a pair already in the cart MUST add to that line.
- **FR-005**: A line's quantity MUST be between 1 and the lower of its available stock and 10. The device MUST cap it at the shown number when the pair shows "only N left"; when the exact number is withheld (above the low-stock threshold, `specs/004-storefront` FR-012), the store's answer MUST mark a larger quantity as not enough stock, without revealing the number. A cart MUST hold at most 20 lines. The store MUST enforce both limits when the order is sent, not only the device (Clarifications).
- **FR-006**: A line that is no longer for sale, does not belong to the store, or has no available stock MUST be marked as such in the cart, and checkout MUST NOT proceed until it is removed or, for a quantity issue, lowered.
- **FR-007**: The cart and checkout MUST NOT change physical or reserved quantity, and MUST NOT create a reservation (plan.md §9 rule 3, BR-13).

**Checkout form**

- **FR-008**: Checkout MUST collect the full name, a mobile phone, a governorate chosen from the list of Egypt's governorates, the area, and the street, all required; a landmark and order notes are optional (plan.md §7.1, §12.4, decision 14).
- **FR-009**: Checkout MUST show the summary before sending: each line, the subtotal, the shipping fee (shown as free when 0), the total, and cash on delivery as the only payment method (decision 1).
- **FR-010**: The phone MUST be normalized and validated by the shared phone rule (plan.md §11.1) on both the device and the store's side, and stored in `+20` E.164 form. Arabic-Indic digits MUST be read as digits.
- **FR-011**: The same validation rules for every checkout field MUST apply on the device, for immediate feedback, and on the store's side, which decides.
- **FR-012**: After a refusal, the form MUST keep what the customer typed and point to each field to fix.
- **FR-013**: The full name MUST be 2 to 100 characters; the area and street 1 to 200; the landmark up to 200; notes up to 500. Text MUST be trimmed, and text of only spaces counts as empty.

**Order creation**

- **FR-014**: The store MUST create a storefront order only when every required field is present and valid and every line is for sale with enough available stock at that moment. Otherwise it MUST create nothing: no order, no line, no customer, no history row, and no used order number (plan.md §7.1).
- **FR-015**: The store MUST decide every price: each line's unit price is the variant's own price when set, otherwise the product's base price (`specs/004-storefront` FR-008). The shipping fee MUST be the store's flat fee at that moment, which may be 0. The subtotal is the sum of line totals and the total is subtotal plus fee (plan.md §7.1, E-10). A price, fee, total, status, source, or store sent by the customer MUST NOT be used.
- **FR-016**: When the price of a line or the shipping fee differs from the summary the customer was shown, the store MUST refuse the order and return the current summary, so the customer only ever sends an order at prices they saw. The store MUST NOT create the order at the new price, nor honor the old one (Clarifications).
- **FR-017**: A created order MUST be `AwaitingConfirmation`, with source `Storefront`, payment method cash on delivery, deposit not requested, collection pending, no missing fields, no staff author, and a balance due equal to its total.
- **FR-018**: Each order line MUST store snapshots of the product name, SKU, size, color, and unit price at creation, the catalog price equal to the unit price, the quantity, the line total, and the status `Open` (plan.md §14, constitution IV).
- **FR-019**: The order MUST store the name, phone, governorate, area, street, landmark, and notes as submitted (phone normalized), so later changes to the customer record do not change the order.
- **FR-020**: The order MUST receive its public number at creation from the store's monthly counter, as `CODE-YYMM-NNNN` with the month in the store's timezone (plan.md §11.2, E-07). The order, its lines, its customer link, its number, and its creation history row MUST be written together in one transaction, or not at all.
- **FR-021**: The order's creation MUST write one status-history row on the order, from no status to `AwaitingConfirmation`, with no staff member as author (constitution I, IV).
- **FR-022**: The store MUST attach the order to the store's customer with the same normalized phone, or create that customer with the submitted name. An existing customer's name MUST NOT be changed by a storefront order; only staff change it, from week 6 (Clarifications). Two concurrent orders with the same new phone MUST end with one customer (plan.md §11.1).
- **FR-023**: Sending the same checkout again after it succeeded, from a double tap or a retry after a dropped connection, MUST NOT create a second order; it MUST return the first order's confirmation.
- **FR-024**: Order creation MUST be limited to 3 orders per hour for the same normalized phone in a store, and to 30 orders per 10 minutes from the same network address. Above either limit the store MUST refuse with a message in the customer's language and create nothing; a refusal for the limit MUST NOT use an order number.

**Confirmation**

- **FR-025**: After creation the customer MUST see a confirmation page with the order number, the lines, the subtotal, the shipping fee, the total, cash on delivery, and a note that the store will contact them to confirm. The cart MUST be emptied.
- **FR-026**: The confirmation MUST survive a reload on the same device. It MUST be kept on the device only (the number and the summary, per store). The store MUST offer no way to read an order back this week, by number, by id, or by link; tracking by number and phone arrives in week 10 (Clarifications).

**Language and direction**

- **FR-027**: The cart, checkout, and confirmation MUST follow the storefront's language and direction from `specs/004-storefront` FR-020 and FR-021. The governorate list MUST show in the customer's language. Phone and order number MUST read left to right in both directions.
- **FR-028**: Every error the customer sees MUST be in Arabic when the language is Arabic. Every page MUST have a loading state, an error state with a retry, and the cart an empty state.

**Isolation and privacy**

- **FR-029**: Every line of an order MUST belong to the store the address names. A variant of another store MUST be answered as a variant that does not exist, and the order MUST be refused (scenario 12, E-03).
- **FR-030**: An order, its lines, its customer, and its history MUST be written under the store's isolation, so a fault cannot write into another store (constitution II).
- **FR-031**: The creation answer MUST carry only what the confirmation page shows. It MUST NOT carry the customer's id, another order, physical or reserved quantity, or anything about the store's other customers.
- **FR-032**: The phone, the name, and the address MUST NOT reach error reports or logs (constitution VII).

**Tests**

- **FR-033**: Scenario 1 MUST pass against a real database up to the order being stored: the phone in `+20` form, the public number, the variant snapshot, the status `AwaitingConfirmation`, the history row, and no reservation. The admin screen part of scenario 1 closes in week 6.
- **FR-034**: Scenario 13 MUST pass for the customer part: `01012345678` and `+20 10 1234 5678` attach to one customer, and orders created at the same time receive different numbers.
- **FR-035**: Scenario 12 MUST be extended to checkout: an order under store A's address naming store B's variant is refused as not found, with a known foreign id.
- **FR-036**: The refusals in US3 MUST each have a test that shows nothing was written and no number was used, and the pricing rule (FR-015, FR-016) MUST be tested with a variant price and a base price.
- **FR-037**: The storefront order flow MUST be covered end to end: add to cart, check out in Arabic, see the order number.

**Out of scope this week** (arrive with their week in plan.md §18, or after the pilot)

- Staff order screens, manual orders, `Draft`, customer lookup by phone, and the order source chosen by staff (week 6).
- Confirmation, deposit, reservation, and cancellation (week 7).
- Customer tracking by number and phone, and the customer labels in plan.md §6.6 (week 10).
- A screen to set the shipping fee (week 11, `specs/002-store-onboarding`). This week uses the store's current fee.
- Editing an order after sending; the customer cannot change a storefront order (plan.md §7.1).
- Payment gateways, discount codes, customer accounts, saved addresses, SMS, email, and WhatsApp notifications (plan.md §5.2).
- Shipping fees per governorate or by weight; the fee is flat (plan.md §5.1).

### Key Entities *(include if feature involves data)*

All exist since week 1 (plan.md §14, decision E-01). This week writes orders and customers for the first time.

- **Cart**: on the customer's device only, per store. A list of pairs and quantities. Never stored by the store.
- **Customer**: one per normalized phone inside a store, with a full name. Created by the first order from that phone.
- **Order**: the customer's request, with a public number, the source, the status, the payment and deposit and collection fields, the subtotal, fee, total, and balance due, and snapshots of the name, phone, and address taken at creation.
- **Order line**: one pair on an order, with snapshots of name, SKU, size, color, and price, the quantity, the line total, and its line status.
- **Order counter**: one row per store and month, locked to give the next number.
- **Status history**: an append-only row per status change. This week writes the creation row.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A customer on a phone goes from an open product page to the order number in under 2 minutes, for a one-item order.
- **SC-002**: 100% of created storefront orders have a `+20` phone, a unique number, a source, snapshots on every line, totals equal to the store's prices plus the store's fee, a creation history row, and no reservation.
- **SC-003**: 0 orders are created from an incomplete form, an invalid phone, a line not for sale, a quantity above availability, or a price the customer was not shown.
- **SC-004**: 50 orders sent to one store at the same moment produce 50 different numbers, and a double tap on "send order" produces one order, in 100% of runs.
- **SC-005**: The same phone in any accepted form produces one customer per store, in 100% of checks.
- **SC-006**: 100% of checkout requests under store A's address that name a variant of store B are refused as not found, and write nothing.
- **SC-007**: The cart, checkout, and confirmation render correctly in Arabic right to left and English left to right, on a phone-width and a desktop-width screen.

## Assumptions

- The store's shipping fee is 0 for every store until the week-11 settings screen, because store creation sets it to 0 (`specs/002-store-onboarding` FR-010). The checkout uses whatever the store holds, so a fee set directly in the database is applied and tested now.
- Availability at checkout is checked against physical minus reserved stock. Reservation arrives in week 7, so until then reserved is 0 and availability equals physical stock; unconfirmed orders do not lower it (plan.md §7.2).
- The limits of 10 per line and 20 lines per cart suit a fashion store whose orders carry a few pieces; staff can still take a larger order by hand from week 6.
- The phone limit (3 per hour) stops repeated orders from one number; the address limit (30 per 10 minutes) is wide because Egyptian mobile carriers share one network address across many customers (Clarifications).
- The governorate list is Egypt's 27 governorates, in Arabic and English. The order stores one fixed name per governorate, whatever the customer's language, so staff read the same value. A GCC list can be added later without a new field (plan.md §7.1).
- The confirmation is kept on the customer's device (its number and summary) so a reload still shows it; nothing about an order can be read back from the store this week.
- A returning customer's record keeps its first name; the order keeps the name typed each time. Staff correct the customer record from week 6.
- The note on the confirmation page says the store will contact the customer to confirm, as moderators do on WhatsApp during the pilot (plan.md §5.2: no SMS or email).
- The order's notes field holds the customer's notes. Staff notes on confirmation arrive in week 7.
