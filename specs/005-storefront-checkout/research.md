# Research: Storefront Cart and Guest Checkout

Each entry is a decision for week 5, with its reason and the alternatives that lost. Spec
references are to [spec.md](./spec.md). Earlier weeks' entries are cited as
`specs/00N-…/research.md Rn`.

## R1. Where the code lives

**Decision**: a new backend module `modules/orders`, which arrives with its first feature:

- `orders.public.controller.ts`: the cart quote and checkout, under
  `/api/public/stores/:slug/…`.
- `orders.service.ts`: the quote, and order creation in one `withTenant` transaction.
- `checkout-rules.ts`: pure functions for the quote, the problems on each line, the totals, and
  the comparison against the prices the customer saw. Unit-tested.

The orders module reads the catalog only through `StorefrontService`, which `CatalogModule` now
exports. The new method `StorefrontService.cartVariants(tx, storeId, ids)` runs inside the
caller's transaction and returns, for each id that is for sale in that store:

- the price and the available quantity, computed by the week-4 rules (`variantPrice`,
  `available`);
- the snapshot fields: product name, SKU, size, and color;
- the first photo.

It reads the store through `StoresService.resolvePublic`, extended to return `shippingFee`.

The orders module owns customer find-or-create this week, because customers exist only through
orders. Week 6's customer lookup may move it into a `customers` service, with no contract change.

On the frontend, one feature, `features/storefront/checkout/`, holds the cart page, the checkout
page, and the confirmation. The add-to-cart control on the product page sits in
`features/storefront/catalog` and writes to `stores/cart-store`. The cart count in the header is
read by `storefront-layout.tsx`.

**Rationale**: `apps/backend/AGENTS.md` keeps a module's tables to its own service, so pricing
stays with the catalog that decides it. The week-4 rules are reused, not copied, which keeps one
definition of "for sale", the price, and availability across the grid, the product page, the
cart, and the order. On the frontend, a feature cannot import another feature. The cart, the
checkout, and the confirmation share the quote hook, the line list, and the messages, so they
form one feature rather than two that would need code moved to `lib`.

**Alternatives considered**:

- A `cart` feature and a `checkout` feature, as `apps/frontend/AGENTS.md` lists: the shared
  quote hook and line list would have to move to `components` or `lib`, for no gain.
- Orders reading `product_variants` directly: this breaks the module rule.

## R2. Creation runs in the service transaction, guarded by the database

**Decision**: `OrdersService.createFromStorefront` runs one `withTenant(store.id)` transaction.
In order, it:

1. Reads the variants with `cartVariants` and checks every line: for sale, enough stock, and the
   price and fee the customer saw.
2. Finds or creates the customer (R5) and checks the per-phone limit (R7).
3. Allocates the number with `SELECT allocate_order_number($store, now())`.
4. Inserts the order, its lines with their snapshots, and one `order_status_history` row: subject
   `Order`, `old_status` null, `new_status` `AwaitingConfirmation`, `changed_by` null.

Any refusal throws before step 3, or rolls back after it. Either way, nothing is written and the
number is given back, as `allocate_order_number` was built to do
(`specs/001-data-model` research.md R4).

The database still enforces the money and completeness rules, with the week-1 constraints:

- `orders_total_check`;
- `order_items_line_total_check`;
- `orders_complete_unless_draft_check`;
- the phone format check;
- the composite same-store foreign keys (E-03).

**Rationale**: plan.md §6 puts *transitions* in database functions, so that week 7's
confirmation and reservation are atomic under a race. Creation is not a transition, and it needs
no lock beyond the counter row and the customer row. The pricing rules already exist as
unit-tested TypeScript (week 4). Copying them into PL/pgSQL would leave two definitions of the
price.

**Alternatives considered**:

- A `create_order(...)` SQL function: atomic, but it re-implements pricing and "for sale" in a
  second language, and reports per-line problems badly through `RAISE`. Revisit in week 6 if
  manual orders need the same path from SQL.
