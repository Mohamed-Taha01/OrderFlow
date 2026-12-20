# Feature Specification: Release Candidate — Store Identity, Isolation, and Acceptance

**Feature Branch**: `012-release-candidate`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "Week 12 of plan.md §18 — 'Release candidate': isolation security, fixes, acceptance scenarios, and store identity settings (moved from week 11, specs/011-daily-dashboard). (1) Store identity settings, added to the existing settings screen under `settings.manage`: store name, logo, colors, default language, a short description, and contact details. Slug, store code, currency and timezone are not editable. The storefront shows the new identity in Arabic RTL and English LTR. Phone contact details are stored in `+20` form and never reach error reports or logs. (2) Isolation security: every admin route added in weeks 2–11 is proven to answer like an unknown id and write nothing when a member of store A names store B's ids; a route inventory check fails when a route exists without a cross-store case; every operational table keeps its row-level policy; a disabled member is rejected on every route. (3) Acceptance scenarios: every scenario 1–15 has an automated test at the layer that owns it; one end-to-end browser flow covers the full order cycle. (4) Fixes: open items carried from earlier weeks and the Definition of Done checked across the order cycle. No new product scope. Output: a release candidate ready for the week-13 pilot."

**Source of truth**: plan.md §5.1 (store identity: name, logo, colors, description, contact details, currency `EGP`, timezone `Africa/Cairo`), §5.2 (binding out-of-scope list), §10 (`settings.manage` covers store identity; permission-denial log), §11.1 (phone form), §11.3 (store address), §12.1 (storefront identity), §12.2 (header, language switch, optional banner), §13.1 (slug and store code fixed at creation), §14 (Store columns), §17 (scenarios 1–15), §18 week 12, §19 (risk "Weak isolation"), §21 (Definition of Done), §23 (open items), §24 (E-01 additive columns, E-03 same-store links, E-05 append-only grants). Earlier weeks: `specs/002-store-onboarding` (permissions, RLS, disabled members, store creation), `specs/003-product-catalog` (image upload rules, open walk-through and timings), `specs/004-storefront` (storefront header and identity), `specs/005-storefront-checkout` (open walk-through and timing), `specs/007-order-confirmation` (open walk-through), `specs/009-fulfillment-close`, `specs/010-shipping-tracking`, `specs/011-daily-dashboard` (settings screen, open walk-through and RTL/LTR width check; store identity moved here).

## User Scenarios & Testing *(mandatory)*

Week 12 turns eleven weeks of features into something the pilot merchant can run their store on
in week 13. It has two audiences. The owner gets the last missing piece of the admin: they can
finally change how their store looks and how customers reach them, instead of living with what
they typed at store creation. The developer, acting as the merchant's guarantor, gets proof that
nothing leaks between stores, that every acceptance scenario in plan.md §17 is checked by a
machine, and that the open items from earlier weeks are closed or written down with a reason.

No new product scope enters this week. Anything not named here waits for after the pilot.

### User Story 1 - The owner sets the store's identity (Priority: P1)

The owner opens the settings screen and, beside the shipping fee, threshold, and reviewer setting
from week 11, finds the store's identity: its name, logo, brand color, default storefront
language, a short description, and how customers can reach the store (a phone number that also
serves WhatsApp, and optionally an email address and a short address line). They change the name,
upload a logo, pick a color, write two lines about the store, and save. The store's address
(slug), store code, currency, and timezone are shown but cannot be changed.

**Why this priority**: §18 names store identity for this week, §12.1 requires it on the
storefront, and the pilot merchant will not open their store to customers under a placeholder
name and no logo.

**Independent Test**: As the owner, change every identity field and save. Reload the settings
screen and see the saved values. Open the storefront and see them.

**Acceptance Scenarios**:

1. **Given** an owner on the settings screen, **When** they change the name, description, color,
   default language, and contact details and save, **Then** the saved values are shown on reload
   and a success message appears in the owner's language.
2. **Given** an owner on the settings screen, **When** they upload a JPEG, PNG, or WebP logo within
   the image size limit, **Then** the logo is shown on the settings screen and replaces any earlier
   logo.
3. **Given** a store with a logo, **When** the owner removes it, **Then** the store has no logo and
   the storefront falls back to showing the store name alone.
