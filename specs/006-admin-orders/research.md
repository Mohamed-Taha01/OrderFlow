# Research: Admin Orders Register and Manual Orders

**Feature**: `006-admin-orders` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

The spec left no open question after its clarifications. These are the design choices made while
planning, each checked against the code as it stands after week 5.

## R1. Where the code lives

**Decision**: the week-5 `orders` module grows; no new business module.

- `orders.admin.controller.ts`: `/api/admin/orders` (list, detail, quote, create, edit).
- `customers.admin.controller.ts`: `/api/admin/customers/lookup`. It sits in `orders` because the
  only customer feature this week is attaching orders and looking up a phone. A `customers`
  module arrives with a customers screen, after the pilot.
- `order-register.service.ts`: the list and the detail (reads).
- `manual-orders.service.ts`: quote, create, and edit (writes).
- `orders.service.ts` keeps the storefront. Shared writing steps move to `order-writing.ts`
  (customer upsert, number, line rows, history rows), so storefront and staff orders are written
  one way.
- `manual-order-rules.ts` (+ spec): pure functions for completeness, repricing, the edit diff,
  and the history rows an edit writes.
- The catalog is reached through its exported services: `StorefrontService.cartVariants` for
  pricing and "for sale", and `ProductsService.searchVariants` for the line picker (R7).

**Rationale**: `apps/backend/AGENTS.md`: one module per business area, admin and public
controllers apart, the service talks to Prisma, rules in pure functions. Splitting the one
service in two keeps each file about one job; neither is a layer.

**Alternatives considered**: one `orders.service.ts` for everything (already 250 lines for the
storefront alone); a `customers` module now (one endpoint, no screen; an empty-ish module).

## R2. Manual creation and edits run in the service transaction

**Decision**: like E-14, creation and edits run in one `withTenant` transaction in TypeScript:
lock, check, write order and lines, write history rows. The database guards what it can on its own
(R4, R5).

**Rationale**: pricing, "for sale", and completeness already live in tested TypeScript shared with
the storefront. The week-5 plan asked to revisit this in week 6 "if manual orders need creation
callable from SQL": they do not. Nothing outside the API creates orders.

This covers two transitions as well as creation: completing a draft (`Draft` →
`AwaitingConfirmation`) and removing a line before confirmation (`Open` → `Cancelled`). plan.md
§6 puts transitions in database functions, so decision **E-17** is appended to plan.md §24 for
these two. Both happen only before any stock is reserved, and the CHECKs and triggers (R3, R5)
guard them in the database.

**Alternatives considered**: a PL/pgSQL `create_order`/`edit_order` (pricing in two languages,
poor per-field errors). Revisit in week 7: confirmation and reservation are *transitions* and stay
database functions as plan.md §6 says.

## R3. Draft completeness is one shared function

**Decision**: `packages/shared/src/orders.ts` exports `manualOrderSchema` (every customer field
nullable, each validated only when present) and `missingFields(order)`, which returns the keys
among `full_name`, `phone`, `governorate`, `area`, `street`, `lines`. The form shows them as the
moderator types; the API decides the status from the same function: none missing →
`AwaitingConfirmation`, some missing → `Draft`.

- A present but invalid value fails the schema (400 `invalid_input` with the field), so it is never "missing".
- `source` is required by the schema and is never a missing field (BR-12). `Storefront` is
  refused for manual orders.
- An existing `AwaitingConfirmation` order whose edit would leave a missing field is refused with
  409 `order_incomplete` and the keys (spec FR-030).

**Database guard** (migration `orders_draft_rules`):

```sql
CHECK (missing_fields <@ ARRAY['full_name','phone','governorate','area','street','lines'])
CHECK (order_status <> 'Draft' OR cardinality(missing_fields) > 0)
CHECK (order_status <> 'AwaitingConfirmation' OR cardinality(missing_fields) = 0)
```

Week 1's `orders_complete_unless_draft_check` already refuses a non-draft order without customer,
name, phone, governorate, area, or street. "At least one line" cannot be a CHECK; the service
checks it and the scenario tests cover it.

