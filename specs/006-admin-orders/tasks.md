---

description: "Task list for week 6: admin orders register and manual orders"
---

# Tasks: Admin Orders Register and Manual Orders

**Input**: Design documents from `/specs/006-admin-orders/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-039 to FR-043 and constitution V make tests part of the feature. Within
each story, write the test first and watch it fail before the code makes it pass.

**Organization**: Tasks are grouped by user story, so each story can be implemented and tested on
its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US7 from spec.md)

## Path and command conventions

- **Paths**:
  - Backend paths start at `apps/backend/`.
  - Frontend paths start at `apps/frontend/`.
  - Shared paths start at `packages/shared/`.
- **One migration** this week: `orders_draft_rules` (data-model.md § Migration).
  `pnpm --filter @orderflow/api db:drift` must report no difference after it.
- **Citations**:
  - `data-model.md Order.field` / `OrderLine.field` / `Customer.field` refer to the tables in
    [data-model.md](./data-model.md) § What this week writes; validation rules are in its
    § Validation table.
  - Endpoint sections refer to [contracts/http-api.md](./contracts/http-api.md).
  - Types and schemas refer to [contracts/shared.md](./contracts/shared.md).
  - `R<n>` refers to [research.md](./research.md).
- **Admin routes**, the week-2 rules:
  - Controllers are `@Controller('admin')`; the store comes from `@Member()` only.
  - A route with a permission box uses `@RequirePermission(key)`; `PermissionGuard` answers 403
    and writes the denial row.
  - Ids are parsed with `ParseUUIDPipe({ errorHttpStatusCode: 404 })`, so a malformed id is "not
    found" like a foreign one.
  - Every read and write runs in `TenantService.withTenant(member.storeId, …)`.
  - Answers set `Cache-Control: no-store`.
- **Money**: a two-decimal string. Sums in piastres (bigint), never floats. The browser only
  formats money, with `formatMoney`.
- **Text**: in `features/admin/orders/messages.ts` (ar and en), keyed by the shared status,
  source, badge, missing-field, and timeline keys. Logical Tailwind classes only, no hard-coded
  page `dir`. Phone, order number, and SKU are `dir="ltr"` content.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: The shared contract and the database rules every story relies on.

- [X] T001 [P] Write `packages/shared/src/orders.test.ts` first: `MANUAL_SOURCES` excludes `Storefront`; `createManualOrderSchema` accepts a body with every customer field null and no lines, refuses a missing source, `Storefront`, an invalid present phone, 51 lines, quantity 0 and 1000, `unitPrice` without `priceReason`, two lines of one variant at the same price; `editOrderSchema` accepts line `id`s and requires `expectedUpdatedAt`; `missingFields` returns each of the six keys in order and `[]` when complete; `orderListQuerySchema` takes repeated `status`/`source` and `YYYY-MM-DD` dates
- [X] T002 Implement `packages/shared/src/orders.ts` per contracts/shared.md § orders.ts, with field rules from data-model.md § Validation (`Order.customer_name`, `Order.customer_phone`, `Order.governorate`, `Order.area`, `Order.street`, `Order.landmark`, `Order.notes`, `OrderLine.quantity`, `OrderLine.unit_price`, `OrderLine.price_override_reason`), reusing `egyptianPhoneSchema`, `governorateSchema`, and the trimming helpers from `checkout.ts` (export them from a small internal module rather than copying); export it from `packages/shared/src/index.ts`
- [X] T003 [P] Add `customerphone` to `SENSITIVE_KEY` in `packages/shared/src/scrub.ts` with a case in `packages/shared/src/scrub.test.ts` (R14)
- [X] T004 [P] Extend `VariantPick` in `packages/shared/src/catalog.ts` with `unitPrice: string` and `available: number`, and the variant search query type with `forSale?: boolean` (contracts/shared.md § catalog.ts)
- [X] T005 Create the migration `apps/backend/prisma/migrations/<timestamp>_orders_draft_rules/migration.sql` with `prisma migrate dev --create-only --name orders_draft_rules`: the three CHECKs and the triggers `orders_details_frozen` and `order_items_frozen` exactly as data-model.md § Migration lists them (`Order.missing_fields`, `Order.order_status`); raise with `ERRCODE = 'P0001'` and message `order_locked`; run `pnpm --filter @orderflow/api db:migrate` and `db:drift`
- [X] T006 [P] Write `apps/backend/test/db/order-draft-rules.db-spec.ts`: a `Draft` with empty `missing_fields` is refused; an `AwaitingConfirmation` with any is refused; an unknown key is refused; storefront-shaped rows from week 5 still insert; run as `asApp(client)`

**Checkpoint**: `pnpm --filter @orderflow/shared test` and `test:db` are green; every week 1–5 test still passes.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The shared writing steps, the rules, the errors, and the module wiring that every story uses.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T007 Move the customer upsert, number allocation, line-row building, and history-row insert out of `apps/backend/src/modules/orders/orders.service.ts` into `apps/backend/src/modules/orders/order-writing.ts` (`attachCustomer(tx, storeId, name, phone, mode: 'keepName' | 'staffName')`, `allocateNumber`, `lineRows`, `insertHistory`) per R8; `lineRows` sets data-model.md `OrderLine.variant_id`, `OrderLine.product_name`, `OrderLine.sku`, `OrderLine.size`, `OrderLine.color`, and `OrderLine.line_total`; the storefront path uses `keepName` and behaves exactly as before (week-5 e2e must stay green unchanged)
- [X] T008 Move the checkout-key replay (`findByKey` and the unique-violation retry) into `order-writing.ts` as a helper both creation paths call (R9)
- [X] T009 [P] Write `apps/backend/src/modules/orders/manual-order-rules.spec.ts` first: `priceLines` (catalog price; manual price kept with reason; equal manual price means none; not-for-sale new line is a problem; not-for-sale existing line keeps its snapshot; manual line's catalog price refreshed), `totals` excludes `Cancelled` lines, `decideStatus` (Draft/AwaitingConfirmation from `missingFields`; `AwaitingConfirmation` never returns to `Draft` → `order_incomplete`), `diffEdit` (added, removed, quantity changed, price changed, variant swapped on an `id` refused, unknown `id` → `line_not_found`, last active line of `AwaitingConfirmation` → `last_line`, a draft may lose its last line), `historyRows` per the R10 table with no personal values
- [X] T010 Implement `apps/backend/src/modules/orders/manual-order-rules.ts` to make T009 pass (R4, R7, R10; data-model.md `OrderLine.catalog_unit_price`, `OrderLine.unit_price`, `OrderLine.price_override_reason`, `OrderLine.line_status`, `Order.subtotal`, `Order.total`, `Order.balance_due`)
- [X] T011 [P] Add `orderNotFound`, `lineNotFound`, `variantNotFound` (with `fields`), `orderLocked`, `orderStale(order)`, `orderIncomplete(fields)`, `lastLine` to `apps/backend/src/modules/orders/orders.errors.ts` per contracts/http-api.md § PATCH refusals, and map the trigger's `P0001 order_locked` database error to `orderLocked` in the same file
- [X] T012 Register the new controllers and services in `apps/backend/src/modules/orders/orders.module.ts` (imports `CatalogModule`, `StoresModule`; `ProductsService` and `StorefrontService` are already exported), adding each controller and service in the story that first fills it
- [X] T013 [P] Add `apps/backend/test/support/admin-orders.ts`: builders for create, edit, and quote bodies; a helper that signs in a member with chosen permissions (reuse `test/support/accounts.ts`); row counters for orders, lines, customers, history, reservations
- [X] T014 [P] Move `apps/frontend/src/features/storefront/checkout/components/governorate-select.tsx` to `apps/frontend/src/components/governorate-select.tsx` and update the checkout imports (R13); storefront tests stay green
- [X] T015 Create `apps/frontend/src/features/admin/orders/messages.ts` (ar, en): nav label, list, filters, detail, form, the 11 badges, 6 sources, 7 order and 4 line statuses, 6 missing items, 9 timeline events, and every error code in contracts/http-api.md

**Checkpoint**: the foundation is ready. Week-5 tests pass unchanged after the refactor, unit rules are green.

---

## Phase 3: User Story 1 - Staff see every order of the store in one list (Priority: P1) 🎯 MVP

**Goal**: one searchable, filterable register of the store's orders with the staff badge.

**Independent Test**: spec.md US1 Independent Test; quickstart steps 1–2.

### Tests for User Story 1

- [X] T016 [P] [US1] In `apps/backend/test/admin-orders.e2e-spec.ts` (`describe('list')`): a member with no order permission gets the store's orders newest first, 25 a page, with the OrderRow fields; search by number part in lower case, by `01012345678` and `+20 10 1234 5678` and Arabic-Indic digits, by SKU part; filters by several statuses, by source, by `from`/`to` around Cairo midnight; an unmatched search returns an empty page; `Cache-Control: no-store`
- [X] T017 [P] [US1] Extend `apps/backend/test/scenario-01-storefront-order.e2e-spec.ts`: after checkout, the owner's `GET /api/admin/orders` lists the order with its number, source `Storefront`, badge `awaiting_confirmation`, and no reservation exists (FR-039, list half)
- [X] T018 [P] [US1] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts`: store A's member searching store B's order number, phone, or SKU gets nothing
- [X] T019 [P] [US1] Write `apps/frontend/src/features/admin/orders/orders-page.test.tsx`: rows render with badge text, search and filters write to and read from the URL, empty state with "clear", loading and error-with-retry states, "new order" hidden without `orders.create_manual`

