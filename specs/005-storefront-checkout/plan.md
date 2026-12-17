# Implementation Plan: Storefront Cart and Guest Checkout

**Branch**: `005-storefront-checkout` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/005-storefront-checkout/spec.md`

## Summary

A customer adds size and color pairs to a cart. The cart is kept on the device for each store
and holds ids and quantities only. The customer then checks out as a guest with a name, an
Egyptian mobile number, a governorate, an area, and a street, and pays cash on delivery. The
store creates an `AwaitingConfirmation` order with a public number, line snapshots, the store's
flat fee, and one status-history row, and reserves nothing. The customer sees the number on a
confirmation page that survives a reload. Pages read Arabic right to left by default and English
left to right.

Two public routes join the week-4 storefront under `/api/public/stores/:slug`:

- **`POST …/cart`** prices a cart and writes nothing. The cart page, the checkout summary, and the
  refused-order answer all use this one quote.
- **`POST …/orders`** creates the order in one `withTenant` transaction (research.md R2). It
  re-prices every line through the catalog's exported `StorefrontService`, and refuses with 409
  `cart_changed` and a fresh quote when anything differs from what the customer saw (R8). It then:
  - upserts the customer with a row lock (R5);
  - counts that phone's orders in the last hour (R7);
  - allocates the number from the week-1 counter;
  - inserts the order, its lines, and the history row.

A `checkout_key` column with a unique index per store makes a double tap or a retry return the
first order (R6). It is the only schema change.

## Technical Context

**Language/Version**: TypeScript 6, Node 24

**Primary Dependencies**:

- Backend: NestJS 12.6 (`@nestjs/platform-express`), Prisma 7.10, Zod 4 through Standard Schema,
  and `@nestjs/throttler`.
- Frontend: React 19, React Router 8, TanStack Query 5, Zustand (persist), React Hook Form, Zod,
  Tailwind, and shadcn/ui.
- **No new dependency.** `@nestjs/idempotency` was considered and rejected (R6).

**Storage**: PostgreSQL 17.

- One migration: `orders.checkout_key` plus `UNIQUE (store_id, checkout_key)`.
- Writes go to `customers`, `orders`, `order_items`, `order_status_history`, and
  `order_counters`.
- Redis is not used. The throttlers stay in memory, with one API instance in the pilot.

**Testing**:

- Vitest:
  - shared: `checkout.ts`, `governorates.ts`, phone digits, `scrub`;
  - frontend: `cart-store`, the cart, checkout, and confirmation pages, and add to cart.
- Jest unit: `checkout-rules.spec.ts`.
- API e2e against the real database, logged in as `orderflow_api`:
  - `checkout.e2e-spec.ts`;
  - `scenario-01-storefront-order.e2e-spec.ts`;
  - `scenario-13-phone-and-order-number.e2e-spec.ts`;
  - `scenario-12-tenant-isolation.e2e-spec.ts`, extended.
- `test:db`: `order-checkout-key.db-spec.ts`.
- Playwright: `e2e/scenario-01-storefront-order.spec.ts` (research.md R14).

**Target Platform**: Linux containers behind Nginx and Cloudflare. Mobile browsers first (Android
Chrome, iOS Safari), then desktop.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-001: under 2 minutes from product page to order number.
- One quote is one indexed read of at most 20 variants.
- Order creation is one transaction with:
  - fewer than 30 statements at 20 lines;
  - the counter row lock;
  - the customer row lock.
- SC-004: 50 concurrent orders to one store all succeed, with distinct numbers.

**Constraints**:

- Prices travel as two-decimal strings and are summed in piastres.
- No body carries physical or reserved quantity, or a stock number above the threshold (R4).
- The confirmation carries no personal data (FR-031).
- The checkout body is scrubbed before Sentry (R12).
- Both routes answer `Cache-Control: no-store`.

**Scale/Scope**:

- 6 user stories and 37 functional requirements.
- 2 endpoints, and 1 column.
- 3 new storefront screens (cart, checkout, confirmation), plus add to cart and a header cart
  count.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Unit price, line totals, subtotal, fee, total, availability, status, and source are set by the API. Expected prices from the browser are compared and never stored (R8). Stripped keys (`total`, `status`, `source`, `storeId`) are never read | Pass |
| I. One transaction + history | Customer, number, order, lines, and the creation history row commit together or not at all (R2). The history row is `null → AwaitingConfirmation`, `changed_by` null | Pass |
| II. `store_id` + FK + index | The new column is on `orders`, which already has `store_id`, the FKs, and indexes. The unique index leads with `store_id` | Pass |
| II. Scoped; the slug is not authorization | The slug resolves the active store. Every read and write runs in `withTenant(store.id)`. A foreign variant is `unavailable`, exactly like an unknown one. The composite FK `(store_id, variant_id)` rejects a cross-store line in the database too | Pass |
| II. RLS | Unchanged policies cover every table written. Scenario 12 e2e is extended to checkout | Pass |
| II. Disabled member | Not applicable: no member on these routes. A disabled store answers `store_not_found` | Pass |
| III. Inventory integrity | No write to `inventory`, `inventory_reservations`, or `stock_movements` (FR-007). The number comes from `allocate_order_number` under the counter row lock; there is no `MAX + 1` | Pass |
| IV. Append-only, snapshots | The history row is insert-only (week-1 grants). Lines store name, SKU, size, color, and price. The order and its number are never deleted. `checkout_key` gets no `UPDATE` grant | Pass |
| V. Scenarios | Scenario 1 (to the stored order), scenario 13 (the customer part and concurrency), and the scenario-12 extension run on a real PostgreSQL. The admin half of scenario 1 is due in week 6, as the spec states | Pass |
| VI. Narrow scope | No payment gateway, no notifications, no customer accounts, no reservation, no fee screen, no order read-back. No new dependency | Pass |
| VII. Privacy | Phone, name, address, and notes are scrubbed (R12). The confirmation and the device record carry no personal data (R11) | Pass |
| VII. Phone | The shared `egyptianPhoneSchema` runs in the form and the API, stores E.164 `+20`, and now accepts Arabic-Indic digits (R10) | Pass |
| VII. Locale | Arabic RTL default, English LTR, direction from the locale only. Errors are Arabic in `messages.ts`. Governorate names are in both languages (R9). Phone and number fields are `dir="ltr"` as content, not layout | Pass |
| Stack | Locked stack only. Throttling through `@nestjs/throttler` | Pass |
| No empty folders | `modules/orders` and `features/storefront/checkout` arrive with their code. No tracking or admin orders folder | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Four design points were tested
against the principles:

- **Creation in the service, not a SQL function (R2).** plan.md §6 assigns *transitions* to
  database functions. Creation is not a transition, and pricing already lives in tested
  TypeScript. The database still enforces totals, line totals, completeness, phone format,
  same-store links, and number allocation. This is recorded below for week 7 to revisit.
- **The orders module reads the catalog through `StorefrontService.cartVariants` (R1)**, inside
  its own transaction. No module reads another's tables.
- **The last-order receipt in `localStorage` (R11)** is not server state kept in Zustand. It is a
  plain record the device wrote once and never refetches, holding no personal data.
- **One checkout feature for cart, checkout, and confirmation (R1)** keeps feature imports legal
  without moving code to `lib`.

## Project Structure

### Documentation (this feature)

```text
specs/005-storefront-checkout/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R14: module layout, creation transaction, quote, stock privacy, customer upsert, checkout key, limits, price check, governorates, digits, receipt, scrub, routes, tests
├── data-model.md        # checkout_key; what an order writes; validation; client-only state
├── quickstart.md        # validation guide
├── contracts/
│   ├── http-api.md      # POST …/cart, POST …/orders, answers and refusals
│   └── shared.md        # checkout.ts, governorates.ts, phone and scrub changes
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── checkout.ts (+ .test.ts)                       # schemas, limits, CartQuote, OrderConfirmation
├── governorates.ts (+ .test.ts)                   # 27 governorates, key/ar/en
├── phone.ts (+ .test.ts)                          # + Arabic-Indic digits
├── scrub.ts (+ .test.ts)                          # + notes
└── index.ts                                       # + exports