4. **Given** an owner entering the contact phone `01012345678` or `+20 10 1234 5678`, **When** they
   save, **Then** the number is stored and shown as `+201012345678`.
5. **Given** an owner entering an invalid phone, an empty name, an over-long description, a color
   that is not a valid color, or a logo that is too large or of another type, **When** they save,
   **Then** the save is refused with a message on the field at fault and nothing changes.
6. **Given** the settings screen, **When** the owner looks for the slug, store code, currency, or
   timezone, **Then** they see them as read-only values and no request can change them.

---

### User Story 2 - Customers see the store's identity (Priority: P1)

A customer opens the store's address. The header shows the store's logo and name in the store's
color. When the customer has not chosen a language on this device, the storefront opens in the
store's default language. The store's description and contact details are shown where a customer
would look for them, and the phone opens a call or a WhatsApp chat on a phone. Both Arabic RTL and
English LTR read correctly.

**Why this priority**: §12.1 and §21 item 8. It is what the customer sees first.

**Independent Test**: Set an identity as the owner, then open the storefront in a fresh browser in
Arabic and in English at phone and desktop width.

**Acceptance Scenarios**:

1. **Given** a store whose default language is English, **When** a first-time visitor opens the
   storefront, **Then** it opens in English LTR; **When** the visitor switches to Arabic, **Then**
   later visits on that device open in Arabic.
2. **Given** a store with a logo, color, description, and contact details, **When** a customer
   opens any storefront page, **Then** the header shows the logo and name in the store's color, and
   the description and contact details are reachable from every page.
3. **Given** the owner changes the identity, **When** a customer next loads the storefront,
   **Then** the new identity is shown without the customer clearing anything.
4. **Given** a store with no logo, description, email, or address, **When** a customer opens the
   storefront, **Then** nothing empty or broken is shown in their place.
5. **Given** a color chosen by the owner, **When** text sits on it, **Then** the text stays readable
   (the storefront picks a readable text color for the chosen background).

---

### User Story 3 - A member without the permission cannot change identity (Priority: P1)

An employee without `settings.manage` cannot see or change the store's identity. A request that
tries anyway, including a logo upload, is refused and written to the permission-denial log. A
disabled member is refused before any of this.

**Why this priority**: constitution II and §10. Identity is what customers trust.

**Independent Test**: As an employee without the box, request the settings, save identity, and
upload a logo; each is refused with 403 and one denial row. Disable the member and repeat; each is
refused as disabled.

**Acceptance Scenarios**:

1. **Given** an employee without `settings.manage`, **When** they read or change identity or
   upload or remove a logo, **Then** each request is refused with 403, nothing changes, and a
   denial row is written.
2. **Given** a member of store A, **When** their request carries store B's id or slug anywhere,
   **Then** only store A can be read or changed.

---

### User Story 4 - No route leaks between stores (Priority: P1)

The developer runs the test suite and it proves, for every admin and storefront route the API
has, that a member of store A naming store B's records gets the same answer as for an unknown
record and changes nothing in store B. When a new route is added without such a case, the suite
fails and names the route. The database's own row-level policy is checked on every operational
table, and a disabled member is refused on every admin route, not only at sign-in.

**Why this priority**: scenario 12 and the §19 risk "Weak isolation". The pilot runs on a server
where any merchant can register a store (§5.1, §19 "Open store signup").

**Independent Test**: Run the isolation suite. Add a dummy admin route with no cross-store case and
see the suite fail naming it.

**Acceptance Scenarios**:

1. **Given** two stores A and B with records in every area (catalog, stock, orders, confirmation,
   fulfillment, review, shipments, tracking, dashboard, low stock, settings, members), **When** a
   member of A sends each admin route with B's ids, **Then** each answers like an unknown id and B
   is unchanged.
2. **Given** a list-style route (orders, ready list, shipments, low stock, dashboard counters),
   **When** a member of A reads it, **Then** nothing of B appears and B's records do not change A's
   counts.
3. **Given** the storefront and tracking routes under A's address, **When** they name B's product,
   variant, order number, or tracking reference, **Then** they answer like an unknown record.
