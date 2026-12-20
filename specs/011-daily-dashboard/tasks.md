---

description: "Task list for week 11: daily dashboard and store settings"
---

# Tasks: Daily Dashboard and Store Settings

**Input**: Design documents from `/specs/011-daily-dashboard/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. Constitution V makes the critical path of each feature an automated test,
and plan.md §21 asks for it. Within each story, write the test first and watch it fail before the
code makes it pass. Scenarios 1–15 stay green. Scenario 10 is exercised through the new settings
route and screen.

**Organization**: Tasks are grouped by user story. Phase 2 lays the migration, the shared schemas,
and the settings route that User Stories 2–5 all use. The stories then add the dashboard and each
setting's form, tests, and behavior.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US5 from spec.md)

## Path and command conventions

- **Paths**: backend paths start at `apps/backend/`, frontend at `apps/frontend/`, shared at
  `packages/shared/`.
- **One migration** this week, hand-written. Create it with
  `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name store_settings_limits`
  and apply it with `pnpm --filter @orderflow/api db:migrate`. While unmerged, correct it in place
  and reset the dev database. `pnpm --filter @orderflow/api db:drift` must report no difference.
- **Citations**:
  - `data-model.md Store.field` refers to [data-model.md](./data-model.md) § Store settings;
    `data-model.md LowStockVariant.field` to § Low-stock variant; `data-model.md § Order queues`
    to that section.
  - `API §route` refers to [contracts/http-api.md](./contracts/http-api.md), `Shared §file` to
    [contracts/shared.md](./contracts/shared.md), and `R<n>` to [research.md](./research.md).
- **Admin routes**: the store comes from `@Member()` only. Every query runs inside
  `TenantService.withTenant(member.storeId, …)` or a `tx` passed from one, and answers
  `Cache-Control: no-store`.
- **Text**: in each feature's `messages.ts` (ar and en). Logical Tailwind classes only. Numbers and
  amounts go through `lib/format.ts`.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup

**Purpose**: confirm the starting point.

- [X] T001 Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm --filter @orderflow/api test:db` on `011-daily-dashboard` before any change and note any failure that predates this week (none expected after week 10)
- [X] T002 Check `apps/frontend/src/components/ui/` for a `switch` component. It is missing; the reviewer setting uses the existing `checkbox` (as the permission boxes do), so nothing is fetched from the shadcn registry

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: the threshold bound in the database, the shared names and schemas, and the settings
route. User Stories 2–5 need the settings route; User Story 1 needs the queue names.

**⚠️ CRITICAL**: no user story work begins until this phase is complete.

### Tests for the foundation ⚠️

- [X] T003 [P] Extend `apps/backend/test/db/record-rules.db-spec.ts`: an `UPDATE stores SET low_stock_threshold = 1001` fails with `stores_low_stock_threshold_max_check`, and 1000 and 0 succeed (data-model.md Store.low_stock_threshold)
- [X] T004 [P] Extend `packages/shared/src/store.test.ts` for `storeSettingsUpdateSchema` as listed in Shared §store.ts § Tests: fee normalization and refusals (data-model.md Store.shipping_fee), threshold bounds 0–1000 and refusals, including `true` and `"5"`, since the threshold is a JSON number with no coercion (data-model.md Store.low_stock_threshold), a boolean switch (data-model.md Store.require_different_reviewer), `no_change` for `{}`, and unknown keys such as `storeId` and `slug` stripped
- [X] T005 [P] Extend `packages/shared/src/orders.test.ts`: `orderListQuerySchema` accepts each of `ORDER_QUEUES` in `queue`, refuses `queue=Shipped` with `fields.queue`, and gives `queue: null` when absent (Shared §orders.ts)
- [X] T006 [P] Extend `packages/shared/src/inventory.test.ts`: `lowStockQuerySchema` defaults `page` to 1 and refuses 0 (Shared §inventory.ts)

### Implementation for the foundation