### Implementation for User Story 1

- [X] T020 [US1] Implement `list(member, query)` in `apps/backend/src/modules/orders/order-register.service.ts` per R11: one query in `withTenant`, `q` over number/phone/SKU with `LIKE` escaping, status/source/date filters in the store's `timezone`, active line count, and `staffBadge` over order, deposit, line, and shipment statuses
- [X] T021 [US1] Add `GET /api/admin/orders` to `apps/backend/src/modules/orders/orders.admin.controller.ts` with `@Query({ schema: orderListQuerySchema })` (contracts/http-api.md § GET /api/admin/orders)
- [X] T022 [P] [US1] Add `useOrders(query)` with query keys to `apps/frontend/src/features/admin/orders/api.ts`
- [X] T023 [P] [US1] Create `apps/frontend/src/features/admin/orders/components/order-badge.tsx` and `components/order-filters.tsx` (search box, status and source multi-select, date range; state in `useSearchParams`)
- [X] T024 [US1] Create `apps/frontend/src/features/admin/orders/orders-page.tsx` (table on desktop, cards on phone width, pagination) and add the `/orders` route and the Orders nav item in `apps/frontend/src/app/admin-routes.tsx`

**Checkpoint**: quickstart steps 1–2 pass; T016–T019 are green.

---