- Prisma `upsert` for the customer: it reads, then inserts, so two concurrent first orders from
  one phone would race to P2002.

## R3. The cart is a list of ids and quantities; the server quotes it

**Decision**: `stores/cart-store.ts` (Zustand, persisted to `localStorage` under
`orderflow-cart`) holds, per slug:

- `lines: { variantId, productId, quantity }[]`, where `productId` is kept only to link back to
  the product page;
- `checkoutKey` (R6).

The cart page, the checkout page, and the send all call `POST /api/public/stores/:slug/cart` with
the lines. The answer is the quote: each line's name, size, color, photo, unit price, line total,
stock label, and `problem`, then the subtotal, the fee, the total, and `ready`
(contracts/http-api.md).

The quote is a `POST` because it carries a body. It is read-only, answers `no-store`, and is
throttled by the week-4 `public` limit.

**Rationale**: `apps/frontend/AGENTS.md` and FR-002 require exactly this split: only the API
holds prices, availability, and totals. One endpoint serves the cart, the checkout summary, and
the refused-order answer, so they cannot disagree.

**Alternatives considered**:

- One `GET /products/:id` per line: N requests, and the fee and totals would be computed in the
  browser, against FR-003.
- `GET /cart?lines=…`: works, but the query string grows with 20 lines, and the body is easier
  to validate with the shared schema.

## R4. Quantity limits without revealing stock above the threshold

**Decision**: `specs/004-storefront` FR-012 and FR-024 forbid sending an available quantity above
the store's low-stock threshold. The quote therefore keeps the week-4 `StorefrontStock` label
(`in_stock`, `low` with `left`, or `sold_out`) and adds `problem` per line:

- `null`;
- `unavailable`: not for sale, another store's, or unknown;
- `sold_out`;
- `not_enough`: the requested quantity is above available, with no number unless the label is
  `low`.

The quantity picker allows 1 to 10 (FR-005), capped at `left` when the label is `low`. A
`not_enough` line on an `in_stock` label says "this quantity is not available, lower it" without
a number.

The server checks the same limits on send: 1 to 10 per line, at most 20 lines, and quantity no
more than available.

**Rationale**: the week-4 clarification exists so competitors cannot read the store's stock.
Showing `min(available, 10)` would reveal every number up to 10. The case it costs is rare: more
than the threshold is available, but fewer than the customer asked for.

**Alternatives considered**: sending `maxQuantity` per line, which leaks stock up to 10.

## R5. One customer per phone, without a race

**Decision**: the customer row comes from one statement inside the order transaction:

```sql
INSERT INTO customers (store_id, full_name, phone_e164) VALUES ($1, $2, $3)
ON CONFLICT (store_id, phone_e164) DO UPDATE SET phone_e164 = EXCLUDED.phone_e164
RETURNING id
```

The no-op `DO UPDATE`:

- returns the existing id;
- leaves `full_name` alone (clarification Q5);
- locks the customer row until commit. Two concurrent first orders from one phone therefore
  queue on the unique index and end with one customer (US4-5), and the per-phone count in R7 is
  exact.

`orderflow_app` already has `UPDATE (phone_e164)` from the week-1 column grants.

**Rationale**: an atomic upsert is the only race-free find-or-create in one statement. The lock
gives R7 its correctness for free.

**Alternatives considered**: `ON CONFLICT DO NOTHING` followed by a `SELECT`. It does not lock
the row, so two orders could both pass the per-phone limit.

## R6. A double tap creates one order: a checkout key on the order

**Decision**: add a nullable column `orders.checkout_key uuid`, with `@@unique([storeId,
checkoutKey])`. PostgreSQL treats nulls as distinct, so week 6's manual orders, which carry no
key, are unaffected.

- The browser makes the key with `crypto.randomUUID()` the first time a cart is sent, and keeps
  it in `cart-store` until an order succeeds. The key is spent only by a created order. A refusal
  writes nothing, so the customer fixes the form and sends again with the same key.