**Alternatives considered**: computing missing fields only in the API (the form could not show
them as typed); a trigger counting lines (a statement-level rule for one case the service already
guards).

## R4. Removing a line, and the line rules

**Decision**:

- Removal sets `line_status = 'Cancelled'`. `orderflow_app` has no DELETE on `order_items` (E-05),
  and a removed line stays explainable. Cancelled lines are excluded from subtotal and from the
  list's line count.
- The last active line of an `AwaitingConfirmation` order cannot be removed (409
  `last_line`): `ORDER_TRANSITIONS` in `packages/shared` has no move back to `Draft`, and plan.md
  §6.1 is forward-only. A draft can lose its last line and stays `Draft`. The spec was aligned
  with this during planning.
- Quantity may go up or down, 1 to 999 (E-16).
- The same variant at the same unit price is one line: the form merges the quantities when it is
  added again, and the API refuses two such lines with 400 `duplicate_line`. A second line of the
  same variant is allowed only with a different unit price (a manual price).
- A cancelled line is never reopened. Adding the variant again creates a new line.

**Alternatives considered**: deleting the row (forbidden by E-05 and loses the trail); moving the
order back to `Draft` (breaks the transition table every later week relies on).

## R5. Nothing changes after `Ready`, enforced in the database too

**Decision**: the service locks the order (`SELECT … FOR UPDATE`) and refuses any edit unless the
status is `Draft` or `AwaitingConfirmation` (409 `order_locked`). A trigger in the same migration
backs it up:

- `orders_details_frozen` (BEFORE UPDATE OF `customer_id`, `customer_name`, `customer_phone`,
  `governorate`, `area`, `street`, `landmark` on `orders`): raises
  when `OLD.order_status` is neither `Draft` nor `AwaitingConfirmation`.
- `order_items_frozen` (BEFORE INSERT, and BEFORE UPDATE OF `variant_id`, `quantity`,
  `unit_price`, `catalog_unit_price`, `price_override_reason` on `order_items`): raises when the
  order's status is neither.

Line status, review, and packing columns stay free for weeks 7–10. The money columns (`subtotal`,
`shipping_fee`, `total`, `balance_due`) stay free: a deposit changes `balance_due` after `Ready`,
and a later line cancellation may recompute totals (plan.md §8). Freezing the line's quantity and
price already keeps the totals honest before then.