## Phase 4: User Story 2 - Staff open an order and see all of it (Priority: P1)

**Goal**: the order detail with snapshots, money state, and timeline.

**Independent Test**: spec.md US2 Independent Test; quickstart step 3.

### Tests for User Story 2

- [X] T025 [P] [US2] In `apps/backend/test/admin-orders.e2e-spec.ts` (`describe('detail')`): a storefront order shows snapshot lines that do not change after the product is renamed and repriced; deposit `NotRequested`, collection `Pending`, empty shipments; timeline starts with `created` by `customer`; `editable` true; a malformed id, unknown id, and store B's id each answer 404 `order_not_found`
- [X] T026 [P] [US2] Extend `apps/backend/test/scenario-01-storefront-order.e2e-spec.ts`: the detail shows the public number and the variant snapshot (FR-039, detail half)
- [X] T027 [P] [US2] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts`: `GET /api/admin/orders/:id` with store B's known id answers 404 and writes nothing
- [X] T028 [P] [US2] Write `apps/frontend/src/features/admin/orders/order-detail-page.test.tsx`: lines with catalog price and reason beside a manual price, missing items on a draft, timeline order and authors, read-only deposit and collection, edit action hidden when not `editable` or without permission, a loading state, and an error state with retry (FR-038)

### Implementation for User Story 2

- [X] T029 [US2] Implement `detail(member, id)` in `apps/backend/src/modules/orders/order-register.service.ts`: the OrderDetail of contracts/shared.md, line `imageUrl` and `forSale` from a new `ProductsService.variantPhotos(tx, storeId, variantIds)` in `apps/backend/src/modules/catalog/products.service.ts` (photo of the variant's color, else the product's first, whatever its status; `forSale` = published variant of a published product), timeline mapped from `order_status_history` per the R10 table with the author's email
- [X] T030 [US2] Add `GET /api/admin/orders/:id` to `apps/backend/src/modules/orders/orders.admin.controller.ts`
- [X] T031 [P] [US2] Add `useOrder(id)` to `apps/frontend/src/features/admin/orders/api.ts`
- [X] T032 [P] [US2] Create `apps/frontend/src/features/admin/orders/components/order-timeline.tsx`
- [X] T033 [US2] Create `apps/frontend/src/features/admin/orders/order-detail-page.tsx` and the `/orders/:id` route in `apps/frontend/src/app/admin-routes.tsx`

**Checkpoint**: quickstart step 3 passes; scenario 1 is closed (FR-039).

---

## Phase 5: User Story 3 - A moderator types in an order (Priority: P1)

**Goal**: complete manual orders with server prices, manual price with reason, and the store's fee.

**Independent Test**: spec.md US3 Independent Test; quickstart step 7.

### Tests for User Story 3

- [X] T034 [P] [US3] In `apps/backend/test/admin-orders.e2e-spec.ts` (`describe('create')`): the US3 Independent Test figures (subtotal 1,200, fee 50, total 1,250, catalog 350 / unit 300 with reason); source `WhatsApp`, `created_by` the member, one creation history row, no reservation and inventory unchanged; `Storefront` source and a manual price without reason → 400; a foreign, archived, or unpublished variant → 404 `variant_not_found`; a price sent for a catalog-priced line is ignored; without `orders.create_manual` → 403 with one `permission_denials` row; the same `creationKey` twice → one order, second answer 200
- [X] T035 [P] [US3] In `apps/backend/test/admin-orders.e2e-spec.ts` (`describe('quote')`): figures match the create; writes nothing; not-for-sale line has `problem` and counts zero
- [X] T036 [P] [US3] Extend `apps/backend/test/scenario-13-phone-and-order-number.e2e-spec.ts`: manual orders with `01012345678` and `+20 10 1234 5678` attach to one customer; 20 manual and 20 storefront orders created at once get 40 different numbers; two manual orders sent at once with the same new phone end with one customer (FR-041, FR-022)
- [X] T037 [P] [US3] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts`: create and quote naming store B's variant answer 404 and write nothing (FR-042)
- [X] T038 [P] [US3] Extend the catalog e2e in `apps/backend/test/catalog.e2e-spec.ts`: `GET /api/admin/variants?forSale=true` returns only published variants of published products, with `unitPrice` and `available`
- [X] T039 [P] [US3] Write `apps/frontend/src/features/admin/orders/order-form-page.test.tsx` (create part): source list without Storefront, variant picker shows price and available, manual price requires reason inline, totals shown from the quote, save navigates to the detail, a loading state while an order loads for edit, and an error state with retry (FR-038)