- On send, the service first looks the key up inside the transaction. If an order has it, the
  service returns that order's confirmation with `200` instead of `201`.
- Two sends in flight at the same moment: the second insert waits on the unique index, then
  fails with P2002 on `orders_store_id_checkout_key_key`. The service catches it, reads the
  winner in a new `withTenant`, and returns its confirmation.
- The confirmation is built from the stored order and its line snapshots, so a replay is
  identical to the original.

The key is never updated: the week-1 column grants predate it, so `orderflow_app` gets no
`UPDATE` on it.

**Rationale**: the key and the order commit together, so there is no window where one exists
without the other. This survives restarts, needs no store, and adds one column.

**Alternatives considered**:

- `@nestjs/idempotency`, the first-party package `apps/backend/AGENTS.md` points to. It needs a
  store we would write ourselves for Prisma, or Redis; in-memory storage is refused in
  production. Its record is written outside the business transaction, and it adds a table and a
  dependency, so a crash between the order commit and the record leaves a window. The column
  covers the one route that needs it.
- Disabling the button only: this does not cover a retry after a dropped connection.

## R7. Two order limits: per phone and per address

**Decision**:

- **Per address** (30 per 10 minutes): a named `checkout` throttler in `common/throttle`, and a
  `CheckoutThrottled()` decorator used only on `POST …/orders`. It sits next to the week-4
  `public` limit, which the cart quote keeps. It is in memory, like the others: one API instance
  in the pilot. The `trust proxy` setting from week 2 gives it the client's address behind Nginx.
- **Per phone** (3 per hour per store): counted in the database inside the order transaction,
  after the customer row is locked (R5). The service counts that customer's `Storefront` orders
  with `created_at > now() - interval '1 hour'`, using index `(store_id, customer_id)`. At 3 it
  refuses with 429 `too_many_orders`, and the rollback removes a customer row it may have just
  created.

**Rationale**: clarification Q1. A throttler counts requests, so a customer refused twice for a
changed price would lose two of their three tries. Counting created orders measures what the rule
is about. The row lock makes the count exact under concurrency.

**Alternatives considered**: a throttler keyed by the phone in the body. It counts failed
attempts and needs the phone normalized before the guard runs.

## R8. The price the customer saw is checked, never used

**Decision**: the checkout body carries the expected `unitPrice` of each line and the expected
`shippingFee`, all copied from the last quote. The server prices every line itself (R2) and
compares. On any difference, or any line `problem`, it answers 409 `cart_changed` with:

- `reasons`: any of `price_changed`, `fee_changed`, `unavailable`, `sold_out`, `not_enough`;
- the fresh `quote`.

It writes nothing. The browser replaces its summary with the quote, and the customer sends again.
The expected values are only compared. The stored prices always come from the catalog, so
constitution I holds (FR-015, FR-016).

**Rationale**: clarification Q2. Comparing each line's price and the fee, not only the total,
catches a raise on one line offset by a cut on another.

**Alternatives considered**: comparing only the total, which misses offsetting changes.

## R9. Governorates

**Decision**: `packages/shared/src/governorates.ts` lists Egypt's 27 governorates as
`{ key, ar, en }`, where `key` is the English name (`Cairo`, `Giza`, `Alexandria`, …).

- `governorateSchema` accepts a key.
- The order stores the key in `orders.governorate`.
- Screens show `ar` or `en` by locale. This week that is the checkout; staff screens follow from
  week 6.

**Rationale**: the spec requires one fixed value whatever the customer's language. The column
stays text, so a GCC list can be added later (plan.md §7.1). The names are data that the API
validates and two surfaces show, so they live in the shared package with the schema, not in one
feature's `messages.ts`.

**Alternatives considered**:

- Storing the Arabic name: this fixes the stored value to one display language.
- A database table: there is no screen to edit it, and the list does not change.

## R10. Phone digits

**Decision**: `normalizeEgyptianPhone` in `packages/shared/src/phone.ts` first maps Arabic-Indic
digits (`٠`–`٩`) and Eastern Arabic-Indic digits (`۰`–`۹`) to `0`–`9`. Everything else is
unchanged. A shared test covers both digit sets.

