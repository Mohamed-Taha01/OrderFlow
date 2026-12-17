---

description: "Task list for week 5: storefront cart and guest checkout"
---

# Tasks: Storefront Cart and Guest Checkout

**Input**: Design documents from `/specs/005-storefront-checkout/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-033 to FR-037 and constitution V make tests part of the feature. Within
each story, write the test first and watch it fail before the code makes it pass.

**Organization**: Tasks are grouped by user story, so each story can be implemented and tested on
its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US6 from spec.md)

## Path and command conventions

- **Paths**:
  - Backend paths start at `apps/backend/`.
  - Frontend paths start at `apps/frontend/`.
  - Shared paths start at `packages/shared/`.
- **One migration** this week: `orders.checkout_key` (data-model.md § Schema change).
  `pnpm --filter @orderflow/api db:drift` must report no difference after it.
- **Citations**:
  - `data-model.md table.column` refers to [data-model.md](./data-model.md): what an order writes
    and the validation table.
  - Endpoint rows refer to [contracts/http-api.md](./contracts/http-api.md).
  - Types and schemas refer to [contracts/shared.md](./contracts/shared.md).
- **Public routes**, the week-4 rules:
  - Mark them `@PublicRoute()`.
  - Resolve the store with `StoresService.resolvePublic(slug)`, then read and write inside
    `TenantService.withTenant(store.id, …)`.
  - A malformed, unknown, or disabled slug answers 404 `store_not_found`.
  - Set `Cache-Control: no-store`.
- **Exposure**: no body carries physical or reserved quantity, a stock number above the
  threshold, a SKU, a status, a store id, or a customer id (FR-031, research.md R4).
- **Money**:
  - A two-decimal string.
  - Sums are computed in piastres (bigint) and never as floats.
  - The browser only formats money, with `formatMoney`.
- **Text**:
  - Checkout text goes in `features/storefront/checkout/messages.ts`, and add to cart in
    `features/storefront/catalog/messages.ts` (ar and en).
  - Use logical Tailwind classes only, and no hard-coded page `dir`. A phone or order number is
    `dir="ltr"` content inside the page.
  - Arabic is the default, and customer errors are in Arabic.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: The shared contract, the schema change, and the checkout limit.

- [X] T001 [P] Create packages/shared/src/governorates.ts per contracts/shared.md:
  - `EGYPT_GOVERNORATES`: the 27 governorates as `{ key, ar, en }`, where `key` is the English
    name (research.md R9).
  - `governorateSchema`, which accepts a key and fails with `invalid_governorate`
    (data-model.md `orders.governorate`).
  - `governorateName(key, locale)`.

  Add packages/shared/src/governorates.test.ts. It checks:
  - exactly 27 unique keys;
  - every entry has a non-empty `ar` and `en`;
  - a valid key is accepted;
  - an Arabic name and an unknown value are refused.
- [X] T002 [P] In packages/shared/src/phone.ts, map `٠`–`٩` and `۰`–`۹` to `0`–`9` before the
  existing steps (research.md R10, data-model.md `customers.phone_e164`). In
  packages/shared/src/phone.test.ts, add:
  - `٠١٠١٢٣٤٥٦٧٨` gives `+201012345678`;
  - `۰۱۰۱۲۳۴۵۶۷۸` gives the same;
  - mixed digits with spaces give the same.

  Every existing case must still pass.
- [X] T003 [P] In packages/shared/src/scrub.ts, add `notes` to `SENSITIVE_KEY` (research.md
  R12). In packages/shared/src/scrub.test.ts, scrub a full checkout body as in
  contracts/http-api.md. No name, phone, governorate, area, street, landmark, or notes value may
  remain.
- [X] T004 Create packages/shared/src/checkout.ts per contracts/shared.md:
  - `CART_MAX_LINES` and `LINE_MAX_QUANTITY`;
  - `cartLineSchema` and `cartQuoteRequestSchema`, which refuse a duplicate `variantId` with
    `duplicate_line`;
  - `checkoutCustomerSchema` and `checkoutSchema`, following the data-model.md § Validation
    table: `orders.customer_name`, `orders.customer_phone`, `orders.governorate`, `orders.area`,
    `orders.street`, `orders.landmark`, `orders.notes`, `orders.checkout_key`,
    `order_items.quantity`;
  - the types `CartQuote`, `CartQuoteLine`, `CartLineProblem`, `CartChangeReason`,
    `CartChangedBody`, `OrderConfirmation`, and `OrderConfirmationLine`.

  The text rules: trim, then empty is `required` when the field is required and `null` when it
  is optional, then the length checks. Unknown keys are stripped. Messages are codes. Export it
  from packages/shared/src/index.ts, with governorates.ts.
- [X] T005 [P] Write packages/shared/src/checkout.test.ts. It covers:
  - every field limit at its boundary (1 and 2 characters for the name, 100 and 101, …);
  - spaces only gives `required`;
  - an empty landmark and empty notes give `null`;
  - 0 lines and 21 lines are refused;
  - quantities 0, 11, and 1.5 are refused;
  - a duplicate variant is refused;
  - a `total` or `status` key is stripped;
  - a phone in Arabic-Indic digits gives E.164;
  - an expected price `450` (without decimals) is refused.
- [X] T006 Add `checkoutKey String? @map("checkout_key") @db.Uuid` and
  `@@unique([storeId, checkoutKey])` to `Order` in apps/backend/prisma/schema.prisma
  (data-model.md `orders.checkout_key`). Generate the migration `order_checkout_key` with
  `prisma migrate dev --create-only`, or use the `migrate diff` path in
  `apps/backend/AGENTS.md` if it refuses non-interactively. Then run `pnpm db:deploy` and
  `db:drift`. Add no grant: `checkout_key` must stay non-updatable.

  In the same task, append two decisions to the root plan.md §24, as the constitution requires
  before code departs from plan.md:
  - **E-14**: a storefront order is created in one service transaction (`withTenant`), not in a
    database function. The database guards totals, line totals, completeness, phone format,
    same-store links, and the number. Transitions from week 7 stay database functions
    (research.md R2).
  - **E-15**: `orders.checkout_key` with `UNIQUE (store_id, checkout_key)` makes a repeated
    checkout return the first order (research.md R6).
- [X] T007 [P] In apps/backend/src/common/throttle/throttled.decorator.ts:
  - Add a named `checkout` throttler: 30 per 10 minutes per IP.
  - Add a `CheckoutThrottled()` decorator that skips `ip`, `email`, and `public`.
  - Make `Throttled()` and `PublicThrottled()` skip `checkout`, so their limits are unchanged
    (research.md R7).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The store's fee, the catalog read for cart lines, the orders module, the cart store,
and the checkout feature frame.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T008 Extend `resolvePublic(slug)` in apps/backend/src/modules/stores/stores.service.ts to
  return `shippingFee` as a two-decimal string, as well (data-model.md `orders.shipping_fee`,
  from `stores.shipping_fee`). Keep the week-4 callers compiling.
- [X] T009 Add `cartVariants(tx, storeId, variantIds)` to
  apps/backend/src/modules/catalog/storefront.service.ts (research.md R1). It:
  - selects the published variants of published products among the ids, with the product name,
    base price, override, SKU, size, color, inventory rows, and the product's images;
  - maps each one with the existing `variantPrice`, `available`, and `orderedImages` (first
    photo of the variant's color, else the first general photo);
  - returns `{ variantId, productId, name, sku, size, color, imageUrl, unitPrice, available }`.

  An id that is not for sale, or that belongs to another store, is simply absent. Export
  `StorefrontService` from apps/backend/src/modules/catalog/catalog.module.ts.
- [X] T010 [P] Create apps/backend/src/modules/orders/checkout-rules.ts with the signatures of
  research.md R4 and R8. The story tasks fill in the bodies:
  - `quoteLines(requested, variants, threshold, shippingFee)` returns a `CartQuote`;
  - `changeReasons(quote, expected)`;
  - `toConfirmation(order, items)`.
- [X] T011 [P] Create apps/backend/src/modules/orders/orders.errors.ts:
  - `cartChanged(reasons, quote)`: 409 with the `CartChangedBody` shape;
  - `tooManyOrders()`: 429 `too_many_orders`.

  Check that apps/backend/src/common/errors/http-exception.filter.ts passes the extra `reasons`
  and `quote` keys through. If not, let `ApiError` carry extra keys.
- [X] T012 Create apps/backend/src/modules/orders/orders.module.ts (imports `CatalogModule` and
  `StoresModule`), orders.service.ts, and orders.public.controller.ts at `public/stores/:slug`.
  The handlers are added by the stories. Each one has:
  - `@PublicRoute()`;
  - `@Header('Cache-Control', 'no-store')`;
  - the week-4 `storeSlug` check, moved to a helper the two controllers share inside
    `modules/stores` if it is only local today.

  Register `OrdersModule` in apps/backend/src/app.module.ts.
- [X] T013 [P] Create apps/backend/test/support/checkout.ts with:
  - builders for a quote body and a checkout body, with a fresh `checkoutKey`;
  - `countRows(storeId)`, which returns the counts of `customers`, `orders`, `order_items`, and
    `order_status_history`, and the counter's `last_value`, read as the owner connection;
  - a helper that sets `stores.shipping_fee`.

  Reuse apps/backend/test/support/storefront.ts for the store, products, and stock.
- [X] T014 [P] Create apps/frontend/src/stores/cart-store.ts, persisted as `orderflow-cart`
  (data-model.md § Client-only state). Per slug it holds `lines` and `checkoutKey?`, with:
  - `add(slug, line)`, which merges a variant already in the cart and caps at
    `LINE_MAX_QUANTITY`;
  - `setQuantity`, `remove`, `clear(slug)`, `ensureCheckoutKey(slug)` (`crypto.randomUUID()`),
    and `count(slug)`.

  At `CART_MAX_LINES`, a new line is refused and `add` returns false. Add
  apps/frontend/src/stores/cart-store.test.ts. It covers per-slug separation, merge, caps,
  clear, a key that stays stable until clear, and the data persisting.

  On rehydrate, drop any saved line whose `variantId` is not a uuid or whose quantity is outside
  1–`LINE_MAX_QUANTITY`, and keep at most `CART_MAX_LINES` lines, so one damaged entry never
  makes the whole quote answer 400. A line with a valid id the store does not sell stays, and
  the quote marks it `unavailable` (spec edge cases). Test a damaged saved cart.
- [X] T015 [P] Create apps/frontend/src/features/storefront/checkout/messages.ts with `ar` and
  `en`:
  - the cart, empty cart, quantity, remove, and line problems (`unavailable`, `sold_out`,
    `not_enough` with and without a number);
  - subtotal, shipping, free shipping, total, and cash on delivery;
  - the form labels, the field error codes from contracts/http-api.md, and send;
  - the `cart_changed` notice for each reason, `too_many_orders`, and `too_many_requests`;
  - the confirmation title, order number, "the store will contact you to confirm", no recent
    order, back to the store, and retry.
- [X] T016 Create apps/frontend/src/features/storefront/checkout/api.ts with:
  - `checkoutKeys`;
  - `useCartQuote(slug, lines)`: `POST …/cart`, `staleTime: 0`, disabled when there are no
    lines;
  - `usePlaceOrder(slug)`: a mutation to `POST …/orders`.
- [X] T017 Add lazy routes `cart`, `checkout`, and `order-placed` to
  apps/frontend/src/app/storefront-routes.tsx, under the base path (research.md R13), pointing
  to the pages the stories create.

**Checkpoint**: the foundation is ready. Every week-4 test still passes, `db:drift` is clean, and
the orders module boots with no routes.

---

## Phase 3: User Story 1 - A customer puts items in a cart and reviews it (Priority: P1) 🎯 MVP

**Goal**: add to cart from the product page, a cart kept per store on the device, and a cart page
whose prices, availability, and totals come from the quote.

**Independent Test**: spec US1. Add 2 black M (3 available). White S (0) cannot be added. Leave
and come back, raise to 3, try 4, then remove.

### Tests for User Story 1

- [X] T018 [P] [US1] In apps/backend/src/modules/orders/checkout-rules.spec.ts, add the quote
  rules:
  - a variant price versus the base price (data-model.md `order_items.unit_price`);
  - `lineTotal` is unit × quantity (data-model.md `order_items.line_total`);
  - `subtotal` is only the lines with no problem;
  - `total` is subtotal + fee;
  - the problems `unavailable`, `sold_out`, and `not_enough`;
  - `stock.left` appears only at or below the threshold, so a `not_enough` line on `in_stock`
    carries no number;
  - `ready`;
  - piastre sums such as 3 × 0.10 give exactly `0.30`.
- [X] T019 [P] [US1] Create apps/backend/test/checkout.e2e-spec.ts, the quote part, against the
  real database. It covers:
  - a correct quote;
  - an archived product, an archived variant, an unknown id, and another store's id all give
    `unavailable` with no product fields;
  - sold out, and `not_enough`;
  - the fee from `stores.shipping_fee`;
  - 400 for duplicates and 21 lines;
  - 404 for a disabled store;
  - no body carries `physical`, `reserved`, or `sku`;
  - `countRows` unchanged, and inventory unchanged (FR-007).
- [X] T020 [P] [US1] Create apps/frontend/src/features/storefront/checkout/cart-page.test.tsx.
  It covers:
  - the quote rendered with totals in Arabic;
  - a problem line marked, with checkout disabled;
  - a quantity change refetches;
  - remove;
  - the empty cart with a link back;
  - the stepper capped at 10, and at `left` when the label is `low`.
- [X] T021 [P] [US1] Extend apps/frontend/src/features/storefront/catalog/product-page.test.tsx:
  - add to cart puts the pair and quantity in `cart-store`;
  - a `sold_out` pair cannot be added;
  - adding twice merges.

### Implementation for User Story 1

- [X] T022 [US1] Implement `quoteLines` in apps/backend/src/modules/orders/checkout-rules.ts per
  contracts/http-api.md § the quote (research.md R4).
- [X] T023 [US1] Add `quote(slug, lines)` to apps/backend/src/modules/orders/orders.service.ts:
  `resolvePublic`, then `withTenant` with `cartVariants`, then `quoteLines`. Add
  `POST cart` with `@PublicThrottled()` and `@Body({ schema: cartQuoteRequestSchema })` to
  orders.public.controller.ts.
- [X] T024 [P] [US1] Create apps/frontend/src/features/storefront/checkout/components/quantity-stepper.tsx
  (1 to max, with logical classes) and components/cart-lines.tsx: the photo, name, size, color,
  unit price, line total, problem text, stepper, and remove.
- [X] T025 [P] [US1] Create apps/frontend/src/features/storefront/checkout/components/order-summary.tsx:
  subtotal, shipping ("شحن مجاني" at `0.00`), total, and cash on delivery, all from the quote or
  the confirmation, with no arithmetic.
- [X] T026 [US1] Create apps/frontend/src/features/storefront/checkout/cart-page.tsx:
  - `useCartQuote` over `cart-store` lines;
  - loading, error-with-retry, and empty states (FR-028);
  - lines and summary;
  - "checkout" enabled only when `ready`.
- [X] T027 [US1] In apps/frontend/src/features/storefront/catalog/product-page.tsx, add a
  quantity stepper (1 to 10, or to `left` when the label is `low`) and "add to cart" for the
  selected in-stock pair, writing to `cart-store` with `productId`. Show a confirmation with a
  link to the cart. Add the texts to catalog/messages.ts.
- [X] T028 [US1] In apps/frontend/src/app/layouts/storefront-layout.tsx, add a cart link to
  `cart` showing `count(slug)` from `cart-store`.

**Checkpoint**: quickstart steps 1–2 pass, and T018–T021 are green.

---

## Phase 4: User Story 2 - A customer checks out as a guest and gets an order number (Priority: P1)

**Goal**: the checkout form and summary, order creation in one transaction, and the confirmation
page.

**Independent Test**: spec US2. 2 × 450 with a fee of 50, and the phone `01012345678`. The
confirmation shows the number. The stored order matches data-model.md § What a storefront order
writes, with no reservation and available stock unchanged.

### Tests for User Story 2

- [X] T029 [P] [US2] Create apps/backend/test/scenario-01-storefront-order.e2e-spec.ts (FR-033).
  Through `POST …/orders`, check every row and value in data-model.md § What a storefront order
  writes:
  - `orders.order_number`, `orders.source`, `orders.order_status`, `orders.payment_method`,
    `orders.deposit_status`, `orders.collection_status`, `orders.subtotal`,
    `orders.shipping_fee`, `orders.total`, `orders.balance_due`, `orders.created_by`;
  - the snapshots `orders.customer_name` … `orders.landmark`;
  - `order_items.product_name`, `order_items.sku`, `order_items.size`, `order_items.color`,
    `order_items.catalog_unit_price`, `order_items.unit_price`, `order_items.line_status`;
  - one `order_status_history` row, `null → AwaitingConfirmation`, with
    `order_status_history.changed_by` null;
  - `inventory` unchanged, and no `inventory_reservations` row.

  Also check that the 201 body has no name, phone, address, or id. Add a fee-0 case where
  `total = subtotal`.
- [X] T030 [P] [US2] Add apps/frontend/src/features/storefront/checkout/checkout-page.test.tsx,
  the success part:
  - the form with the governorate select in Arabic;
  - the summary from the quote;
  - send posts the expected prices and fee with the checkout key;
  - on 201: the cart is cleared, `last-order` is written, and the page navigates to
    `order-placed`.
- [X] T031 [P] [US2] Add apps/frontend/src/features/storefront/checkout/order-placed-page.test.tsx
  and last-order.test.ts:
  - the record renders the number, lines, totals, and the contact note;
  - no record gives the fallback with a link to the store;
  - the record is per slug, and overwritten by the next order.

### Implementation for User Story 2

- [X] T032 [US2] Implement `toConfirmation` in apps/backend/src/modules/orders/checkout-rules.ts,
  from the stored order and line snapshots (contracts/http-api.md `OrderConfirmation`).
- [X] T033 [US2] Add `createFromStorefront(slug, input)` to
  apps/backend/src/modules/orders/orders.service.ts, the success path of research.md R2. In one
  `withTenant`:
  1. `cartVariants` and `quoteLines`.
  2. The customer upsert of R5 with `$queryRaw` (data-model.md `customers.full_name`,
     `customers.phone_e164`).
  3. `SELECT allocate_order_number($1, now())`.
  4. Insert the order with the values in data-model.md § orders, field by field:
     `orders.order_number`, `orders.customer_id`, `orders.source`, `orders.order_status`,
     `orders.missing_fields`, `orders.payment_method`, `orders.deposit_status`,
     `orders.collection_status`, `orders.subtotal`, `orders.shipping_fee`, `orders.total`,
     `orders.balance_due`, `orders.notes`, `orders.customer_name`, `orders.customer_phone`,
     `orders.governorate`, `orders.area`, `orders.street`, `orders.landmark`,
     `orders.created_by`, and `orders.checkout_key`.
  5. Insert the lines with data-model.md § order_items: `order_items.variant_id`,
     `order_items.product_name`, `order_items.sku`, `order_items.size`, `order_items.color`,
     `order_items.catalog_unit_price`, `order_items.unit_price`,
     `order_items.price_override_reason`, `order_items.quantity`, `order_items.line_total`, and
     `order_items.line_status`.
  6. Insert the history row with data-model.md § order_status_history:
     `order_status_history.order_id`, `order_status_history.subject`,
     `order_status_history.subject_id`, `order_status_history.field`,
     `order_status_history.old_status`, `order_status_history.new_status`, and
     `order_status_history.changed_by`.

  Return `toConfirmation`. Add `POST orders` with `@CheckoutThrottled()`,
  `@Body({ schema: checkoutSchema })`, and `@HttpCode(201)` to orders.public.controller.ts.
  Refusals are added in US3 and US4.
- [X] T034 [P] [US2] Create apps/frontend/src/features/storefront/checkout/components/governorate-select.tsx
  over `EGYPT_GOVERNORATES`, showing `ar` or `en` by locale and submitting the key.
- [X] T035 [P] [US2] Create apps/frontend/src/features/storefront/checkout/last-order.ts:
  `saveLastOrder(slug, confirmation)` and `readLastOrder(slug)` under
  `orderflow-last-order:{slug}` (research.md R11). It reads defensively: a broken JSON value
  counts as no record.
- [X] T036 [US2] Create apps/frontend/src/features/storefront/checkout/checkout-page.tsx:
  - React Hook Form with `zodResolver(checkoutCustomerSchema)` for name, phone (`dir="ltr"`,
    `inputMode="tel"`), governorate, area, street, landmark, and notes;
  - the summary from `useCartQuote`;
  - send builds the `checkoutSchema` body from `cart-store`, the quote's prices and fee, and
    `ensureCheckoutKey`;
  - on success: `saveLastOrder`, `clear(slug)`, then navigate to `order-placed`;
  - an empty cart redirects to `cart`.
- [X] T037 [US2] Create apps/frontend/src/features/storefront/checkout/order-placed-page.tsx from
  `readLastOrder`: the number (`dir="ltr"`), lines, `order-summary`, cash on delivery, and the
  contact note. With no record, show the fallback.

**Checkpoint**: quickstart steps 4–5 pass, and T029–T031 are green.

---

## Phase 5: User Story 3 - An order that cannot be created is refused with a clear reason (Priority: P1)

**Goal**: every refusal writes nothing and spends no number. The form keeps its input and shows
what to fix.

**Independent Test**: spec US3. No street, the phone `0101234`, an archived pair, 5 where 3 are
available, and a raised price. Each is refused, and `countRows` and the counter are unchanged.

### Tests for User Story 3

- [X] T038 [P] [US3] In apps/backend/src/modules/orders/checkout-rules.spec.ts, add
  `changeReasons`:
  - equal prices give `[]`;
  - one line's price up and another down with the same total still gives `price_changed`;
  - the fee changed gives `fee_changed`;
  - line problems become reasons.
- [X] T039 [P] [US3] Extend apps/backend/test/checkout.e2e-spec.ts with refusals. Each one
  asserts the status, the code, and the body shape, and that `countRows` and the counter
  `last_value` are unchanged:
  - 400 `fields` for a missing street, a name of spaces, an invalid phone, an unknown
    governorate, and notes of 501 characters;
  - 409 `cart_changed` for an archived variant, a sold-out pair, quantity above available, a
    changed price, and a changed fee, each with the fresh `quote`;
  - a body carrying `total: "1"`, `status`, `source`, and `storeId` stores catalog prices and
    `Storefront` (US3-7);
  - 404 for a disabled store.
- [X] T040 [P] [US3] Extend apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts (FR-035):
  - under store A's address, a checkout naming store B's variant gives 409 `cart_changed` with
    that line `unavailable`, exactly like an unknown uuid;
  - nothing is written in either store.
- [X] T041 [P] [US3] Extend apps/frontend/src/features/storefront/checkout/checkout-page.test.tsx
  with refusals:
  - client-side required and phone errors in Arabic, before any request;
  - a 400 `fields` maps onto the fields;
  - a 409 replaces the summary with `quote` and shows the reasons, with the input kept;
  - a 429 message;
  - a network error offers retry, with the input kept.

### Implementation for User Story 3

- [X] T042 [US3] Implement `changeReasons` in apps/backend/src/modules/orders/checkout-rules.ts
  (research.md R8). Compare each line's expected `unitPrice` and the expected `shippingFee` in
  piastres.
- [X] T043 [US3] In `createFromStorefront`, throw `cartChanged(reasons, quote)` when there are
  reasons. Do it before the customer upsert and before `allocate_order_number`, so nothing is
  written and no number is spent (FR-014).
- [X] T044 [US3] In apps/frontend/src/features/storefront/checkout/checkout-page.tsx, handle:
  - 400: `setError` per field, through the messages;
  - 409: put `quote` into the query cache for `useCartQuote`, and show the reason notice;
  - 429: show `too_many_orders` or `too_many_requests`;
  - others: an error with retry.

  The form values are never reset on an error (FR-012).

**Checkpoint**: quickstart step 3 passes, and T038–T041 are green.

---

## Phase 6: User Story 4 - The same phone is the same customer in that store (Priority: P1)

**Goal**: one customer per normalized phone per store, with the name kept, an exact count under
concurrency, and the per-phone order limit.

**Independent Test**: spec US4. Two orders in store A with `01012345678` and
`+20 10 1234 5678` give one customer with two orders. The same phone in store B gives its own
customer.

### Tests for User Story 4

- [X] T045 [P] [US4] Create apps/backend/test/scenario-13-phone-and-order-number.e2e-spec.ts, the
  customer part (FR-034):
  - the two forms above, plus Arabic-Indic digits, give one `customers` row;
  - a second order with another name leaves `customers.full_name` as it was, and
    `orders.customer_name` holds the new name;
  - the same phone in store B gives a separate row;
  - two concurrent first orders from one new phone give one customer (US4-5).
- [X] T046 [P] [US4] Extend apps/backend/test/checkout.e2e-spec.ts with the per-phone limit
  (research.md R7):
  - 3 orders succeed, and the 4th within the hour gives 429 `too_many_orders`;
  - `countRows` and the counter are unchanged after the 4th;
  - another phone still succeeds;
  - an order whose `created_at` is backdated by more than an hour as the owner does not count;
  - the per-address limit (FR-024): 30 sends from one `X-Forwarded-For` address with 30
    distinct phones succeed or refuse normally, and the 31st within 10 minutes gives 429
    `too_many_requests`, with `countRows` and the counter unchanged; another address still
    succeeds.

### Implementation for User Story 4

- [X] T047 [US4] In `createFromStorefront`, after the customer upsert (which takes the row lock,
  research.md R5), count that customer's `Storefront` orders with
  `created_at > now() - interval '1 hour'`. At 3, throw `tooManyOrders()` before
  `allocate_order_number`.

**Checkpoint**: quickstart steps 6 and 8 pass, and T045–T046 are green.

---

## Phase 7: User Story 5 - Two orders at the same moment get different numbers (Priority: P1)

**Goal**: distinct numbers under concurrency, no number spent by a refusal, the Cairo month, and
one order per checkout key.

**Independent Test**: spec US5. 50 orders sent at once to one store give 50 orders with 50
distinct numbers. A double send with one key gives one order.

### Tests for User Story 5

- [X] T048 [P] [US5] Extend apps/backend/test/scenario-13-phone-and-order-number.e2e-spec.ts. It
  covers:
  - 50 concurrent `POST …/orders` with 50 distinct phones, each sent with its own
    `X-Forwarded-For` address so the `checkout` throttler is not hit (the app trusts loopback,
    week-2 `trust proxy`; no test-only setting in the code), give 50 orders with distinct consecutive numbers under the
    store's code (SC-004);
  - a refused send between two successes leaves no gap in the numbers.
- [X] T049 [P] [US5] Create apps/backend/test/db/order-checkout-key.db-spec.ts (data-model.md
  `orders.checkout_key`). It covers:
  - the same key twice in one store is refused by the unique index;
  - the same key in two stores is allowed;
  - two orders with a null key are allowed;
  - `asApp` cannot `UPDATE orders SET checkout_key`.
- [X] T050 [P] [US5] Extend apps/backend/test/checkout.e2e-spec.ts with the double send
  (FR-023):
  - the same body sent twice in sequence gives 201 then 200 with an identical body, and one
    order;
  - two sent concurrently give one order, and both answers carry the same number;
  - after a 409, the same key used with a fixed body succeeds.

### Implementation for User Story 5

- [X] T051 [US5] In `createFromStorefront` (research.md R6):
  - First, look up the order by `(storeId, checkoutKey)`. If it exists, return its
    `toConfirmation` with status 200.
  - On a P2002 for the `checkout_key` unique index (`isUniqueViolation`), read the winner in a
    new `withTenant` and return it with 200.
  - Make the controller set 200 or 201 from the service result.
- [X] T052 [US5] In apps/frontend/src/features/storefront/checkout/checkout-page.tsx, disable
  send while the mutation is pending. Treat 200 exactly like 201.

**Checkpoint**: quickstart step 7 passes, and T048–T050 are green.

---

## Phase 8: User Story 6 - The cart and checkout read in Arabic or in English (Priority: P1)

**Goal**: every new screen in both languages and directions, with Arabic errors.

**Independent Test**: spec US6. The cart, a refused checkout, a success, and the confirmation in
both languages, at phone and desktop width.

### Tests for User Story 6

- [X] T053 [P] [US6] In cart-page.test.tsx, checkout-page.test.tsx, and
  order-placed-page.test.tsx under apps/frontend/src/features/storefront/checkout/, add an
  English case for each page:
  - English labels, English governorate names, and amounts in English formatting;
  - the phone input and order number are `dir="ltr"` in both locales;
  - no element sets a page-level `dir`.

### Implementation for User Story 6

- [X] T054 [US6] Review every new component for logical classes (`ms-*`, `pe-*`, `text-start`,
  `start-*`) and for text taken only from messages.ts. Fix any `left`/`right` or hard-coded
  string in apps/frontend/src/features/storefront/checkout/ and the product-page additions.

**Checkpoint**: quickstart steps 9–10 pass.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: the end-to-end scenario, privacy, documentation, and the week's quality gates.

- [X] T055 Create e2e/scenario-01-storefront-order.spec.ts (Playwright, FR-037), reusing the
  helpers of e2e/first-milestone-storefront.spec.ts:
  1. A product with stock exists.
  2. Open `/s/{slug}` in Arabic, add a pair, open the cart, and check out with `01012345678` and
     a governorate.
  3. The confirmation shows `CODE-YYMM-NNNN`.
  4. Reload: it stays.
  5. The cart count is 0.
- [X] T056 [P] Check that a thrown error during checkout reaches Sentry scrubbed. Add a unit test
  in apps/backend/src/infrastructure/sentry/ (or extend an existing one) that runs
  `scrubSentryEvent` over an event whose `request.data` is a checkout body (research.md R12,
  FR-032).
- [X] T057 [P] Update the storefront tests that existed before this week, such as the
  storefront-layout and product-page tests and e2e/first-milestone-storefront.spec.ts, for the
  cart link and the add-to-cart control, without weakening their checks.
- [X] T058 Update plan.md once T059 passes:
  - the header "Delivery status" line names weeks 0–5 as done and week 6 as next;
  - the §23 progress sentence says cart and guest checkout shipped in week 5 (`specs/005-storefront-checkout`),
    and that the admin half of scenario 1 is due in week 6.
- [X] T059 Run quickstart.md end to end:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @orderflow/api test:db`,
    `pnpm --filter @orderflow/api test:e2e`, `pnpm test:e2e`, and `db:drift`;
  - the manual walk-through in Arabic and English, at phone and desktop width;
  - the SC-001 timing.

  Record any deviation in this file before closing the week.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependency.
  - T001, T002, T003, T006, and T007 can run together.
  - T004 needs T001 and T002.
  - T005 needs T004.