### Implementation for User Story 3

- [X] T040 [US3] Add the `forSale` filter, `unitPrice`, and `available` to `searchVariants` in `apps/backend/src/modules/catalog/products.service.ts` and `apps/backend/src/modules/catalog/catalog.schemas.ts` (R7); the week-3 receipt page keeps working
- [X] T041 [US3] Implement `quote` and `create` in `apps/backend/src/modules/orders/manual-orders.service.ts`: price through `StorefrontService.cartVariants`, `manual-order-rules`, `order-writing` with `staffName`, `checkout_key` replay, one transaction (R2, R7–R9; data-model.md `Order.source`, `Order.order_number`, `Order.created_by`, `Order.checkout_key`, `Order.shipping_fee`, `Order.payment_method`, `Order.deposit_status`, `Order.collection_status`, `Customer.full_name`)
- [X] T042 [US3] Add `POST /api/admin/orders/quote` and `POST /api/admin/orders` (201, or 200 on replay) with `@RequirePermission('orders.create_manual')` to `apps/backend/src/modules/orders/orders.admin.controller.ts`
- [X] T043 [P] [US3] Add `useOrderQuote`, `useCreateOrder`, and `useVariantOptions` to `apps/frontend/src/features/admin/orders/api.ts`
- [X] T044 [P] [US3] Create `apps/frontend/src/features/admin/orders/components/variant-picker.tsx`, `components/order-lines-editor.tsx` (quantity 1–999, manual price and reason, remove), and `components/order-totals.tsx`
- [X] T045 [US3] Create `apps/frontend/src/features/admin/orders/order-form-page.tsx` (React Hook Form + `createManualOrderSchema`, one `creationKey` per open form, server errors mapped to fields) and the `/orders/new` route, guarded by `orders.create_manual`, in `apps/frontend/src/app/admin-routes.tsx`