4. **Given** the full list of routes the API serves, **When** a route has no cross-store case and
   is not on a short reviewed list of routes that carry no store data (health, sign-in,
   registration, store creation), **Then** the suite fails and names the route.
5. **Given** a disabled member with a still-valid session, **When** they call any admin route,
   **Then** each is refused.
6. **Given** every table that carries a store, **When** the database is inspected, **Then** each
   has row-level security enabled and forced, with the store policy, and the API's role cannot read
   another store's rows directly. The one exception is the store record itself, whose public
   identity is readable by design so a storefront can find its store by address.

---

### User Story 5 - Every acceptance scenario is checked by a machine (Priority: P1)

The developer can point to an automated test for each of the 15 scenarios in §17, at the layer
that owns the rule: the database for stock and status rules, the API for permissions and
isolation, and the browser for user flows. One browser flow walks a single order through the whole
cycle on one store: a storefront order, confirmation with a deposit, picking, review, a partial
shipment, courier handover, delivery, and what the customer sees on tracking at each step.

**Why this priority**: constitution V, §17 ("the MVP is not complete because the screens exist"),
and §18's "release candidate".

**Independent Test**: Read the scenario coverage table in this feature's plan; each row names a
passing test. Run the full-cycle browser flow.

**Acceptance Scenarios**:

1. **Given** the scenario coverage table, **When** it is checked against the test suites, **Then**
   every scenario 1–15 names at least one passing, non-skipped test, and no scenario test anywhere
   is skipped.
2. **Given** a fresh store with one product of several variants, **When** the full-cycle browser
   flow runs, **Then** each step succeeds through the screens, stock moves only at the steps §9
   allows (reserved at confirmation, physical at handover), and the tracking page shows the
   customer label §6.6 assigns at each step.
3. **Given** a gap found while building the table, **When** it is closed, **Then** the new test
   exercises the existing behaviour without changing it; a test that fails reveals a defect, which
   is fixed this week.

---

### User Story 6 - Carried-over items are closed in the open (Priority: P2)

Open items from earlier weeks are finished or moved to week 13 with a written reason: the manual
walk-throughs in Arabic and English at phone and desktop width (weeks 2, 3, 5, 7, 11), the timed
success criteria from weeks 2, 3, and 5, the storefront's first-load size (week 2 follow-up), and
the Definition of Done items checked across the whole order cycle: loading and error states, RTL
and LTR on the storefront, and no cross-store exposure.

**Why this priority**: the week-13 pilot runs on the real store; a deviation found in a walk-through
must be found before the merchant finds it. It is P2 because part of it depends on the user running
the app by hand.

**Independent Test**: Every carried-over task in earlier `tasks.md` files is either checked with
its result recorded, or listed in this feature's tasks as moved to week 13 with a reason.

**Acceptance Scenarios**:

1. **Given** the open tasks listed in Assumptions, **When** the week closes, **Then** each is done
   with its result recorded where its tasks file says, or is moved in the open.
2. **Given** each admin and storefront screen of the order cycle, **When** its data is loading or
   its request fails, **Then** it shows a loading state and an error state with a retry, in the
   current language.

---

### Edge Cases

- The owner saves identity while another tab saves the shipping fee: neither save erases the
  other's field (each save changes only the fields it sends).
- The owner uploads a logo but leaves the screen without saving other fields: the logo is kept,
  because a logo upload is its own action.
- A logo upload fails halfway: the store keeps its previous logo; no orphan logo is shown.
- The owner removes the logo while a customer has the storefront open: the customer's next page
  load shows the name alone, with no broken image.
- The owner changes the store name: past orders, order numbers, and tracking links still work;
  nothing that was recorded on an order changes.
- The owner changes the default language: visitors who already chose a language keep their choice;
  only visitors without one see the new default.
- The owner enters a very long name or description, or text mixing Arabic and English: lengths are
  limited and mixed text renders in the right direction in both locales.
- The owner chooses a very light or very dark color: header text stays readable.
- The contact email or address is cleared: the storefront hides that line rather than showing an
  empty one.
- A phone number of another country is entered: refused, because the pilot accepts `+20` only
  (§11.1).
- An error report raised while saving identity: the contact phone and address do not appear in it.
- A route that serves several stores by design (storefront by slug) is still checked: under store
  A's address it never returns store B's records.