- [X] T007 Create `apps/backend/prisma/migrations/<timestamp>_store_settings_limits/migration.sql` with `ALTER TABLE "stores" ADD CONSTRAINT "stores_low_stock_threshold_max_check" CHECK ("low_stock_threshold" <= 1000);` (data-model.md § Migration), apply it, and confirm `db:drift` reports nothing; T003 passes
- [X] T008 [P] Add `LOW_STOCK_THRESHOLD_MAX`, `storeSettingsUpdateSchema`, `StoreSettingsUpdate`, and `StoreSettings` to `packages/shared/src/store.ts`, reusing `moneySchema` from `catalog.ts` for the fee (Shared §store.ts; R8); T004 passes
- [X] T009 [P] Add `ORDER_QUEUES` and `OrderQueue` to `packages/shared/src/orders.ts`, and `queue` to `orderListQuerySchema` (Shared §orders.ts; R1, R13); T005 passes
- [X] T010 [P] Add `lowStockQuerySchema`, `LowStockQuery`, and `LowStockRow` to `packages/shared/src/inventory.ts` (Shared §inventory.ts; data-model.md LowStockVariant.available)
- [X] T011 [P] Create `packages/shared/src/dashboard.ts` with `DashboardView` (Shared §dashboard.ts), and export it and the additions of T008–T010 from `packages/shared/src/index.ts`
- [X] T012 Add `settings(member)` and `updateSettings(member, input)` to `apps/backend/src/modules/stores/stores.service.ts` (R6, R7):
  - both run in `withTenant(member.storeId)`;
  - the read selects the three columns and gives `shippingFee` as two decimals;
  - the update writes only the fields present (`data-model.md Store.shipping_fee`, `Store.low_stock_threshold`, `Store.require_different_reviewer`) and returns the whole `StoreSettings`;
  - a CHECK violation maps to 400 `invalid_input` on that field through the existing error helpers
- [X] T013 Create `apps/backend/src/modules/stores/settings.admin.controller.ts` (`@Controller('admin/settings')`, `@RequirePermission('settings.manage')` on the class): `GET` and `PATCH` with `@Body({ schema: storeSettingsUpdateSchema })`, both `@Header('Cache-Control', 'no-store')` (API §SettingsAdminController). Register it in `apps/backend/src/modules/stores/stores.module.ts`
- [X] T014 [P] Create `apps/frontend/src/features/admin/settings/api.ts` with `settingsKeys`, `useSettings()` (`GET /admin/settings`), and `useUpdateSettings()` (`PATCH /admin/settings`). The mutation sets the settings query data from the answer and invalidates `['dashboard']`
- [X] T015 [P] Create `apps/frontend/src/features/admin/settings/messages.ts` with ar and en: title; fee, threshold, and reviewer labels and help text; save, saving, saved; the field errors `money_negative`, `money_invalid`, `invalid`, `too_small`, and `too_big`; `no_change`; not allowed; load error and retry
- [X] T016 Create `apps/frontend/src/features/admin/settings/settings-page.tsx`:
  - the shell with a loading state, an error with retry, a not-allowed state for a 403, and a React Hook Form bound to `storeSettingsUpdateSchema` that sends only the dirty fields;
  - the field sections are added by US2–US4;
  - add the lazy route `settings` in `apps/frontend/src/app/admin-routes.tsx`

**Checkpoint**: `GET` and `PATCH /api/admin/settings` work for the owner, and the settings page
opens.

---

## Phase 3: User Story 1 - The owner sees today's work at a glance (Priority: P1) 🎯 MVP

**Goal**: the admin opens on seven counters for the member's store. Each counter opens a list
with exactly its number.

**Independent Test**: seed a store across the states plus a second store, open the dashboard,
compare each counter with the list it opens, and confirm the second store changes nothing
(spec US1).

### Tests for User Story 1 ⚠️

- [X] T017 [P] [US1] Create `apps/backend/src/modules/orders/order-queues.spec.ts`: every `ORDER_QUEUES` value has a predicate, and no predicate exists for an unknown name (R1)
- [X] T018 [P] [US1] Create `apps/backend/test/dashboard.e2e-spec.ts` as `orderflow_api`. Seed with the existing e2e support: two `AwaitingConfirmation` orders without a deposit, one with a deposit `AwaitingTransfer`, one `Draft`, three `Ready`, two `InFulfillment` (one with two `Held` lines, one with a `Shipped` line and an `Open` line), one `OutForDelivery` with a `Failed` shipment, one `Delivered`, and one `Cancelled`; variants with 0, 2, 3, and 4 available at threshold 3, one published variant with no `inventory` row, plus an archived variant at 0. Assert:
  - the exact counts of spec US1 scenarios 1–5;
  - `on_hold` is 1 even though that order has two held lines (spec US1 scenario 4);
  - the partially shipped order is counted under `in_fulfillment`, and the variant without a stock row is low (spec Edge Cases);
  - for each queue, `GET /api/admin/orders?queue=<q>` gives `total` equal to the counter (SC-001);
  - `GET /api/admin/stock/low` gives `total` equal to `lowStock`;
  - a member with no permission box gets 200 on all three routes (R5);
  - an unknown `queue` gives 400 `fields.queue`