**Checkpoint**: quickstart step 7 passes; T034–T039 are green.

---

## Phase 6: User Story 4 - An incomplete order is saved as a draft (Priority: P1)

**Goal**: `Draft` with missing items and a number, completed later into `AwaitingConfirmation`.

**Independent Test**: spec.md US4 Independent Test; quickstart steps 4 and 6.

### Tests for User Story 4

- [X] T046 [P] [US4] In `apps/backend/test/admin-orders.e2e-spec.ts` (`describe('drafts')`): no address → `Draft` with `governorate`, `area`, `street`, a number, and a `null → Draft` row; no lines → `Draft` with `lines`; phone of a known customer on a draft attaches it; a draft with a phone, no name, and no existing customer has no customer; completing via PATCH moves to `AwaitingConfirmation` with one `Draft → AwaitingConfirmation` row naming the member and the same number; saving still incomplete writes no status row; an invalid present phone is 400, never "missing"
- [X] T047 [P] [US4] Extend `apps/frontend/src/features/admin/orders/order-form-page.test.tsx`: the missing list updates as fields are filled, a save with missing items is allowed and lands on a "Draft" detail

### Implementation for User Story 4

- [X] T048 [US4] In `apps/backend/src/modules/orders/manual-orders.service.ts`, set `Order.order_status` and `Order.missing_fields` (data-model.md) from `decideStatus` and `Order.customer_id` (data-model.md) only when R8 allows; implement the first slice of `edit(member, id, input)`: `SELECT … FOR UPDATE`, status and `updated_at` checks (R5, R6; data-model.md `Order.updated_at`), customer, address, and notes changes with their history rows, and the `Draft → AwaitingConfirmation` status row when a draft is completed, in one transaction; add `PATCH /api/admin/orders/:id` with `@RequirePermission('orders.create_manual')` to `apps/backend/src/modules/orders/orders.admin.controller.ts`
- [X] T049 [US4] Add `useEditOrder` (invalidating the order and list keys) to `apps/frontend/src/features/admin/orders/api.ts`; add edit mode for customer, address, and notes to `apps/frontend/src/features/admin/orders/order-form-page.tsx` with the `/orders/:id/edit` route in `apps/frontend/src/app/admin-routes.tsx` and the edit button on the detail only when `editable` and permitted; show the live missing list from `missingFields`, and the `Draft` filter shortcut in `components/order-filters.tsx`

**Checkpoint**: quickstart steps 4 and 6 pass.

---

## Phase 7: User Story 5 - Staff correct an order before it is confirmed (Priority: P1)

**Goal**: edits to customer, address, notes, and lines while `Draft` or `AwaitingConfirmation`; nothing after.

**Independent Test**: spec.md US5 Independent Test; quickstart steps 8–9.

### Tests for User Story 5