apps/backend/
├── prisma/
│   ├── schema.prisma                              # Order.checkoutKey, @@unique([storeId, checkoutKey])
│   └── migrations/…_order_checkout_key/
├── src/
│   ├── app.module.ts                              # + OrdersModule
│   ├── common/throttle/throttled.decorator.ts     # + `checkout` throttler (30 / 10 min / IP), CheckoutThrottled()
│   └── modules/
│       ├── stores/stores.service.ts               # resolvePublic + shippingFee
│       ├── catalog/
│       │   ├── catalog.module.ts                  # exports StorefrontService
│       │   └── storefront.service.ts              # + cartVariants(tx, storeId, ids)
│       └── orders/
│           ├── orders.module.ts
│           ├── orders.public.controller.ts        # POST /api/public/stores/:slug/{cart,orders}
│           ├── orders.service.ts                  # quote; createFromStorefront (R2, R5–R8)
│           ├── checkout-rules.ts (+ .spec.ts)     # line problems, totals, expected-price comparison, confirmation mapping
│           └── orders.errors.ts                   # cartChanged, tooManyOrders
└── test/
    ├── checkout.e2e-spec.ts
    ├── scenario-01-storefront-order.e2e-spec.ts
    ├── scenario-13-phone-and-order-number.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts   # + checkout with store B's variant under store A
    ├── support/checkout.ts                        # cart and checkout body builders, row counters
    └── db/order-checkout-key.db-spec.ts