**Rationale**: BR-07 and scenario 11 are central to the product ("After `Ready`, changing the
address, quantity, or variant is rejected"). The rule fits in a short trigger, and the
`test:db` scenario then tests the database, not the service (constitution V).

**Alternatives considered**: service check only (a later week's code could forget it); revoking
column grants (cannot depend on status).

## R6. Two people editing one order

**Decision**: the edit body carries `expectedUpdatedAt`, the `updatedAt` the screen loaded. Under
the row lock, a different value answers 409 `order_stale` with the current detail. Every
successful edit sets `updated_at`.

**Alternatives considered**: a version column (needs a migration and a grant for one integer that
`updated_at` already gives); last write wins (FR-033 forbids silent loss).

## R7. Pricing, the line picker, and the totals preview

**Decision**:

- **Price**: lines are priced by `StorefrontService.cartVariants` (published variant of a
  published product; variant price, otherwise base price), the same definition as the
  storefront. A variant not returned is "not for sale": refused when *added*, kept with its
  snapshot when it was already on the order (spec edge case).
- **Repricing on edit (FR-029)**: a line with no manual price takes the current catalog price when
  the variant is still for sale, and keeps its snapshot otherwise. A manual line keeps its price
  and reason, and its `catalog_unit_price` is refreshed to the current catalog price for
  reference. The database check `unit_price = catalog_unit_price OR reason` still holds.
- **Manual price**: `unitPrice` in the body is honored only with `priceReason` (1–200 chars) when
  it differs from the catalog price; equal to the catalog price means no manual price. Money is a
  two-decimal string, summed in piastres as in week 5.
- **Picker**: `GET /api/admin/variants?q=…&forSale=true` (week 3's search, extended). The answer
  gains `unitPrice` and `available` (physical − reserved). The admin sees exact stock; the
  threshold rule only protects the storefront.
- **Preview**: `POST /api/admin/orders/quote` prices the form's lines and fee and writes nothing.
  The form shows its figures, never its own sums (FR-017).

**Alternatives considered**: a new orders-only picker endpoint (duplicates week 3's search);
summing in the browser (constitution I).

## R8. Customer attach and name

**Decision**: `order-writing.ts` `attachCustomer(tx, storeId, name, phone, mode)`:

- Storefront (`keepName`): week 5's `ON CONFLICT … DO UPDATE SET phone_e164 = EXCLUDED.phone_e164`,
  which keeps the name and locks the row.
- Staff (`staffName`): `ON CONFLICT … DO UPDATE SET full_name = EXCLUDED.full_name`. The name
  staff typed wins (Clarifications). When the phone is set and the name is missing on a draft, the
  existing customer is attached and their name is kept. A new customer is created only with a name
  and a phone. A draft with a phone but no name and no existing customer has no customer until a
  name is given; `orders.customer_id` is nullable for drafts.
- A corrected phone moves the order to the other customer (FR-022). The first customer's record is
  untouched.

## R9. Double tap on "create"

**Decision**: reuse week 5's `orders.checkout_key` (unique per store). The order form generates
one key when it opens and sends it with the create request; a repeat returns the first order
(201 → 200 replayed). The service's unique-violation retry is shared with the storefront.

**Rationale**: the same problem with the same answer. E-15 says orders without a key are
unaffected; giving manual orders a key does not change that rule. No migration.

## R10. The history and the timeline

**Decision**: every change writes `order_status_history` rows in the same transaction (constitution
I, IV). No new table.

| Event | subject | field | old → new | reason |
|---|---|---|---|---|
| Creation | `Order` | `status` | `null` → `Draft` / `AwaitingConfirmation` | — |
| Draft completed | `Order` | `status` | `Draft` → `AwaitingConfirmation` | — |
| Customer name or phone changed | `Order` | `customer` | `null` → `Edited` | — |
| Address changed | `Order` | `address` | `null` → `Edited` | — |
| Notes changed | `Order` | `notes` | `null` → `Edited` | — |
| Line added | `Line` | `status` | `null` → `Open` | — |
| Line removed | `Line` | `status` | `Open` → `Cancelled` | `removed_before_confirmation` |
| Quantity changed | `Line` | `quantity` | `3` → `1` | — |
| Manual price set or changed | `Line` | `unit_price` | `350.00` → `300.00` | the staff reason |

`changed_by` is the member's user (null for a storefront creation). Old and new values of the name,
phone, and address are **not** written to history: they are personal data, and the timeline only
needs who changed which part and when. The detail maps each row to a timeline entry with a key the
frontend translates. The author is shown by email (users have no display name yet).

**Alternatives considered**: an `order_edits` table (a new table, grants, and RLS for what the
history table's `field` column, added for this kind of use in E-08, already holds); one row per
edit listing parts (harder to read back and to test).

## R11. Search and filters

**Decision**: `GET /api/admin/orders?q=&status=&source=&from=&to=&page=`. One query in
`withTenant`:

- `q` matches when any is true: the order number contains `q` (case-insensitive); the phone equals
  `normalizeEgyptianPhone(q)` when `q` normalizes; a line's SKU contains `q` (case-insensitive).
  `q` is escaped for `LIKE`.
- `status` and `source` take several values (`status=Draft&status=AwaitingConfirmation`).
- `from` and `to` are calendar dates (`YYYY-MM-DD`) read in the store's `timezone`:
  `created_at >= (from::date)::timestamp AT TIME ZONE tz` and `< (to::date + 1)…`.
- Newest first, 25 a page, `Page<OrderRow>` as the catalog's lists.
- Indexes: week 1's `(store_id, order_status, created_at)` and `(store_id, customer_id)` serve the
  pilot's volume (hundreds of orders a month). No trigram index until a measured need.

Each row's badge comes from `staffBadge` over the order, deposit, line, and shipment statuses read
with the row (E-09). The filter state lives in the page URL (FR-004).

**Alternatives considered**: separate search fields (slower for a moderator holding a phone);
full-text search (no need at this volume).

## R12. Who may do what

| Route | Guard |
|---|---|
| `GET /admin/orders`, `GET /admin/orders/:id` | active member (Clarifications Q1) |
| `POST /admin/orders/quote`, `POST /admin/orders`, `PATCH /admin/orders/:id` | `@RequirePermission('orders.create_manual')` |
| `GET /admin/customers/lookup?phone=` | `@RequirePermission('customers.read')` |
| `GET /admin/variants?forSale=true` | active member (week 3) |

`PermissionGuard` already refuses with 403 and writes `permission_denials`. The frontend hides
"new order", "edit", and the lookup without the box, using the member's permission list from
`auth/me`.

## R13. The frontend feature

**Decision**: `features/admin/orders/` with `orders-page.tsx`, `order-detail-page.tsx`,
`order-form-page.tsx` (new and edit), `api.ts`, `messages.ts`, and components only it uses
(filters, lines editor, variant picker, customer lookup, timeline, badge). Routes `/orders`,
`/orders/new`, `/orders/:id`, `/orders/:id/edit`, and an Orders item in the admin nav.

- The governorate select moves from `features/storefront/checkout/components` to
  `src/components/governorate-select.tsx`, since two features now use it (frontend AGENTS.md).
- The form is React Hook Form with `manualOrderSchema`. It can be saved with missing fields; it
  shows the missing list live from `missingFields` and the totals from the quote.
- Badge, status, source, missing-field, and timeline texts come from `messages.ts` keyed by the
  shared keys.
- The phone, order number, and SKU are `dir="ltr"` content.

## R14. Privacy

**Decision**: `scrub.ts` adds `customerphone` (the order's phone column name in the answers).
Price reasons are staff text about the price and stay readable. The list's `q` may be a phone: `PHONE_IN_TEXT` already masks phones inside strings
such as a URL. The new bodies use the week-5 field names (`customer.fullName`, `phone`, `street`…)
that are already scrubbed.

## R15. Tests

- **Shared (Vitest)**: `orders.test.ts`: `manualOrderSchema`, `missingFields`, the source rule.
- **Backend unit (Jest)**: `manual-order-rules.spec.ts`: repricing, merge, edit diff, history rows,
  last-line rule, manual price rule.
- **`test:db`**:
  - `order-draft-rules.db-spec.ts`: the three `missing_fields` checks;
  - `scenario-11-edit-around-confirmation.db-spec.ts`: on `AwaitingConfirmation`, cancel a line,
    change phone and address (allowed); set `Ready`, then each of address, quantity, variant,
    unit price, and a new line is refused by the triggers. The confirmation step goes through
    `operations.ts`'s `confirmOrder`, which throws until week 7, so that one `it` is pending with
    its due week, the rest runs now.
- **API e2e** (real database, as `orderflow_api`):
  - `admin-orders.e2e-spec.ts`: list, search (number, both phone forms, SKU), filters, detail,
    create complete and draft, complete a draft, edits, refusals (403 with denial row, 409 locked,
    stale, last line, incomplete), double create.
  - `scenario-01-storefront-order.e2e-spec.ts`: extended with the admin list and detail.
  - `scenario-13-phone-and-order-number.e2e-spec.ts`: manual orders with both phone forms; manual
    and storefront orders created concurrently.
  - `scenario-12-tenant-isolation.e2e-spec.ts`: store B's order id, number, phone, and variant
    under store A's member, for every new route.
- **Frontend (Vitest + RTL)**: list with filters in the URL, detail, form (draft, missing list,
  manual price reason, lookup hidden without permission), Arabic and English.
- **Playwright**: `e2e/manual-order-draft.spec.ts` (create a draft, complete it, find it in the
  list) and `scenario-01-storefront-order.spec.ts` extended to open the order in the admin.