- [X] T019 [P] [US1] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts`: store B's orders and low variants never change store A's `GET /api/admin/dashboard`, `?queue=` lists, or `GET /api/admin/stock/low` (SC-006)
- [X] T020 [P] [US1] Create `apps/frontend/src/features/admin/dashboard/dashboard-page.test.tsx`:
  - seven counters render with labels in ar and en, and zeros show as 0;
  - each order counter links to `/orders?queue=<q>`, and low stock links to `/stock/low`;
  - the store address card is present;
  - the loading state, then the error state with a retry;
  - with fake timers, the counters are fetched again after 60 s and when the window regains focus (FR-006)
- [X] T021 [P] [US1] Extend `apps/frontend/src/features/admin/orders/orders-page.test.tsx`: `?queue=on_hold` sends `queue=on_hold`, shows the chip with its label, keeps it when a status filter is picked, and the chip's remove button drops it from the address
- [X] T022 [P] [US1] Create `apps/frontend/src/features/admin/products/low-stock-page.test.tsx`: rows show product, SKU, size, color, physical, reserved, and available; paging; an empty state; an error state

### Implementation for User Story 1

- [X] T023 [US1] Create `apps/backend/src/modules/orders/order-queues.ts` (data-model.md § Order queues; R1):
  - `OPEN_STATUSES = ['AwaitingConfirmation','Ready','InFulfillment','OutForDelivery']`;
  - `queuePredicate(queue): Prisma.Sql` over alias `o`, with the six conditions of research.md R1;
  - `on_hold` uses `EXISTS (SELECT 1 FROM order_items i WHERE i.store_id = o.store_id AND i.order_id = o.id AND i.line_status = 'Held')`;
  - T017 passes
- [X] T024 [US1] In `apps/backend/src/modules/orders/order-register.service.ts`:
  - `list` pushes `queuePredicate(query.queue)` when `query.queue` is set (R13);
  - add `queueCounts(tx, storeId): Promise<Record<OrderQueue, number>>` as one `SELECT COUNT(*) FILTER (WHERE …)` per queue over `orders o WHERE o.store_id = … AND o.order_status IN (OPEN_STATUSES)`, with counts converted from bigint to number (R2)
- [X] T025 [US1] In `apps/backend/src/modules/inventory/inventory.service.ts`, add one private SQL builder for the low rule and two methods (data-model.md LowStockVariant.available; R3):
  - the rule: variant and product `Published`; `COALESCE(physical,0) − COALESCE(reserved,0) <= threshold` from a LEFT JOIN on `inventory`; scoped by `store_id`;
  - `lowStockCount(tx, storeId, threshold): Promise<number>`;
  - `lowStock(member, page): Promise<Page<LowStockRow>>`: reads the threshold through `StoresService.orderSettings(tx, …)`, 25 to a page, ordered available, product name, size, color, id. Import `StoresModule` in `inventory.module.ts` if it is not already there, and check for a module cycle
- [X] T026 [US1] Add `GET stock/low` with `@Query({ schema: lowStockQuerySchema })` and `Cache-Control: no-store` to `apps/backend/src/modules/inventory/stock.admin.controller.ts` (API §StockAdminController)
- [X] T027 [US1] Create `apps/backend/src/modules/dashboard/dashboard.service.ts` (one `withTenant`; `orderSettings`, `queueCounts`, then `lowStockCount` with the same `tx`; R4), `dashboard.admin.controller.ts` (`@Controller('admin/dashboard')`, `GET` with `no-store`; API §DashboardAdminController), and `dashboard.module.ts` importing `OrdersModule`, `InventoryModule`, and `StoresModule`. Register `DashboardModule` in `apps/backend/src/app.module.ts`. T018 and T019 pass
- [X] T028 [P] [US1] (Done as `components/store-overview.tsx`: the address, code, and role cards, with their text in `lib/messages.ts` `storeOverview`; the queue labels live once in `components/order-queue.ts`, shared by the dashboard and the orders chip, resolving analysis finding T1.) Move the address card from `apps/frontend/src/features/admin/stores/store-home-page.tsx` to `apps/frontend/src/components/store-address-card.tsx`, taking its text as props or from `lib/messages.ts`. Delete `store-home-page.tsx` and its now unused keys in `features/admin/stores/messages.ts` (R12)
- [X] T029 [P] [US1] Create `apps/frontend/src/features/admin/dashboard/messages.ts` (ar and en: title, the six queue labels, low stock with the threshold, "updated", load error, retry) and `api.ts` with `useDashboard()`: key `['dashboard']`, `refetchInterval: 60_000`, `refetchOnWindowFocus: true`, `staleTime: 0` (R11)
- [X] T030 [US1] Create `apps/frontend/src/features/admin/dashboard/dashboard-page.tsx`:
  - seven counter cards in a responsive grid, each a `Link` to `/orders?queue=<q>` or `/stock/low`;
  - numbers through `lib/format.ts`;
  - then `StoreAddressCard`;
  - loading skeleton and error with retry;
  - T020 passes
- [X] T031 [US1] In `apps/frontend/src/app/admin-routes.tsx`, make the index route render the lazy dashboard page in place of `StoreHome`, and add the lazy route `stock/low`. In `apps/frontend/src/lib/messages.ts`, rename the first nav label to "لوحة التحكم" / "Dashboard"
- [X] T032 [US1] In `apps/frontend/src/features/admin/orders/orders-page.tsx`, `api.ts`, and `messages.ts`: read `queue` in `readFilters` (unknown values dropped), send it in `useOrders`, and render the removable chip with the queue label (R13). In `isFiltered`, count the queue. T021 passes
- [X] T033 [US1] Add `useLowStock(page)` to `apps/frontend/src/features/admin/products/api.ts`, the page text to `features/admin/products/messages.ts`, and create `apps/frontend/src/features/admin/products/low-stock-page.tsx` (table on desktop, cards on phone, existing pager, each row linking to its product). T022 passes

**Checkpoint**: the admin opens on the counters, every counter matches its list, and store
isolation holds.

---

## Phase 4: User Story 2 - The owner sets the shipping fee (Priority: P1)

**Goal**: the fee can be changed. New quotes and orders use it; existing orders keep theirs.

**Independent Test**: create an order, change the fee, then create a second order and attempt a
checkout on an old quote (spec US2).

### Tests for User Story 2 ⚠️

- [X] T034 [P] [US2] Create `apps/backend/test/settings.e2e-spec.ts` with a fee section as `orderflow_api` (R9; SC-003):
  - the owner `PATCH`es `{ shippingFee: "60" }` and gets `"60.00"`;
  - an existing order still has fee `0.00` and its total;
  - a new storefront quote shows `60.00`;
  - a checkout carrying the old quote is refused with `fee_changed`;
  - a new manual order stores `60.00`;
  - `-1`, `1.234`, and `abc` are each 400 with `fields.shippingFee`, and `0` is accepted;
  - `{}` gives `no_change`;
  - `{ storeId: <B>, shippingFee: "5" }` changes only the caller's store
- [X] T035 [P] [US2] Create `apps/frontend/src/features/admin/settings/settings-page.test.tsx` with a fee section: the current fee is shown; entering `60` and saving sends `{ shippingFee: "60" }` only; a negative value shows the field error without a request; the saved confirmation; a server 400 maps to the field

### Implementation for User Story 2

- [X] T036 [US2] Add the fee field to `apps/frontend/src/features/admin/settings/settings-page.tsx`: an EGP amount input (`inputMode="decimal"`, `dir="ltr"`) with help text stating that existing orders keep their fee (data-model.md Store.shipping_fee). T034 and T035 pass

**Checkpoint**: the fee can be changed from the screen and only new orders use it.

---

## Phase 5: User Story 5 - A member without the permission cannot change settings (Priority: P1)

**Goal**: settings are guarded on the server and hidden in the nav. Every member still sees the
dashboard.

**Independent Test**: a member with every permission except `settings.manage` tries to change the
fee (spec US5).

### Tests for User Story 5 ⚠️

- [X] T037 [P] [US5] Extend `apps/backend/test/settings.e2e-spec.ts` with a permission section:
  - a member without `settings.manage` gets 403 `permission_denied` on `GET` and `PATCH`;
  - the fee is unchanged;
  - exactly one new `permission_denials` row per refused request, with `permission = 'settings.manage'` (SC-005);
  - the same member gets 200 on `GET /api/admin/dashboard`;
  - a disabled member is refused on both routes
- [X] T038 [P] [US5] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts`: store A's owner `PATCH`es settings, and store B's row is unchanged (read as the owner role)
- [X] T039 [P] [US5] (Done as `apps/frontend/src/app/admin-nav.test.ts`, with the nav moved out of `admin-routes.tsx` into the pure `app/admin-nav.ts`.) Add a test of the admin nav: "Settings" is shown with `settings.manage` and hidden without it, and "Dashboard" is always shown. Put it beside the existing admin-routes or layout tests, or create `apps/frontend/src/app/admin-nav.test.tsx` if there is none