- A route added to the API after this week without an isolation case: the suite fails until one is
  added.

## Requirements *(mandatory)*

### Functional Requirements

**Store identity (settings)**

- **FR-001**: The settings screen MUST let a member with `settings.manage` view and change the
  store's name, brand color, default storefront language (Arabic or English), description, and
  contact details, alongside the week-11 settings.
- **FR-002**: Contact details MUST be: one phone number (Egyptian `+20`, normalized and stored in
  E.164 with the shared phone rule, used for calls and WhatsApp), an email address (optional), and
  a short address line (optional). The settings form MUST require the phone. Once a phone is
  saved, no request may clear it. A save that does not send the phone is not refused for its
  absence.
- **FR-003**: The member MUST be able to upload a logo (JPEG, PNG, or WebP, within the same size
  limit as product images) and remove it. A new logo replaces the old one.
- **FR-004**: The store name MUST be required, at most 80 characters; the description at most 500
  characters; the address line at most 200 characters; the color a valid six-digit color value.
  An invalid value MUST be refused with a message on the field and change nothing.
- **FR-005**: The slug, store code, currency, and timezone MUST be shown read-only; no request may
  change them.
- **FR-006**: A save MUST change only the fields it sends, inside one store-scoped transaction.
- **FR-007**: Reading or changing identity through the admin settings, and uploading or removing
  a logo, MUST require
  `settings.manage`; any other member MUST be refused with 403 and one permission-denial row. A
  disabled member MUST be refused.
- **FR-008**: The store MUST come from the member's session; a store id or slug in the path, query,
  or body MUST be ignored or refused, never used.
- **FR-009**: The contact phone and address MUST be stripped from error reports and logs, like
  customer phones and addresses.

**Store identity (storefront)**

- **FR-010**: Every storefront page MUST show the store's logo (or name alone when there is none)
  and name in the header, styled with the store's color, with readable text on that color.
- **FR-011**: The storefront MUST show the store's description and contact details where every page
  can reach them (for example a footer or an "about" area); the phone MUST open a call and a
  WhatsApp chat on a phone. Empty optional fields MUST be hidden.
- **FR-012**: A visitor with no language chosen on this device MUST see the storefront in the
  store's default language; a visitor's own choice MUST win over the store default.
- **FR-013**: A change of identity MUST appear on the customer's next page load.
- **FR-014**: Identity MUST read correctly in Arabic RTL and English LTR, with no hardcoded
  direction.

**Isolation**

- **FR-015**: For every admin route that takes a record id, a member of store A naming store B's
  record MUST get the same answer as for an unknown id, and store B MUST be unchanged. This MUST be
  tested for every route, including those added in weeks 9–11 (fulfillment close, shipments,
  dashboard, low stock, settings) and this week's identity routes.
- **FR-016**: For every list or counter route, a member of store A MUST see none of store B's
  records and none of store B's records may change store A's counts.
- **FR-017**: Storefront and tracking routes under store A's address MUST answer like an unknown
  record when naming store B's product, variant, order, or tracking reference.
- **FR-018**: An automated check MUST list every route the API serves and fail, naming the route,
  when a route has neither an isolation case nor a place on a reviewed list of store-less routes.
- **FR-019**: An automated check MUST prove a disabled member with a valid session is refused on
  every admin route.
- **FR-020**: An automated check MUST prove every table carrying a store has row-level security
  enabled and forced with the store policy, and that the API's database role reads no other store's
  rows. The store record is the one documented exception: its public identity is readable by every
  store, because a storefront resolves its store before any store is known, and its writes stay
  limited to the caller's store. Any new column added this week MUST keep these.

**Acceptance scenarios**

- **FR-021**: Each scenario 1–15 of §17 MUST be covered by at least one automated, non-skipped,
  passing test at the layer that owns its rule, recorded in a coverage table in this feature.
- **FR-022**: One browser test MUST walk a single order through the full cycle on one store:
  storefront order, confirmation with a requested and received deposit, picking, review, a partial
  shipment after agreement, courier handover, delivery, and the customer's tracking page at each
  customer-visible step, checking stock at reservation and at handover.
- **FR-023**: A gap closed this week MUST test existing behaviour without changing its
  expectations; a failing test reveals a defect that is fixed this week, or moved in the open with
  a reason.