- [X] T050 [P] [US5] Write `apps/backend/test/db/scenario-11-edit-around-confirmation.db-spec.ts`: on `AwaitingConfirmation`, set a line `Cancelled` and change phone and address (allowed); set `Ready`, then each of address, customer, quantity, `variant_id`, `unit_price`, and a new `order_items` row is refused with `order_locked`; line status, review, and packing columns stay writable; the confirmation step via `operations.ts` `confirmOrder` is an `it.skip('… (due week 7)')` (FR-040)
- [X] T051 [P] [US5] In `apps/backend/test/admin-orders.e2e-spec.ts` (`describe('edit')`): the US5 Independent Test (phone, street, remove, lower 3→1, raise, add) with totals recomputed by the store, the removed line `Cancelled` and out of totals, the order on the new phone's customer, one history row per part and line event; catalog-priced lines repriced and manual lines kept; the current fee applied; `order_locked` after `Ready`; `order_stale` with the current detail; `order_incomplete` on emptying a field; `last_line`; `line_not_found`; variant swapped on an `id` → 400; 403 with denial row without the permission
- [X] T052 [P] [US5] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts`: PATCH on store B's order id and a line id of store B answer 404 and write nothing (FR-042)
- [X] T053 [P] [US5] Extend `apps/frontend/src/features/admin/orders/order-form-page.test.tsx` (edit part): loads the order, sends `expectedUpdatedAt`, shows the stale answer's current order, refuses removing the last line of an `AwaitingConfirmation` order

### Implementation for User Story 5

- [X] T054 [US5] Extend `edit` in `apps/backend/src/modules/orders/manual-orders.service.ts` with lines: `diffEdit`, reprice (R7), insert, update, and cancel lines, recompute totals, attach the new phone's customer with `staffName` (data-model.md `Order.customer_id`), line `historyRows`, in the same transaction (data-model.md `OrderLine.quantity`, `OrderLine.line_status`, `OrderLine.line_total`)
- [X] T055 [US5] Make the `PATCH /api/admin/orders/:id` answer in `apps/backend/src/modules/orders/orders.admin.controller.ts` carry `last_line`, `line_not_found`, the variant-swap 400, and the trigger's `order_locked` as 409, per contracts/http-api.md § PATCH refusals
- [X] T056 [P] [US5] Map the line refusals (`last_line`, `line_not_found`, `order_stale` with the current order) to the form in `apps/frontend/src/features/admin/orders/api.ts`
- [X] T057 [US5] Extend edit mode in `apps/frontend/src/features/admin/orders/order-form-page.tsx` to the lines (quantity up and down, remove, add, manual price) and show the stale answer's current order

**Checkpoint**: quickstart steps 8–9 pass; scenario 11 runs for this week's part.

---

## Phase 8: User Story 6 - Staff find a customer by phone (Priority: P2)

**Goal**: phone lookup with `customers.read`; the staff name updates the customer record.

**Independent Test**: spec.md US6 Independent Test; quickstart step 5.

### Tests for User Story 6

- [X] T058 [P] [US6] In `apps/backend/test/admin-orders.e2e-spec.ts` (`describe('lookup')`): found with name and order count for any phone form; `{ found: false }` for a new phone; 400 for a phone that does not normalize; 403 with a denial row without `customers.read`; a staff name on create and on edit replaces `Customer.full_name`, a storefront order does not
- [X] T059 [P] [US6] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts`: store B's customer phone looked up under store A is `{ found: false }`
- [X] T060 [P] [US6] Write `apps/frontend/src/features/admin/orders/components/customer-lookup.test.tsx`: fills the name when found, shows "new customer", is not rendered without `customers.read`

### Implementation for User Story 6

- [X] T061 [US6] Implement `lookup(member, phone)` in `apps/backend/src/modules/orders/order-register.service.ts` and `apps/backend/src/modules/orders/customers.admin.controller.ts` (`GET /api/admin/customers/lookup`, `@RequirePermission('customers.read')`)
- [X] T062 [US6] Add `useCustomerLookup` to `apps/frontend/src/features/admin/orders/api.ts` and create `apps/frontend/src/features/admin/orders/components/customer-lookup.tsx`, used by the form's phone field