**Rationale**: Arabic phone keyboards type these digits by default (spec edge case). The same rule
runs in the form and the API (FR-010).

## R11. What the browser keeps after an order

**Decision**:

- On `201` or a replayed `200`, the browser empties the cart and drops the checkout key.
- It writes the confirmation body to `localStorage` under `orderflow-last-order:{slug}`, through a
  small module in the checkout feature (`last-order.ts`), and opens `/order-placed`.
- That page reads only this record. When there is no record, it shows a short message and a link
  back to the store.
- The next order for the store overwrites the record.
- There is no API to read an order back (clarification Q3).

**Rationale**: clarification Q3. The record holds the number and the summary only: no name, no
phone, and no address (FR-031). `apps/frontend/AGENTS.md` keeps server data out of Zustand, and
this is not live server state; it is the device's receipt, never refetched. So it is a plain
`localStorage` record, not a store and not a query cache.

**Alternatives considered**:

- Router `location.state`: lost when the tab is closed.
- A secret link: rejected in clarification Q3.

## R12. Privacy of the checkout body

**Decision**: the request nests the customer fields under `customer`, which the shared scrubber
already redacts as a whole key, and adds `notes` to `SENSITIVE_KEY`. Customers often write an
address or a phone in their notes. A unit test checks that a checkout body passed to `scrubPii`
keeps no name, phone, address, or notes.

**Rationale**: constitution VII and FR-032. The scrubber lives in `packages/shared`, as the
constitution requires.

## R13. Routes on the storefront

**Decision**: under the store's base path (`/` on the subdomain, `/s/{slug}` locally):

- `/cart`: the cart;
- `/checkout`: the form and the summary;
- `/order-placed`: the confirmation.

`/checkout` with an empty cart redirects to `/cart`. All three are lazy routes inside the existing
storefront chunk, so customers never download admin code.

## R14. Tests

**Decision**:

- **Shared (Vitest)**:
  - `checkout.ts`: the field limits, duplicate lines refused, 1–10 and 20 lines;
  - `governorates.ts`;
  - phone digits;
  - `scrub`: notes.
- **Backend unit (Jest)**: `checkout-rules.spec.ts`. It covers:
  - the line problems;
  - the totals in piastres;
  - variant price versus base price;
  - the `price_changed` and `fee_changed` comparison;
  - that no number is sent above the threshold.
- **Backend e2e** (real PostgreSQL, logged in as `orderflow_api`):
  - `checkout.e2e-spec.ts`: US1 to US3 and the limits. Each refusal checks that there are no
    order, line, customer, or history rows, and that the counter is unchanged.
  - `scenario-01-storefront-order.e2e-spec.ts`: FR-033.
  - `scenario-13-phone-and-order-number.e2e-spec.ts`: FR-034, with 50 concurrent orders.
  - `scenario-12-tenant-isolation.e2e-spec.ts`, extended: FR-035.
- **`test:db`**:
  - `order-checkout-key.db-spec.ts`: the unique key, nulls allowed twice, no `UPDATE` grant on
    the key;
  - `record-rules`: unchanged, still green.
- **Frontend (Vitest + RTL)**:
  - `cart-store`: per slug, merge, limits;
  - the cart page: quote, problems, empty;
  - the checkout page: validation, Arabic errors, 409 refresh, 429;
  - the confirmation from the record;
  - add to cart on the product page.
- **Playwright**: `e2e/scenario-01-storefront-order.spec.ts`. A customer adds a pair, checks out
  in Arabic, and sees the number. FR-037.

**Rationale**: scenario 1 needs the HTTP path, the transaction, and the real database together,
so it is an API e2e test against PostgreSQL, like week 4's scenario 12. Constitution V is met: the
database is real. `operations.ts` keeps its week-7 and week-10 helpers; week 5 adds no
`describe.skip` scenario.