### Implementation for User Story 5

- [X] T040 [US5] In `apps/frontend/src/app/admin-routes.tsx`, push `{ to: '/settings', label: settings title, icon: SettingsIcon }` at the end of the nav when the membership holds `settings.manage`, the same way `members.manage` adds Members. T039 passes, and T037 and T038 pass against the Phase 2 guard

**Checkpoint**: settings are guarded, the denial is logged, and the nav matches the permission.

---

## Phase 6: User Story 3 - The owner sets the low-stock threshold (Priority: P2)

**Goal**: the threshold can be changed, and both the counter and the storefront label follow it.

**Independent Test**: variants at 4 and 6 available; change the threshold from 3 to 5 (spec US3).

### Tests for User Story 3 ⚠️

- [X] T041 [P] [US3] Extend `apps/backend/test/settings.e2e-spec.ts` with a threshold section:
  - with variants at 4 and 6 available, `lowStock` goes from 0 to 1 after `{ lowStockThreshold: 5 }`;
  - the storefront product answer labels the 4-unit variant low;
  - with `0`, only sold-out variants count;
  - `-1`, `1.5`, and `1001` give 400 `fields.lowStockThreshold` (data-model.md Store.low_stock_threshold)
- [X] T042 [P] [US3] Extend `apps/frontend/src/features/admin/settings/settings-page.test.tsx`: the threshold field sends a number, and `1001` shows the field error