**Checkpoint**: quickstart step 5 passes.

---

## Phase 9: User Story 7 - The admin order screens read in Arabic or in English (Priority: P2)

**Goal**: every new screen correct in Arabic RTL and English LTR.

**Independent Test**: spec.md US7 Independent Test; quickstart step 11.

- [X] T063 [P] [US7] Add Arabic and English cases to `orders-page.test.tsx`, `order-detail-page.test.tsx`, and `order-form-page.test.tsx` in `apps/frontend/src/features/admin/orders/`: every badge, source, status, missing item, timeline event, and governorate shows in the locale; phone, number, and SKU carry `dir="ltr"`
- [X] T064 [US7] Review the new components in `apps/frontend/src/features/admin/orders/` for logical classes only (`ms-*`, `pe-*`, `text-start`) and fix any `left`/`right`

**Checkpoint**: quickstart step 11 passes.

---

## Phase 10: Polish & Cross-Cutting Concerns

- [X] T065 [P] Write `e2e/manual-order-draft.spec.ts` (Playwright, Arabic): the owner creates an Instagram draft without address, completes it, and finds it in the list by phone (FR-043)
- [X] T066 [P] Extend `e2e/scenario-01-storefront-order.spec.ts`: after checkout, the owner opens the order in the admin and sees the number and the snapshot
- [X] T067 [P] Extend `apps/backend/src/infrastructure/sentry/instrument.spec.ts` with a create-order and an edit-order event: name, phone, address, and `customerPhone` are scrubbed
- [X] T068 Run quickstart.md end to end, timing a two-line WhatsApp order with the lookup against SC-001 (under 2 minutes), then `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @orderflow/api test:db`, `pnpm --filter @orderflow/api test:e2e`, `pnpm test:e2e`, and `db:drift`
- [X] T069 Add "Implementation Notes and Deviations" at the end of this file, as week 5 did

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependency. T002 after T001; T006 after T005.
- **Foundational (Phase 2)**: after Setup. T008 after T007; T010 after T009. Blocks every story.
- **US1, US2**: after Foundational; independent of each other (US2 links from US1's rows but its route works alone).
- **US3**: after Foundational. Needs nothing from US1/US2 to test by API; its form navigates to the US2 detail.
- **US4**: after US3 (same service and form). US4 builds the first slice of PATCH (customer, address, notes, completion), so its Independent Test passes on its own.
- **US5**: after US4 (it extends US4's `edit` and edit mode with lines).
- **US6**: after US3 (the lookup lives in the form; the name rule is in `order-writing.ts` from T007).
- **US7**: after the screens of US1–US6.
- **Polish**: after every story.

### Within Each Story

Tests first and failing → service → controller → API hooks → components → page and route.

### Parallel Opportunities

- Phase 1: T001, T003, T004 together; T006 with T002.
- Phase 2: T009, T011, T013, T014 together while T007–T008 run.
- Every story's test tasks marked [P] together; frontend hooks and components in parallel with the backend service.
- US1 and US2 can be built side by side.

## Parallel Example: User Story 3

```text
Tests together:   T034 create e2e · T035 quote e2e · T036 scenario 13 · T037 scenario 12 · T038 picker e2e · T039 form test
Then backend:     T040 picker → T041 service → T042 controller
Meanwhile web:    T043 hooks · T044 components → T045 page
```

## Implementation Strategy

### MVP First (User Story 1)

1. Phases 1–2.
2. US1: the register. Staff can see storefront orders for the first time.
3. **Stop and validate**: quickstart steps 1–2.

### Incremental Delivery

1. US1: the register.
2. US2: the detail. Scenario 1 closes.
3. US3: manual orders. The week's core (plan.md §18).
4. US4: drafts.
5. US5: corrections, and scenario 11 for this week's part.
6. US6: the phone lookup and the customer name.
7. US7: the language and direction pass.
8. Polish: Playwright, Sentry, quickstart, close notes.

If the week slips:

- **Moves to week 7, in the open**: US6's lookup screen (T060, T062); the API lookup (T061) and the name rule stay, since orders attach to the right customer without the screen.
- **Stays**: drafts, edits, and the freeze after `Ready` (US4, US5), which week 7's confirmation builds on.

---

## Notes

- [P] tasks touch different files and have no dependency on an unfinished task.
- One migration, no new table, column, grant, or dependency.
- `inventory`, `inventory_reservations`, and `stock_movements` must be unchanged by every manual-order test.
- `operations.ts` is not touched; scenario 11's confirmation step stays pending until week 7.
- Leave every change uncommitted for the owner to review.

## Implementation Notes and Deviations

Recorded when the week closed (2026-12-18).

- **Order of work**: tests and code were written together, story by story. The frontend pages
  came before or with their tests. The e2e tests for create, drafts, and edits (T034, T046,
  T051) were written after the service, against the contract.
- **The lock triggers raise `check_violation` (23514), not P0001**: `orders_details_frozen` and
  `order_items_frozen_*` raise with constraint name `order_locked`. The API then recognizes them
  with the same `isCheckViolation` helper it uses for every constraint, and answers 409
  `order_locked` (data-model.md § Migration said P0001).
- **`forSale` is a backend-only query flag**: it sits in `catalog.schemas.ts` (a schema only the
  API uses), not in `packages/shared`. `VariantPick` in shared gained `unitPrice` and
  `available`.
- **Shared pieces moved out of the features**: `page-header.tsx`, `pager.tsx`, and
  `field-styles.ts` moved from the products feature, and `governorate-select.tsx` from
  storefront checkout, to `apps/frontend/src/components/`. The orders feature needs them, and a
  feature never imports from another one.
- **`packages/shared/src/text.ts`**: `requiredText`, `optionalText`, `missingOr`, and `idSchema`
  were extracted from `checkout.ts` so checkout and orders share one definition.
- **Week-1 and week-5 tests adjusted for the new CHECKs**: the db factory `createOrder` now
  inserts `AwaitingConfirmation`, adds lines, then moves to the requested status (the lock
  trigger refuses lines on a later status). `record-rules` and `tenant-links` give a draft its
  `missing_fields`. No expectation changed.
- **Line order**: lines written in one statement share `created_at`. `lineRows` now stamps line
  N with `at + N` ms when given a time, so the detail reads them back in the order typed. The
  storefront checkout uses the same stamp.
- **Shipments in the detail**: `shipments[].createdAt` is the shipment's `handed_over_at`,
  because the table has no `created_at` column. A shipment begins at courier handover (week 9).
- **One form for create and edit**: `order-form-page.tsx` exports `NewOrderPage` and
  `EditOrderPage`. Both use one form, one shared schema, and one totals preview. Edit mode keeps
  the source read-only. The edit form is keyed by the order id, so a stale answer can reset the
  values without remounting (and without losing the notice).
- **Totals preview in edit mode**: the preview prices the form's lines as new lines. When an
  existing line's variant is no longer for sale, the preview marks it not for sale. The saved
  order keeps that line's snapshot price (R7), and the detail shows the store's figures after
  saving.
- **Filter helpers in `api.ts`**: `isFiltered` and `NO_FILTERS` live beside `OrderFilters` in
  `api.ts`. Fast refresh needs component files to export only components.
- **Customer lookup**: the lookup query and the timeline read live in `order-register.service.ts`.
  `customers.admin.controller.ts` exposes only the lookup.
- **SC-001 timing (T068)**: not measured by hand. The Playwright flow `manual-order-draft.spec.ts`
  creates, completes, and finds a draft in about 15 seconds of browser time. Timing a person
  typing a two-line WhatsApp order with the lookup is left for the pilot walk-through.
- **Week 7 handover**: `scenario-11-edit-around-confirmation.db-spec.ts` has its
  real-confirmation step as `it.skip('… (due week 7)')`. Wire `operations.ts` `confirmOrder`,
  then remove the skip.