apps/frontend/src/
├── app/
│   ├── storefront-routes.tsx                      # + /cart, /checkout, /order-placed
│   └── layouts/storefront-layout.tsx              # + cart link with count
├── stores/cart-store.ts (+ .test.ts)              # per-slug lines and checkoutKey
└── features/storefront/
    ├── catalog/
    │   ├── product-page.tsx (+ test)              # + quantity and add to cart
    │   └── messages.ts                            # + add-to-cart text
    └── checkout/
        ├── api.ts                                 # useCartQuote, usePlaceOrder
        ├── messages.ts                            # ar / en: cart, form, errors, confirmation
        ├── last-order.ts (+ .test.ts)             # the device's receipt (R11)
        ├── cart-page.tsx (+ .test.tsx)
        ├── checkout-page.tsx (+ .test.tsx)
        ├── order-placed-page.tsx (+ .test.tsx)
        └── components/
            ├── cart-lines.tsx                     # lines with problems, quantity, remove
            ├── order-summary.tsx                  # subtotal, fee (free at 0), total, COD
            ├── quantity-stepper.tsx
            └── governorate-select.tsx

e2e/scenario-01-storefront-order.spec.ts
```

**Structure Decision**: this follows the modular-monolith layout in `apps/backend/AGENTS.md` and
`apps/frontend/AGENTS.md`.

- **Backend**: `orders` arrives with its first feature, holding only a public controller this
  week, since admin endpoints arrive in week 6. It reaches the catalog through the exported
  `StorefrontService`, and the store through `StoresService` (R1).
- **Frontend**: one `checkout` feature holds the three pages that share the quote, and the product
  page writes to the shared `cart-store`.

## Complexity Tracking

No constitution violation needs justification. The points below are choices to revisit.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| `orders.checkout_key` with a unique index (R6) | A double tap or a retry after a dropped answer must not create two orders (FR-023), and the key must commit with the order | Disabling the button misses retries. `@nestjs/idempotency` needs a store we would write ourselves, and its record is not in the order's transaction |
| Creation in a service transaction, not a SQL function (R2) | Pricing and "for sale" stay in one tested TypeScript definition, shared with the week-4 storefront. **Revisit in week 6–7** if manual orders or confirmation need creation callable from SQL | A PL/pgSQL `create_order` duplicates pricing in a second language and reports per-line problems badly |
| Per-phone limit counted in SQL under the customer row lock (R7) | Clarification Q1 counts orders, not attempts, and must be exact under concurrency | A throttler keyed by phone counts refused attempts, and runs before the phone is normalized |