### Implementation for User Story 3

- [X] T043 [US3] Add the threshold field to `apps/frontend/src/features/admin/settings/settings-page.tsx` (`inputMode="numeric"`, `min=0`, `max=LOW_STOCK_THRESHOLD_MAX`), with help text that it drives the dashboard counter and the storefront's "only N left" (data-model.md Store.low_stock_threshold). T041 and T042 pass

**Checkpoint**: one value drives both the counter and the storefront.

---

## Phase 7: User Story 4 - The owner requires a different reviewer (Priority: P2)

**Goal**: the week-9 rule can be switched from the screen (scenario 10).

**Independent Test**: run scenario 10 with the setting changed through the route and the screen
(spec US4).

### Tests for User Story 4 ⚠️

- [X] T044 [P] [US4] Extend `apps/backend/test/settings.e2e-spec.ts` with a reviewer section (R14; SC-004), reusing the fulfillment e2e helpers to reach a picked line:
  - with the setting off, the preparer reviews;
  - after `PATCH { requireDifferentReviewer: true }`, the preparer's review gets `reviewer_is_preparer`;
  - another member with `fulfillment.review` reviews;
  - after `PATCH { requireDifferentReviewer: false }`, the preparer reviews again
- [X] T045 [P] [US4] Extend `apps/frontend/src/features/admin/settings/settings-page.test.tsx`: the switch shows the current value, and toggling then saving sends `{ requireDifferentReviewer: true }`

### Implementation for User Story 4

- [X] T046 [US4] Add the reviewer setting (the existing shadcn `Checkbox` with a label and help text quoting BR-08) to `apps/frontend/src/features/admin/settings/settings-page.tsx` (data-model.md Store.require_different_reviewer). T044 and T045 pass