- **Foundational (Phase 2)**: needs Phase 1.
  - T008 → T009 → T012 in order.
  - T010, T011, T013, T014, and T015 are parallel.
  - T016 needs T004.
  - T017 needs the page files to exist; stub them as each story starts.
- **US1 (Phase 3)**: needs Phase 2. It is the MVP: the cart works without checkout.
- **US2 (Phase 4)**: needs US1's quote (T022–T023) and the cart page (T026).
- **US3 (Phase 5)**: needs US2's `createFromStorefront` and checkout page.
- **US4 (Phase 6)**: needs US2's `createFromStorefront`. It can run beside US3.
- **US5 (Phase 7)**: needs US2. It can run beside US3 and US4. T049 only needs T006.
- **US6 (Phase 8)**: needs the pages of US1–US3.
- **Polish (Phase 9)**: needs every story. T058 needs T059.

### Within Each User Story

- Write the tests first, and watch them fail.
- Rules, then service, then controller, then frontend api, then components, then page.
- The story is complete at its checkpoint before moving on.
- T033, T043, T047, and T051 all edit `createFromStorefront`. Do them in that order, never in
  parallel.

### Parallel Opportunities

- Setup: T001, T002, T003, T006, and T007.
- Foundational: T010, T011, T013, T014, and T015.
- US1: T018–T021 together, then T024 and T025 beside T022–T023.
- US2: T029–T031 together, then T034 and T035 beside T032–T033.
- US3: T038–T041 together.
- US4: T045 and T046.
- US5: T048–T050 together.
- Polish: T056 and T057.

