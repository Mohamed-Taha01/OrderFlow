---

description: "Task list for week 8: ready list and picking per line"
---

# Tasks: Ready List and Picking per Line

**Input**: Design documents from `/specs/008-ready-list-picking/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-027 and constitution V make tests part of the feature. Within each
story, write the test first and watch it fail before the code makes it pass. Scenario 6 is new
this week; scenarios 8 and 9 stay skipped (weeks 9–10).

**Organization**: Tasks are grouped by user story. The three database functions share the lock
and the preparer check, so the migration is written whole in Phase 2. The stories then wire,
test, and show each operation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US5 from spec.md)

## Path and command conventions

- **Paths**: backend paths start at `apps/backend/`, frontend at `apps/frontend/`, shared at
  `packages/shared/`.
- **One migration** this week: `ready_list_picking`. Create it with
  `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name ready_list_picking`,
  fill it in, and apply it with `pnpm --filter @orderflow/api db:migrate`. While unmerged, correct
  it in place and reset the dev database; never add a second migration to fix the first.
  `pnpm --filter @orderflow/api db:drift` must report no difference.
- **Citations**:
  - `data-model.md Order.field`, `OrderLine.field`, `PickingRecord.field`, and
    `StockDiscrepancy.field` refer to [data-model.md](./data-model.md) § What this week writes;
    input rules are in its § Validation table.
  - `History:<action>` refers to its § History rows table.
  - `DB §fn` refers to [contracts/database.md](./contracts/database.md), `API §route` to
    [contracts/http-api.md](./contracts/http-api.md), `Shared §` to
    [contracts/shared.md](./contracts/shared.md), and `R<n>` to [research.md](./research.md).
- **Database functions**: `LANGUAGE plpgsql SECURITY INVOKER SET search_path = public`. A refusal
  is `RAISE … USING ERRCODE = 'check_violation', CONSTRAINT = '<code>'`. Each public function
  starts with week 7's `order_for_action(id, NULL)` and sets `updated_at = now()` on success.
- **Admin routes**: in `FulfillmentAdminController` (`/api/admin/fulfillment`), store from
  `@Member()` only, `@RequirePermission('fulfillment.pick')` on every route, every call inside
  `TenantService.withTenant(member.storeId, …)`, `Cache-Control: no-store`.
- **Text**: in `features/admin/fulfillment/messages.ts` (ar and en), timeline text in
  `features/admin/orders/messages.ts`. Logical Tailwind classes only. Order numbers and
  quantities are `dir="ltr"` content.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared contract)

**Purpose**: the types and rules both sides import.

- [X] T001 [P] Add `recordPickSchema`, `ReadyOrderRow`, `PickingView`, `DiscrepancyView`, `PreparationLineView`, `PreparationView`, `PreparationOutcome`, and `PreparationActionResult` per Shared § fulfillment.ts in `packages/shared/src/fulfillment.ts`, export from `packages/shared/src/index.ts`, and test the schema (integer 0–999, reason ≤ 200, blank reason → null; data-model.md § Validation `pickedQuantity`, `reason`) in `packages/shared/src/fulfillment.test.ts`
- [X] T002 [P] Add `preparationActions` and `linePickable` per Shared § status/preparation.ts and R11 in `packages/shared/src/status/preparation.ts`, export from `packages/shared/src/status/index.ts`, with a table test of every status × preparer × permission case in `packages/shared/src/status/preparation.test.ts`
- [X] T003 [P] Add `OrderDetail.preparation` (`{ by: { id, email }, since } | null`) and the timeline events `preparation_taken_over`, `line_picked`, `line_short`, `line_held` (R12) in `packages/shared/src/orders.ts`; add `PICKING_STATUSES` to `packages/shared/src/status/values.ts` if absent, and extend the backend enum-parity test that compares shared lists with Prisma enums

---

## Phase 2: Foundational (Blocking prerequisites)

**Purpose**: the migration, the module, the error mapping, and the test helpers every story uses.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T004 Create migration `ready_list_picking` in `apps/backend/prisma/migrations/<timestamp>_ready_list_picking/migration.sql` with the indexes `picking_records_one_picked` and `stock_discrepancies_one_open`, the CHECK `stock_discrepancies_reason_check` (data-model.md StockDiscrepancy.reason), and the grants of R7 (picking records insert-only; discrepancies UPDATE only on `status`, `resolved_by`, `resolved_at`, `resolution`)
- [X] T005 In the same migration, add `order_for_preparation` and `start_preparation` per DB §order_for_preparation and DB §start_preparation, writing data-model.md Order.order_status, Order.preparation_started_by, Order.preparation_started_at, Order.updated_at in one UPDATE and History:Start
- [X] T006 In the same migration, add `take_over_preparation` per DB §take_over_preparation (data-model.md Order.preparation_started_by, Order.preparation_started_at; History:Takeover with user ids)
- [X] T007 In the same migration, add `record_pick` per DB §record_pick: line lookup under RLS, order lock, preparer check, refusals in order, then the full path (data-model.md PickingRecord.order_item_id, PickingRecord.expected_quantity, PickingRecord.picked_quantity, PickingRecord.status, PickingRecord.picked_by; History:Pick) and the short path (also data-model.md StockDiscrepancy.order_item_id, StockDiscrepancy.variant_id, StockDiscrepancy.expected_quantity, StockDiscrepancy.actual_quantity, StockDiscrepancy.reason, StockDiscrepancy.status `Open`, StockDiscrepancy.reported_by, StockDiscrepancy.reported_at; OrderLine.line_status `Open` → `Held`; History:Hold); then `REVOKE … FROM PUBLIC` and `GRANT EXECUTE … TO orderflow_app` on all four functions. Apply with `db:migrate`; run `db:drift`
- [X] T008 [P] Extend `apps/backend/test/db/append-only.db-spec.ts` with `picking_records` (UPDATE and DELETE refused as `orderflow_app`)
- [X] T009 [P] Wire `startPreparation` to `start_preparation` and add `takeOverPreparation(client, actorId, orderId)` and `recordPick(client, actorId, orderItemId, pickedQuantity, reason?)` with the savepoint `call` in `apps/backend/test/db/support/operations.ts`; update the file comment (week 8 wired)
- [X] T010 [P] Map each code of DB § Refusal codes to its API answer (R13), including the two unique-index names, in `apps/backend/src/modules/fulfillment/fulfillment.errors.ts`, with a spec per code in `apps/backend/src/modules/fulfillment/fulfillment.errors.spec.ts`
- [X] T011 Export `OrderRegisterService` from `apps/backend/src/modules/orders/orders.module.ts`; add `preparation` to the detail in `apps/backend/src/modules/orders/order-register.service.ts`, resolving the email as `createdBy` is resolved
- [X] T012 Create `FulfillmentModule` (imports `OrdersModule` and what `withTenant` and denials need) in `apps/backend/src/modules/fulfillment/fulfillment.module.ts`, `FulfillmentService` with a private `run(member, sql)` that opens `withTenant`, runs one `SELECT fn(...)`, maps refusals through T010, and returns `PreparationActionResult`, plus `preparationIn(tx, orderId)` that composes `PreparationView` from `OrderRegisterService.detailIn` and its own reads of `picking_records` and `stock_discrepancies` (R2), in `apps/backend/src/modules/fulfillment/fulfillment.service.ts`; register the module in `apps/backend/src/app.module.ts`
- [X] T013 Create `FulfillmentAdminController` with `GET orders/:id` (API §GET orders/:id) in `apps/backend/src/modules/fulfillment/fulfillment.admin.controller.ts`, using a UUID pipe that answers 404 `order_not_found`
- [X] T014 [P] Create `apps/frontend/src/features/admin/fulfillment/api.ts` with query keys and `usePreparation(id)`, and `apps/frontend/src/features/admin/fulfillment/messages.ts` (ar, en) with the page titles and common refusal texts; add the lazy routes `fulfillment` and `fulfillment/orders/:id` in `apps/frontend/src/app/admin-routes.tsx`
- [X] T015 [P] Move `apps/frontend/src/features/admin/orders/components/order-badge.tsx` to `apps/frontend/src/components/order-badge.tsx` (with the badge text it needs, so it imports nothing from a feature) and update the orders imports (R15, AGENTS.md: no cross-feature import)

**Checkpoint**: functions exist, `GET /api/admin/fulfillment/orders/:id` answers, helpers are wired.

---

## Phase 3: User Story 1 - The preparer sees what is ready and starts one order (Priority: P1) 🎯 MVP

**Goal**: the ready list and the first start (FR-001–FR-005).

**Independent Test**: three `Ready` orders; start the second; it is `InFulfillment` with the member and time; the list shows the other two; a second start is refused.

### Tests for User Story 1 ⚠️

- [X] T016 [P] [US1] Start cases in `apps/backend/test/db/fulfillment-rules.db-spec.ts`: start on `Ready` (data-model.md Order.preparation_started_by, History:Start), `order_not_ready` on `Draft`/`AwaitingConfirmation`/`Cancelled`, `preparation_already_started` on a repeat, two concurrent starts on two connections with one winner, a foreign order as `order_not_found` under RLS, an edit of customer, address, or line content on an `InFulfillment` order refused as `order_locked` (FR-022, week-6 triggers), and `inventory`/`inventory_reservations`/`stock_movements` unchanged
- [X] T017 [P] [US1] E2E in `apps/backend/test/fulfillment.e2e-spec.ts`: `GET /ready` order and paging (API §GET ready), only `Ready` orders, `POST …/start` 200 and 409 codes with `preparation` in the body, 403 with a denial row without `fulfillment.pick`
- [X] T018 [P] [US1] Ready-list page test (rows oldest first, start button, empty state, refusal text) in `apps/frontend/src/features/admin/fulfillment/ready-list-page.test.tsx`

### Implementation for User Story 1

- [X] T019 [US1] Add `readyListIn(tx, page)` to `apps/backend/src/modules/orders/order-register.service.ts` per R9 (readyAt from the newest `Ready` history row, order by readyAt then number, 25 per page, `ReadyOrderRow`)
- [X] T020 [US1] Add `readyList` and `start` to `apps/backend/src/modules/fulfillment/fulfillment.service.ts` and the routes `GET ready` and `POST orders/:id/start` (API §start, 409 body with `preparation`) to `apps/backend/src/modules/fulfillment/fulfillment.admin.controller.ts`
- [X] T021 [US1] Add `useReadyList(page)` and `useStartPreparation()` (invalidating the ready list, the preparation, and the order detail) to `apps/frontend/src/features/admin/fulfillment/api.ts`
- [X] T022 [US1] Build `apps/frontend/src/features/admin/fulfillment/ready-list-page.tsx`: number, customer, lines, pieces, deposit, waiting time (Africa/Cairo via `lib/format`), start action navigating to the preparation page; add the nav item "قائمة الجاهز" shown with `fulfillment.pick` to the `nav` array in `apps/frontend/src/app/admin-routes.tsx`
- [X] T023 [US1] Build the first version of `apps/frontend/src/features/admin/fulfillment/preparation-page.tsx` with `components/preparation-header.tsx` (number, badge, preparer, since, start button by `preparationActions`) and the read-only lines list

**Checkpoint**: an order moves from the ready list to `InFulfillment` in the admin.

---

## Phase 4: User Story 2 - The preparer records what they picked, line by line (Priority: P1)

**Goal**: full picks per line, final, by the current preparer only (FR-009–FR-012, FR-016).

**Independent Test**: lines of 2 and 3; pick 2 on the first; it is picked with member and time; a second pick of it is refused; stock unchanged.

### Tests for User Story 2 ⚠️

- [X] T024 [P] [US2] Pick cases in `apps/backend/test/db/fulfillment-rules.db-spec.ts`: full pick record (data-model.md PickingRecord.status `Picked`), `line_already_picked`, `picked_above_quantity`, `not_current_preparer`, `order_not_in_fulfillment` on `Ready` and `Cancelled`, `line_not_open` on a `Cancelled` line, `line_not_found` for a foreign line, the `picking_records_one_picked` index hit directly as `orderflow_app`, two orders on one variant each with their own record, stock unchanged
- [X] T025 [P] [US2] Pick e2e in `apps/backend/test/fulfillment.e2e-spec.ts`: 200 `picked`, a line of another order → 404 `line_not_found`, 409 codes, 400 `fields.pickedQuantity`
- [X] T026 [P] [US2] Pick form test (defaults to the line quantity, submits, hidden on a picked line) in `apps/frontend/src/features/admin/fulfillment/components/pick-line-form.test.tsx`

### Implementation for User Story 2

- [X] T027 [US2] Add `pick` to `apps/backend/src/modules/fulfillment/fulfillment.service.ts` and `POST orders/:id/lines/:lineId/pick` with `recordPickSchema` to `apps/backend/src/modules/fulfillment/fulfillment.admin.controller.ts`; the service refuses a line not on `:id` as `line_not_found` (API §pick)
- [X] T028 [US2] Add `useRecordPick()` to `apps/frontend/src/features/admin/fulfillment/api.ts` and build `apps/frontend/src/features/admin/fulfillment/components/pick-line-form.tsx` (React Hook Form + `recordPickSchema`, shown when `linePickable` and the `pick` action)
- [X] T029 [US2] Show each line's status and latest pick (member, time, picked/expected) on `apps/frontend/src/features/admin/fulfillment/preparation-page.tsx`, with the pick form per pickable line and the "not current preparer" refusal text

**Checkpoint**: lines can be picked in full; stock does not move.

---

## Phase 5: User Story 3 - A short line does not stop the rest of the work (Priority: P1)

**Goal**: a short pick holds the line and opens the case; everything else continues (FR-013–FR-015, E-19).

**Independent Test**: two `InFulfillment` orders and one `Ready`; short pick on one line of the first; the line is `Held` with an open case; the other line, the second order, and the `Ready` order all still act; reservations unchanged.

### Tests for User Story 3 ⚠️

- [X] T030 [P] [US3] Short-pick cases in `apps/backend/test/db/fulfillment-rules.db-spec.ts`: `Short` record, line `Held`, open case (data-model.md StockDiscrepancy.expected_quantity, StockDiscrepancy.actual_quantity, StockDiscrepancy.reason, StockDiscrepancy.variant_id), History:Pick and History:Hold, `reason_required` with null and blank reason, zero picked is short, `line_not_open` when picking a `Held` line, the reservation still `Active`, no stock movement, `stock_discrepancies_reason_check`, `stock_discrepancies_one_open`, the narrowed UPDATE grant (resolution columns allowed, facts refused) as `orderflow_app`, and cancelling the order releases the held line's reservation while the case stays `Open` (R10)
- [X] T031 [P] [US3] Short-pick e2e in `apps/backend/test/fulfillment.e2e-spec.ts`: 200 `held`, 400 `fields.reason = required`, the other line still pickable
- [X] T032 [P] [US3] Extend `pick-line-form.test.tsx`: a lower quantity reveals a required reason; the server's `reason_required` shows on the field

### Implementation for User Story 3

- [X] T033 [US3] Read open cases into `PreparationLineView.openDiscrepancy` in `apps/backend/src/modules/fulfillment/fulfillment.service.ts` (reporter email resolved like other members)
- [X] T034 [US3] In `apps/frontend/src/features/admin/fulfillment/components/pick-line-form.tsx`, show the reason field when the quantity is below the line's; on `preparation-page.tsx`, show a held line with its case (expected, actual, reason, reporter, time) and no pick form

**Checkpoint**: a shortage holds one line and nothing else.

---

## Phase 6: User Story 4 - A colleague takes over an order in progress (Priority: P1)

**Goal**: takeover keeping picked lines; scenario 6 closes (FR-006–FR-008, FR-027).

**Independent Test**: A starts and picks one line; B takes over; B is preparer; line 1 still names A; A can no longer pick.

### Tests for User Story 4 ⚠️

- [X] T035 [P] [US4] Write `apps/backend/test/db/scenario-06-ready-list.db-spec.ts` per R14 through `operations.ts` only: several `Ready` orders, a shortage on one order holding that line and not stopping the others, a second start without takeover refused, takeover by a second employee keeping picked lines (not skipped)
- [X] T036 [P] [US4] Takeover cases in `apps/backend/test/db/fulfillment-rules.db-spec.ts`: History:Takeover with previous and new ids, picking records unchanged, `already_current_preparer`, `order_not_in_fulfillment` on `Ready`, two sequential takeovers both applied, the previous preparer then refused as `not_current_preparer`
- [X] T037 [P] [US4] Takeover e2e in `apps/backend/test/fulfillment.e2e-spec.ts`: 200 `taken_over`, 409 codes, 403 with a denial row

### Implementation for User Story 4

- [X] T038 [US4] Add `takeOver` to `apps/backend/src/modules/fulfillment/fulfillment.service.ts` and `POST orders/:id/takeover` to `apps/backend/src/modules/fulfillment/fulfillment.admin.controller.ts`
- [X] T039 [US4] Add `useTakeOver()` to `apps/frontend/src/features/admin/fulfillment/api.ts` and the takeover action (with a confirm step naming the current preparer) to `components/preparation-header.tsx`; offer it after a `not_current_preparer` refusal on `preparation-page.tsx`, with a test in `apps/frontend/src/features/admin/fulfillment/preparation-page.test.tsx`

**Checkpoint**: scenario 6 passes in `pnpm test:db`.

---

## Phase 7: User Story 5 - Everyone sees the same state in Arabic or English (Priority: P2)

**Goal**: register, detail, timeline, badge, and both languages (FR-023–FR-026).

**Independent Test**: switch locale on both new pages; text and direction change; the order detail shows the preparer and the new timeline events.

### Tests for User Story 5 ⚠️

- [X] T040 [P] [US5] Timeline mapping cases (start as `status_changed`, takeover with emails, picked, short, held) in the existing register unit or e2e test that covers the timeline, e.g. `apps/backend/test/admin-orders.e2e-spec.ts`
- [X] T041 [P] [US5] Order detail test: preparer shown, link to `/fulfillment/orders/:id`, new events rendered, in `apps/frontend/src/features/admin/orders/order-detail-page.test.tsx`; both-locale render test for the ready list and preparation pages

### Implementation for User Story 5

- [X] T042 [US5] Map `Order`/`preparer`, `Line`/`picking`, and `Line`/`status` `Open` → `Held` rows to the new events in `apps/backend/src/modules/orders/order-register.service.ts`, resolving the takeover's user ids to emails (R8, R12)
- [X] T043 [US5] Show the preparer and the preparation link on `apps/frontend/src/features/admin/orders/order-detail-page.tsx`; render the new events in `apps/frontend/src/features/admin/orders/components/order-timeline.tsx`; add their ar/en text to `apps/frontend/src/features/admin/orders/messages.ts`
- [X] T044 [US5] Complete ar/en text for every label, action, outcome, and refusal code of the week in `apps/frontend/src/features/admin/fulfillment/messages.ts`; check logical classes and `dir="ltr"` content on both pages

**Checkpoint**: the whole week is visible in both languages.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T045 [P] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts` to the five fulfillment routes: another store's order and line answer 404 and write nothing
- [X] T046 [P] Write Playwright `e2e/ready-list-picking.spec.ts`: ready list → start → full pick → short pick with reason → takeover by a second member, following quickstart.md
- [X] T047 Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:db`, `pnpm --filter @orderflow/api test:e2e`, `pnpm test:e2e`, and `db:drift`; fix failures
- [X] T048 Walk through [quickstart.md](./quickstart.md) § Manual walk-through and note any gap in this file

  **T048 notes (2026-12-19).** The walk-through was run as automated checks, not by hand in a browser:
  - Steps 1–8: `e2e/ready-list-picking.spec.ts` (ready list oldest first, start, full pick, short pick
    with a required reason → Held line with its case, the next order still startable, takeover by
    the owner keeping the employee's pick, timeline, English LTR).
  - Step 4's "physical and reserved unchanged": `test/db/scenario-06-ready-list.db-spec.ts`.
  - Step 2's second start from another tab: `test/db/scenario-06-ready-list.db-spec.ts` and
    `test/fulfillment.e2e-spec.ts` (409 `preparation_already_started` naming the preparer).
  - Step 9 (403 + `permission_denials` row): `test/fulfillment.e2e-spec.ts`.
  - Gap found and fixed: the preparation page never showed the `outcomes` text it defined. It now
    announces the last action in a `role="status"` notice (`preparation-page.tsx`).
  - A start from the ready list passes its outcome in the navigation state, so the preparation
    page announces "بدأ التجهيز." too; the state is dropped once read, so a reload does not repeat it.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none.
- **Foundational (Phase 2)**: after Setup. BLOCKS every story.
- **US1 (Phase 3)**: after Foundational. Provides the ready list, the start route, and the preparation page.
- **US2 (Phase 4)**: after US1 (an order must be started; the preparation page exists).
- **US3 (Phase 5)**: after US2 (the pick route and form).
- **US4 (Phase 6)**: after US1 for takeover; the scenario-06 test (T035) needs US2 and US3 too.
- **US5 (Phase 7)**: backend T042 after Foundational; frontend after US1.
- **Polish (Phase 8)**: after all stories.

### Within Each Story

- Tests first, failing, then service → route → hook → component → page.

### Parallel Opportunities

- T001, T002, T003 are separate files.
- T008, T009, T010, T014, T015 run beside each other once T004–T007 are applied.
- In each story, the [P] tests are in different files (db-spec, e2e, component test). The
  db-spec cases for different stories go in one file, so write them one story at a time.
- US4's backend (T036–T038) can proceed beside US2 once US1 is done; T042 beside any story.

---

## Parallel Example: User Story 1

```bash
# Tests together (different files):
Task: "T016 Start cases in fulfillment-rules.db-spec.ts"
Task: "T017 Ready list and start e2e in fulfillment.e2e-spec.ts"
Task: "T018 ready-list-page.test.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2.
2. Phase 3 (US1): ready list and start.
3. **Stop and validate**: an order leaves the ready list as `InFulfillment` with its preparer.

### Incremental Delivery

1. US1 → ready list and start.
2. US2 → full picks.
3. US3 → short pick holds the line (E-19).
4. US4 → takeover; scenario 6 passes.
5. US5 → detail, timeline, both languages.
6. Polish → isolation, Playwright, full checks.