**Checkpoint**: scenario 10 works through the screen.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T047 Create `e2e/daily-dashboard.spec.ts` (Playwright), following the setup helpers of `e2e/fulfillment-close.spec.ts`:
  - the owner opens the dashboard;
  - each counter opens a list with as many rows as its number (SC-001);
  - the owner turns on the reviewer setting from the settings page;
  - the preparer's review is refused on screen;
  - a second member reviews (SC-004)
- [X] T048 [P] Update `plan.md` §23 "Next Step" with a sentence for week 11 (`specs/011-daily-dashboard`): the counter dashboard, the three settings, and store identity moved to week 12. Update the delivery status line at the top if it lists the weeks
- [ ] T049 [P] (Automated part done 20 Dec 2026: no `left`/`right`/`ml`/`mr`/`pl`/`pr`/`text-left`/`text-right` class or hardcoded `rtl` in the new files; every new page is tested in Arabic and English. Still open: looking at the three pages at phone and desktop width.) Check RTL and LTR on the dashboard, settings, and low-stock pages at phone and desktop width. Use no `left`/`right` classes and no hardcoded `dir` except on LTR content
- [X] T050 Time SC-002 with the seed in `quickstart.md` § SC-002 timing on the local database, and record the result and the `EXPLAIN ANALYZE` plan in a short note at the end of `specs/011-daily-dashboard/quickstart.md`
- [ ] T051 (Automated gate passed 20 Dec 2026: lint, typecheck, `pnpm test` 426 + 223 + 298, `test:db` 347, API e2e 257, `db:drift` no difference, Playwright 13 of 13. Still open: the manual walk-through.) Run the full gate: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @orderflow/api test:db`, `pnpm --filter @orderflow/api test:e2e`, `pnpm --filter @orderflow/api db:drift`, and `pnpm test:e2e`. Then walk through `quickstart.md` § Manual walk-through in Arabic and English (plan.md §21 item 10)

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: none.
- **Foundational (Phase 2)**: after Setup. It blocks every story.
- **US1 (Phase 3)**: after Phase 2 (queue names, `lowStockQuerySchema`, `DashboardView`).
- **US2 (Phase 4)**: after Phase 2 (settings route and page shell). It is independent of US1.
- **US5 (Phase 5)**: after Phase 2. T039 and T040 touch `admin-routes.tsx` after T031 has
  changed it, so run them after US1.
- **US3 (Phase 6)**: after Phase 2. Its counter check uses the US1 dashboard (T041 reads
  `lowStock`).
- **US4 (Phase 7)**: after Phase 2. It is independent of US1–US3.
- **Polish (Phase 8)**: after every story.

### Within each story

The test is written first and fails. Then come the backend rule and route, then the frontend
hook, then the page. `settings-page.tsx` and `settings.e2e-spec.ts` are shared by US2–US5, so
their tasks run in story order, never in parallel with one another.

### Parallel opportunities

- Phase 2: T003–T006 together, then T008–T011 together; T014 and T015 beside T012 and T013.
- US1: T017–T022 together; T028 and T029 beside the backend tasks T023–T027.
- US2, US4, and the backend half of US3 can each start right after Phase 2, by different people.
  Their frontend tasks then queue on `settings-page.tsx`.

## Parallel Example: User Story 1

```text
# Tests first, together:
T017 order-queues.spec.ts
T018 dashboard.e2e-spec.ts
T019 scenario-12 extension
T020 dashboard-page.test.tsx
T021 orders-page.test.tsx (queue chip)
T022 low-stock-page.test.tsx

# Then, side by side:
Backend:  T023 → T024 → T025 → T026 → T027
Frontend: T028, T029 → T030 → T031 → T032 → T033
```

## Implementation Strategy

### MVP first (User Story 1)

1. Phases 1 and 2.
2. Phase 3 (US1). **Stop and validate**: the counters match their lists, and isolation holds. That
   is the week's named output, "Daily dashboard".

### Incremental delivery

1. US1: the dashboard.
2. US2 and US5: the fee, which is money on every order, guarded by the permission.
3. US3: the threshold.
4. US4: the reviewer switch, closing scenario 10 through the screen.
5. Polish: Playwright, the timing, and the walk-through.

If the week runs short, US3 and US4 are the smallest to move to week 12. Their database columns
and rules already exist, so only the form fields and their tests would wait.