---

## Parallel Example: User Story 1

```bash
# Tests first, together:
Task: "T018 quote rules in apps/backend/src/modules/orders/checkout-rules.spec.ts"
Task: "T019 quote e2e in apps/backend/test/checkout.e2e-spec.ts"
Task: "T020 cart page in apps/frontend/src/features/storefront/checkout/cart-page.test.tsx"
Task: "T021 add to cart in apps/frontend/src/features/storefront/catalog/product-page.test.tsx"

# Frontend components beside the backend implementation (T022–T023):
Task: "T024 quantity-stepper.tsx and cart-lines.tsx"
Task: "T025 order-summary.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2.
2. Phase 3 (US1): add to cart, the cart page, and the server quote.
3. **Stop and validate**: quickstart steps 1–2.

### Incremental Delivery

1. US1: the cart. The customer can collect items and see real prices.
2. US2: checkout and the number. This is the week's output (plan.md §18).
3. US3: every refusal writes nothing, which is the server-authoritative guarantee.
4. US4: one customer per phone, and the per-phone limit.
5. US5: concurrency and the double tap.
6. US6: the language and direction pass over every new page (Definition of Done item 8).
7. Polish: the Playwright scenario, then quickstart, then the plan.md status.

If the week slips:

- **Moves to week 6, in the open**: US5's 50-concurrent e2e (T048), since the week-1 counter
  test already proves 1,000 concurrent allocations.
- **Stays**: the double-tap key (T050–T052).

---

## Notes

- [P] tasks touch different files and have no dependency on an unfinished task.
- One migration and no new dependency. No admin screen this week: staff see orders in week 6.
- `inventory`, `inventory_reservations`, and `stock_movements` must be byte-for-byte unchanged by
  every checkout test.
- `operations.ts` is not touched. Week 5 has no pending database scenario to un-skip.
- Leave every change uncommitted for the owner to review.

## Implementation Notes and Deviations

Recorded when the week closed (2026-12-17).

- **Order of work**: the backend's quote, order, and replay code (T022, T032, T042, T043,
  T051) was written before its e2e tests (T018, T019, T029, T038–T040, T045–T050). The tests
  were then written against the contract, not the code, and each was seen to fail on a broken
  case before it was trusted. The frontend pages were also written before their tests
  (T020, T030, T031, T041, T053).
- **`quoteLines` takes no threshold**: the stock label comes from `StorefrontService.cartVariants`
  (catalog), so the pure function only prices and finds problems.
- **Shared pieces moved out of the features**: `QuantityStepper` lives in
  apps/frontend/src/components/quantity-stepper.tsx, not under checkout/components (T024),
  because the catalog's product page uses it too. `storePath` was added to
  apps/frontend/src/lib/store-address.ts for the same reason.
- **Store slug helper**: apps/backend/src/modules/stores/store-slug.ts (`storeSlug`) is shared by
  the catalog and orders controllers.
- **Checkout test helper**: apps/frontend/src/features/storefront/checkout/test-support.ts holds
  the quote and confirmation fixtures and a `fetch` stand-in for the three page tests.
- **Sentry (T056)**: apps/backend/src/infrastructure/sentry/instrument.spec.ts runs the installed
  `beforeSend` over a full checkout event.
- **The cart count** in the header is the sum of the quantities, not the number of lines (analyze
  A2).
- **Still open from T059**: the manual walk-through in Arabic and English at phone and desktop
  width, and the SC-001 timing, need a person. The Playwright scenario
  (e2e/scenario-01-storefront-order.spec.ts) covers the Arabic path end to end in about 9 seconds,
  including the admin setup.
- **Checks run at close**: `pnpm lint`, `pnpm typecheck`, and `pnpm test` (shared 276, API unit
  111, web 137); `test:db` (210, 7 pending for later weeks); API `test:e2e` (119); `pnpm test:e2e`
  (7 Playwright); `db:drift` reports no difference.