**Carried-over items and Definition of Done**

- **FR-024**: Every open task from earlier weeks listed in Assumptions MUST be done with its result
  recorded, or moved to week 13 in the open with a reason.
- **FR-025**: Every admin and storefront screen on the order cycle MUST have a loading state and an
  error state with retry, in Arabic and English.
- **FR-026**: The storefront's first load MUST not carry admin code, and its size MUST be measured
  and recorded against the week-2 follow-up.
- **FR-027**: No new product scope from §5.2 may enter. The optional storefront banner (§12.2) is
  not built this week.

### Key Entities *(include if feature involves data)*

- **Store** (existing, §14): gains the identity fields not yet stored: description, contact phone,
  contact email, and contact address line. Name, logo, primary color, and default language already
  exist. Slug, store code, currency, and timezone stay fixed. A new store starts with its name and
  the owner's details at creation as today; the new fields start empty, and the storefront hides
  them until filled. The settings form requires the contact phone. The API does not refuse a save
  that leaves it out, so stores created before this week may have none until the owner sets it,
  but once set it cannot be cleared.
- **Store logo**: one image per store, stored like product images, replaced or removed by the
  owner.
- **Permission denial** (existing): one row per refused identity request.
- **Scenario coverage table** (document, not data): the 15 scenarios of §17, each with the test(s)
  that cover it and their layer.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An owner sets a complete identity (name, logo, color, language, description,
  contact details) in under 3 minutes, and sees it on the storefront at the next page load.
- **SC-002**: 100% of the API's routes appear in the isolation inventory, each either with a
  passing cross-store case or on the reviewed store-less list; zero cross-store reads or writes
  succeed.
- **SC-003**: 15 of 15 acceptance scenarios have a passing automated test; zero scenario tests are
  skipped.
- **SC-004**: The full-cycle browser flow passes on three consecutive runs with no retry.
- **SC-005**: The full merge gate (lint, type checks, unit, database, API, and browser tests, and
  the schema drift check) passes with no skipped scenario.
- **SC-006**: Every carried-over item is closed or moved in the open; zero items are left unlisted.
- **SC-007**: Storefront pages read correctly in Arabic and English at phone and desktop width with
  the store's identity applied, confirmed in the walk-through.
- **SC-008**: Zero error reports or logs from the identity flows contain the contact phone or
  address.

## Assumptions

- **Colors**: §12.1 says "colors". The store keeps one brand color (the existing primary color);
  the storefront derives readable text and lighter shades from it. A second color is not added
  this week.
- **Description language**: the description, name, and address are one text each, written in
  whichever language the owner prefers; they are not translated per locale.
- **Contact details**: one phone (calls and WhatsApp), an optional email, and an optional address
  line. Social media links and opening hours are out of scope.
- **Contact phone required in the form only**: the settings form requires it so customers can
  always reach the store. The API accepts a save without it (week-11 partial saves stay valid)
  but refuses to clear a saved phone. Stores created earlier may have none until the owner sets
  it, and the storefront hides the contact block meanwhile.
- **Logo rules**: the same types and size limit as product images (JPEG, PNG, WebP, 5 MB), stored
  in the same storage.
- **Default language** affects the storefront only; each admin member keeps their own language.
- **Banner**: §12.2's optional banner is not built; §18 says it is the first item to drop.
- **Open items carried in** (from earlier `tasks.md` files): week 2 T070 (walk-through and timings
  SC-001, SC-001a) and T077 (storefront first-load size); week 3 T079 (walk-through, SC-001 and
  SC-002 timings); week 5 walk-through at phone and desktop width and SC-001 timing; week 7 T052
  (walk-through); week 11 T049 (RTL/LTR at phone and desktop width) and T051 (walk-through). The
  hand-run parts depend on the user running the app (`pnpm dev`); the automated parts are done by
  the developer agent.
- **Isolation inventory** is built from the API's actual route table, so a route cannot be
  forgotten by being absent from a hand-written list.
- **Defects found** by new tests are fixed in this feature; they do not change §17's expectations.
- The pilot store, production server, and deployment are week 13; this week ends with a release
  candidate that passes the gate locally and in CI.
