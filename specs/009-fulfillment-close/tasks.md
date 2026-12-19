---

description: "Task list for week 9: fulfillment close (hold, discrepancy, review, packing, edit block)"
---

# Tasks: Fulfillment Close (Hold, Discrepancy, Review, Packing, Edit Block)

**Input**: Design documents from `/specs/009-fulfillment-close/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-029–FR-031 and constitution V make tests part of the feature. Within each
story, write the test first and watch it fail before the code makes it pass. Scenarios 7 and 10
are new this week; scenario 11 is extended; scenarios 8 and 9 stay skipped (week 10).

**Organization**: Tasks are grouped by user story. The six functions share the line lock and the
case update, so the migration is written whole in Phase 2. The stories then wire, test, and show
each operation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US5 from spec.md)

## Path and command conventions

- **Paths**: backend paths start at `apps/backend/`, frontend at `apps/frontend/`, shared at
  `packages/shared/`.
- **Two migrations** this week:
  - `discrepancy_resolution_note`: add `resolutionNote String? @map("resolution_note")` to
    `StockDiscrepancy` in `prisma/schema.prisma`, then run
    `pnpm --filter @orderflow/api exec prisma migrate dev --name discrepancy_resolution_note`.
  - `fulfillment_close`: hand-written. Create it with
    `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name fulfillment_close`
    and apply it with `pnpm --filter @orderflow/api db:migrate`.
  - While unmerged, correct either migration in place and reset the dev database; never add a
    third migration to fix one. `pnpm --filter @orderflow/api db:drift` must report no
    difference.
- **Citations**:
  - `data-model.md OrderLine.field`, `StockDiscrepancy.field`, `StockMovement.field`,
    `Reservation.field`, and `Order.field` refer to [data-model.md](./data-model.md) § What this
    week writes; input rules are in its § Validation table, and the migration objects in its
    § Migrations table.
  - `History:<action>` refers to its § History rows table.
  - `DB §fn` refers to [contracts/database.md](./contracts/database.md), `API §route` to
    [contracts/http-api.md](./contracts/http-api.md), `Shared §` to
    [contracts/shared.md](./contracts/shared.md), and `R<n>` to [research.md](./research.md).
- **Database functions**: `LANGUAGE plpgsql SECURITY INVOKER SET search_path = public`. A refusal
  is `RAISE … USING ERRCODE = 'check_violation', CONSTRAINT = '<code>'`. Each public function
  starts with `line_for_action` and sets `orders.updated_at = now()` on success.
- **Admin routes**: in `FulfillmentAdminController` (`/api/admin/fulfillment`), store from
  `@Member()` only, keys per handler (R4), every call inside
  `TenantService.withTenant(member.storeId, …)`, `Cache-Control: no-store`.
- **Text**: in `features/admin/fulfillment/messages.ts` (ar and en), timeline text in
  `features/admin/orders/messages.ts`. Logical Tailwind classes only. Order numbers and
  quantities are `dir="ltr"` content.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared contract)

**Purpose**: the types and rules both sides import.

- [X] T001 [P] Add `DISCREPANCY_STATUSES` and `DISCREPANCY_RESOLUTIONS` (with their types and schemas) to `packages/shared/src/status/values.ts`, and extend the backend enum-parity test that compares shared lists with Prisma enums
- [X] T002 [P] Add `adjustHeldLineSchema`, `partialShipmentSchema`, `cancelHeldLineSchema`, `StockView`, `LineProgressView`; extend `DiscrepancyView`, `PreparationLineView` (`openDiscrepancy` → `case`, plus `review`, `packing`, `stock`), `PreparationView.reviewerMustDiffer`, and `PreparationOutcome` per Shared § fulfillment.ts in `packages/shared/src/fulfillment.ts`; test the schemas (data-model.md § Validation: adjust `quantity`, adjust `reason`, cancel `reason`, partial `note`, cancel `disposition`) in `packages/shared/src/fulfillment.test.ts`
- [X] T003 [P] Add `lineActions` per Shared § status/preparation.ts, R3, and R5 to `packages/shared/src/status/preparation.ts`, removing `linePickable` and keeping `preparationActions` (`start`, `takeOver`); replace the `linePickable` tests with a table test of every order status × line state × case status × permissions × `reviewerMustDiffer` case in `packages/shared/src/status/preparation.test.ts`
- [X] T004 [P] Add `OrderLineView.reviewed`, `OrderLineView.packed`, and the timeline events `line_reviewed`, `line_packed`, `discrepancy_resolved`, `stock_adjusted` (R11) to `packages/shared/src/orders.ts`

---

## Phase 2: Foundational (Blocking prerequisites)

**Purpose**: the migrations, the guard, the error mapping, the view, and the test helpers every story uses.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T005 Add `resolutionNote` to `StockDiscrepancy` in `apps/backend/prisma/schema.prisma` and create migration `discrepancy_resolution_note` (data-model.md StockDiscrepancy.resolution_note)
- [X] T006 Create migration `fulfillment_close` in `apps/backend/prisma/migrations/<timestamp>_fulfillment_close/migration.sql` with the rules of data-model.md § Migrations: `order_items_review_fields_check` (data-model.md OrderLine.review_result, OrderLine.reviewed_by, OrderLine.reviewed_at), `order_items_packing_fields_check` (OrderLine.packed_by, OrderLine.packed_at; packing after review stays week 1's `order_items_packed_after_review_check`), trigger `order_items_progress_once`, `stock_discrepancies_resolution_note_check` (StockDiscrepancy.resolution, StockDiscrepancy.resolution_note; open ⇔ no resolution stays week 1's `stock_discrepancies_resolution_check` over StockDiscrepancy.status, StockDiscrepancy.resolved_by, StockDiscrepancy.resolved_at), trigger `stock_discrepancies_resolve_once` raising `case_not_open`, and `GRANT UPDATE (resolution_note) ON stock_discrepancies TO orderflow_app` (R5, R6)
- [X] T007 In the same migration, add the internal `line_for_action` and `resolve_case` per DB §line_for_action and DB §resolve_case (History:Case resolved). Every public function of T008–T010 sets data-model.md Order.updated_at on success
- [X] T008 In the same migration, add `review_line` and `pack_line` per DB §review_line and DB §pack_line, reading `stores.require_different_reviewer` and `orders.preparation_started_by` for `reviewer_is_preparer` (History:Review, History:Packing)
- [X] T009 In the same migration, add `return_held_line`, `adjust_held_line`, and `agree_partial_shipment` per their DB § entries and R3. `adjust_held_line` inserts the movement (data-model.md StockMovement.movement_type, StockMovement.quantity, StockMovement.reason, StockMovement.reference_type, StockMovement.reference_id, StockMovement.created_by), re-raises the `inventory_physical_gte_reserved_check` violation as `adjustment_below_reserved`, and writes History:Adjustment. Return and adjust move data-model.md OrderLine.line_status `Held` → `Open` on an `InFulfillment` order and write History:Return
- [X] T010 In the same migration, add `cancel_held_line` per DB §cancel_held_line and R8:
  - the cancelled-order path;
  - the last-line path, through week 7's `cancel_order_steps`, which sets data-model.md Order.order_status `Cancelled` and OrderLine.line_status `Cancelled`;
  - the other-lines path, which locks the variant's `inventory` row, then releases the reservation (data-model.md Reservation.status, Reservation.released_at; History:Release), then sets data-model.md OrderLine.line_status `Held` → `Cancelled` (History:Line cancel).

  Then add `REVOKE … FROM PUBLIC` and `GRANT EXECUTE … TO orderflow_app` on all eight functions. Apply with `db:migrate` and run `db:drift`.
- [X] T011 [P] Wire `reviewAndPackLine` to `review_line` then `pack_line`, and add `reviewLine`, `packLine`, and `resolveHeldLine(client, actorId, orderItemId, resolution, args)` (return, adjust, partial, cancel) with the savepoint `call` in `apps/backend/test/db/support/operations.ts`; update the file comment (week 9 wired)
- [X] T012 [P] Make `RequirePermission(...keys)` variadic (all keys) and add `RequireAnyPermission(...keys)` in `apps/backend/src/common/auth/require-permission.decorator.ts`; teach `apps/backend/src/common/auth/permission.guard.ts` both modes, writing one denial row for the first missing key (R4); cover all-of, any-of, owner, and the single denial row in `apps/backend/src/common/auth/permission.guard.spec.ts`; keep every existing single-key use compiling
- [X] T013 [P] Map each new code of DB § Refusal codes to its API answer (R13) in `apps/backend/src/modules/fulfillment/fulfillment.errors.ts`. The mapping includes the resolve-once trigger, the `stock_discrepancies_one_open` index as `case_not_open`, and week 7's `disposition_required` and `disposition_not_allowed`. Add a spec per code in `apps/backend/src/modules/fulfillment/fulfillment.errors.spec.ts`
- [X] T014 [P] Add `balancesIn(tx, storeId, variantIds) → Map<variantId, StockView>` (default warehouse) to `apps/backend/src/modules/inventory/inventory.service.ts`, and import `InventoryModule` in `apps/backend/src/modules/fulfillment/fulfillment.module.ts`
- [X] T015 In `apps/backend/src/modules/fulfillment/fulfillment.service.ts`, grow `preparationIn` per R10:
  - `case`: the open case, else the latest resolved one, with the resolver's email and the note;
  - `review` and `packing` from the line columns;
  - `stock` through `balancesIn` for lines with an open case;
  - `reviewerMustDiffer` from the store.

  Generalise `run` so a precheck confirms the line belongs to `:id` (404 `line_not_found`) for every line route.
- [X] T016 Move `@RequirePermission('fulfillment.pick')` from the class onto `ready`, `start`, `takeOver`, and `pick`, and put `@RequireAnyPermission('fulfillment.pick', 'fulfillment.review', 'fulfillment.pack', 'inventory.resolve_discrepancy')` on `GET orders/:id` in `apps/backend/src/modules/fulfillment/fulfillment.admin.controller.ts` (API § Changed)
- [X] T017 [P] Adapt the frontend to `PreparationLineView.case` and `lineActions` (replacing `openDiscrepancy` and `linePickable`) in `apps/frontend/src/features/admin/fulfillment/preparation-page.tsx`, `components/pick-line-form.tsx`, `test-preparation.ts`, and their tests; open the `fulfillment/orders/:id` route in `apps/frontend/src/app/admin-routes.tsx` to any of the four keys

**Checkpoint**: functions exist, the view carries the new fields, helpers are wired, every week-8 test still passes.

---

## Phase 3: User Story 1 - The owner resolves a held line (Priority: P1) 🎯 MVP

**Goal**: the four resolutions and the later return or cancel of a line held after partial shipment (FR-001–FR-009, scenario 7).

**Independent Test**: a line of 3 picked short at 1; return it to work: the case is resolved, the line is `Open`, the reservation and stock are unchanged. On a second order, cancel the line: it is `Cancelled`, the reservation is released once, and the order stays `InFulfillment`.

### Tests for User Story 1 ⚠️

- [X] T018 [P] [US1] Write `apps/backend/test/db/scenario-07-stock-discrepancy.db-spec.ts` per R14 through `operations.ts` only. It covers:
  - a short pick holds the line; the order stays `InFulfillment`; the reservation stays; no movement;
  - an adjustment below reserved is refused with nothing written;
  - an allowed adjustment writes one movement referencing the case, resolves it `Adjusted`, and returns the line to `Open`;
  - the line can then be picked in full.

  Not skipped.
- [X] T019 [P] [US1] Resolution cases in `apps/backend/test/db/fulfillment-close-rules.db-spec.ts`:
  - every row of the R3 table, with data-model.md StockDiscrepancy.resolution and StockDiscrepancy.resolved_by;
  - History:Case resolved and History:Return;
  - after a partial shipment, the line stays `Held` and reserved, then is returned, or is cancelled with History:Release;
  - `nothing_else_to_ship`;
  - cancelling the last line cancels the order, and a received deposit raises `disposition_required`;
  - `disposition_not_allowed` when other lines remain;
  - on a cancelled order, adjust and cancel close the case, and return and partial answer `resolution_not_allowed`;
  - `case_not_open` on a repeat;
  - two concurrent resolutions on two connections, with one winner;
  - the resolution CHECK and the resolve-once trigger, hit directly as `orderflow_app`;
  - a foreign line answers `line_not_found` under RLS;
  - return and partial write nothing to `inventory`, `inventory_reservations`, or `stock_movements`.
- [X] T020 [P] [US1] E2E in `apps/backend/test/fulfillment.e2e-spec.ts` for `return`, `adjust`, `partial-shipment`, and `cancel`:
  - 200 outcomes;
  - 403 with one denial row when `inventory.adjust` or `orders.cancel` is missing alongside `inventory.resolve_discrepancy`;
  - 403 for a disposition without `orders.deposit`;
  - 409 `adjustment_below_reserved` with `stock` in the body;
  - 400 field codes;
  - a line of another order → 404 `line_not_found`.
- [X] T021 [P] [US1] Resolve panel test in `apps/frontend/src/features/admin/fulfillment/components/resolve-line-panel.test.tsx`:
  - it shows the case facts and stock;
  - it offers only the choices `lineActions` allows;
  - adjust asks for a signed quantity and a reason;
  - partial asks for a note;
  - cancel asks for a reason, and for a disposition on the last line with a received deposit;
  - the server's `adjustment_below_reserved` shows with the returned stock.

### Implementation for User Story 1

- [X] T022 [US1] Add `returnLine`, `adjustLine`, `agreePartial`, and `cancelLine` to `apps/backend/src/modules/fulfillment/fulfillment.service.ts`. `cancelLine` first calls `PermissionDenialService.require(member, 'orders.deposit')` when the body carries a disposition. `adjustLine` attaches `stock` from `balancesIn` to a `adjustment_below_reserved` answer
- [X] T023 [US1] Add `POST orders/:id/lines/:lineId/return`, `…/adjust`, `…/partial-shipment`, and `…/cancel` with their schemas and keys (API § New, R4) to `apps/backend/src/modules/fulfillment/fulfillment.admin.controller.ts`
- [X] T024 [US1] Add `useReturnLine`, `useAdjustLine`, `useAgreePartial`, and `useCancelLine` (invalidating the preparation, the order detail, the register, and the ready list) to `apps/frontend/src/features/admin/fulfillment/api.ts`
- [X] T025 [US1] Build `apps/frontend/src/features/admin/fulfillment/components/resolve-line-panel.tsx` (React Hook Form with the shared schemas, one form per choice, the case facts and `StockView`), and show it on held lines in `preparation-page.tsx`; a line held after a partial shipment shows its resolved case with the note and offers return and cancel

**Checkpoint**: scenario 7 passes in `pnpm test:db`; a held line can be resolved from the admin.

---

## Phase 4: User Story 2 - A reviewer checks each picked line (Priority: P1)

**Goal**: review "passed" with the different-reviewer rule (FR-010–FR-013, scenario 10).

**Independent Test**: the preparer with `fulfillment.review` reviews a picked line; a member without the box is refused with a denial row; with the setting on, the preparer is refused and a colleague is accepted.

### Tests for User Story 2 ⚠️

- [X] T026 [P] [US2] Write `apps/backend/test/db/scenario-10-review.db-spec.ts` per R14 through `operations.ts`:
  - the preparer reviews (data-model.md OrderLine.review_result `Passed`, OrderLine.reviewed_by);
  - with `stores.require_different_reviewer = true`, the preparer is refused as `reviewer_is_preparer` and a colleague is accepted.

  Not skipped.
- [X] T027 [P] [US2] Review cases in `apps/backend/test/db/fulfillment-close-rules.db-spec.ts`:
  - History:Review;
  - `line_not_picked` on an `Open` line without a `Picked` record, including after a return to work;
  - `line_not_open` on `Held` and `Cancelled` lines;
  - `line_already_reviewed`;
  - `order_not_in_fulfillment` on `Ready` and `Cancelled`;
  - the review CHECK and `order_items_progress_once` hit directly as `orderflow_app`;
  - nothing written to stock.
- [X] T028 [P] [US2] Scenario 10's permission half in `apps/backend/test/fulfillment.e2e-spec.ts`, in a `describe('Scenario 10: review')`:
  - review without `fulfillment.review` → 403 with a `permission_denials` row;
  - a member with only `fulfillment.review` can open the preparation view;
  - the 200 and 409 codes.
- [X] T029 [P] [US2] Line progress test in `apps/frontend/src/features/admin/fulfillment/components/line-progress.test.tsx`:
  - the review button shows by `lineActions`;
  - the reviewed state shows the member and the time;
  - the `reviewer_is_preparer` refusal text.

### Implementation for User Story 2

- [X] T030 [US2] Add `review` to `apps/backend/src/modules/fulfillment/fulfillment.service.ts` and `POST orders/:id/lines/:lineId/review` with `@RequirePermission('fulfillment.review')` to `apps/backend/src/modules/fulfillment/fulfillment.admin.controller.ts`
- [X] T031 [US2] Add `useReviewLine` to `apps/frontend/src/features/admin/fulfillment/api.ts`; build `apps/frontend/src/features/admin/fulfillment/components/line-progress.tsx` (review state and button) and place it on each line of `preparation-page.tsx`

**Checkpoint**: scenario 10 passes in `pnpm test:db` and the e2e suite.

---

## Phase 5: User Story 3 - A packer packs each reviewed line (Priority: P1)

**Goal**: packing after review (FR-014–FR-016).

**Independent Test**: pack a reviewed line: member and time stored with a history row. Packing an unreviewed line is refused. A member without `fulfillment.pack` is refused and logged.

### Tests for User Story 3 ⚠️

- [X] T032 [P] [US3] Packing cases in `apps/backend/test/db/fulfillment-close-rules.db-spec.ts`:
  - data-model.md OrderLine.packed_by and OrderLine.packed_at, with History:Packing;
  - `line_not_reviewed`, `line_already_packed`, and `line_not_open` on `Held` and `Cancelled`;
  - `order_not_in_fulfillment`;
  - the packing CHECK (packed without reviewed) and the progress-once trigger, as `orderflow_app`;
  - line status and stock unchanged.
- [X] T033 [P] [US3] Pack e2e in `apps/backend/test/fulfillment.e2e-spec.ts`: 200 `packed`, 409 codes, 403 with a denial row
- [X] T034 [P] [US3] Extend `line-progress.test.tsx`: the pack button only after review, the packed state

### Implementation for User Story 3

- [X] T035 [US3] Add `pack` to `apps/backend/src/modules/fulfillment/fulfillment.service.ts` and `POST orders/:id/lines/:lineId/pack` with `@RequirePermission('fulfillment.pack')` to `apps/backend/src/modules/fulfillment/fulfillment.admin.controller.ts`
- [X] T036 [US3] Add `usePackLine` to `apps/frontend/src/features/admin/fulfillment/api.ts` and the pack state and button to `components/line-progress.tsx`

**Checkpoint**: a line goes picked → reviewed → packed in the admin; stock unchanged.

---

## Phase 6: User Story 4 - Nothing about the order changes after `Ready` (Priority: P1)

**Goal**: verify and test the existing edit block on every status from `Ready` on (FR-017–FR-019, FR-031, R12). No new rule.

**Independent Test**: on `Ready`, `InFulfillment`, and `Cancelled` orders, every content edit is refused by the API and the database; the detail page offers no edit.

### Tests for User Story 4 ⚠️

- [X] T037 [P] [US4] Extend `apps/backend/test/db/scenario-11-edit-around-confirmation.db-spec.ts`:
  - run the `LOCKED` and `LOCKED_LINE` edits and the variant swap on an `InFulfillment` order too;
  - extend the "keeps line status, review, and packing writable" case to an `InFulfillment` order using the week-9 functions.

  Do not change existing expectations.
- [X] T038 [P] [US4] In the admin-orders e2e (`apps/backend/test/admin-orders.e2e-spec.ts` or the file that covers edits), add the cases:
  - editing customer, address, or a line on an `InFulfillment` order → 409 `order_locked`, as the owner too;
  - the detail's `editable` is false.
- [X] T039 [P] [US4] In `apps/frontend/src/features/admin/orders/order-detail-page.test.tsx`, an `InFulfillment` order shows no edit action and shows the "correction is cancellation plus a new order" notice

### Implementation for User Story 4

- [X] T040 [US4] Fix whatever T037–T039 expose. If they pass as written, record "no change needed" under this task
  - Done: the database and API already refused every edit on `InFulfillment` (no rule change). The detail notice did not say a correction is a cancellation plus a new order (FR-018), so `lockedNote` in `apps/frontend/src/features/admin/orders/messages.ts` now says it in both locales.

**Checkpoint**: scenario 11 covers `InFulfillment`.

---

## Phase 7: User Story 5 - Everyone sees where each line stands, in Arabic or English (Priority: P2)

**Goal**: badge, timeline, register, and both languages (FR-025–FR-028).

**Independent Test**: an order with one held, one reviewed, and one packed line; the screen shows each state and only the allowed actions; the timeline lists resolution, adjustment, review, and packing; switching locale changes text and direction.

### Tests for User Story 5 ⚠️

- [X] T041 [P] [US5] Timeline mapping cases in the register test that covers the timeline (e.g. `apps/backend/test/admin-orders.e2e-spec.ts`):
  - review, packing, case resolved, and stock adjustment rows map to their events;
  - a return or cancel maps to `status_changed`, and a release to `released`;
  - the detail's lines carry `reviewed` and `packed`.
- [X] T042 [P] [US5] Frontend tests:
  - the order detail renders the new events and shows the preparation link for a member with only `fulfillment.review` (`apps/frontend/src/features/admin/orders/order-detail-page.test.tsx`);
  - the badge reads "On hold" with a held line and "In fulfillment" after it returns;
  - the preparation page renders in both locales (`preparation-page.test.tsx`).

### Implementation for User Story 5

- [X] T043 [US5] Map `Line`/`review`, `Line`/`packing`, `Line`/`discrepancy`, and `Line`/`stock_adjustment` rows to the new events, and fill `OrderLineView.reviewed`/`packed`, in `apps/backend/src/modules/orders/order-register.service.ts` (R9, R11)
- [X] T044 [US5] Render the new events in `apps/frontend/src/features/admin/orders/components/order-timeline.tsx` with ar/en text in `apps/frontend/src/features/admin/orders/messages.ts`; show the preparation link on `order-detail-page.tsx` for any of the four keys
- [X] T045 [US5] Complete the ar/en text in `apps/frontend/src/features/admin/fulfillment/messages.ts` for every label, choice, outcome, and refusal code of the week; check logical classes and `dir="ltr"` quantities on the preparation page

**Checkpoint**: the whole week is visible in both languages.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T046 [P] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts` to the six new routes: another store's order and line answer 404 and write nothing
- [X] T047 [P] Write Playwright `e2e/fulfillment-close.spec.ts`: short pick → adjust → pick again → review → pack, then partial shipment → cancel on a second order, following quickstart.md
- [X] T048 Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:db`, `pnpm --filter @orderflow/api test:e2e`, `pnpm test:e2e`, and `db:drift`; fix failures
- [X] T049 Walk through [quickstart.md](./quickstart.md) § Manual walk-through and note any gap in this file
  - Automated cover, step by step: 1–4 `e2e/fulfillment-close.spec.ts` and scenario 7; 5 scenario 10 (DB) and `describe('Scenario 10: review')` (API); 6 the pack e2e and rules file; 7 the Playwright spec and the resolution e2e; 8 the `order_cancelled` e2e and the resolve panel's disposition test; 9 scenario 11 on `InFulfillment`, the admin-orders e2e, and the order-detail test; 10 the English checks in each test file.
  - Not done by hand in the dev app. Step 5's store setting has no screen until week 11, so it is set in the database.
  - Gaps found while writing the Playwright spec, now fixed: a resolved case was titled "open stock discrepancy" (now "resolved stock discrepancy"); the "line stays held" note still showed after the line was cancelled; the "save decision" button collided with week 8's "confirm" lookup, so it was renamed.
  - Left as is: the adjustment's reason lives on its stock movement (R6), so the order timeline shows the signed quantity without the reason.

---

## Phase 9: Follow-up after review (FR-032)

Added after implementation. Reviewers, packers, and resolvers had no menu entry: only the order page linked to the preparation screen.

- [X] T050 Add `InProgressOrderRow` to `packages/shared/src/fulfillment.ts` and `PREPARATION_PERMISSION_KEYS` to `packages/shared/src/permissions.ts`. Use the keys in the controller, the order detail link, and the admin menu
- [X] T051 Add `inProgressList` to `apps/backend/src/modules/fulfillment/fulfillment.service.ts` and `GET in-progress` to `fulfillment.admin.controller.ts`. E2E in `test/fulfillment.e2e-spec.ts` (counts, cancelled order with an open case, 403 with a denial row), and the other-store check in `test/scenario-12-tenant-isolation.e2e-spec.ts`
- [X] T052 Build `apps/frontend/src/features/admin/fulfillment/in-progress-page.tsx` at `/preparation`, with its test, its hook in `api.ts`, ar/en text, and a menu entry for any of the four keys in `apps/frontend/src/app/admin-routes.tsx`
- [X] T053 Extend `e2e/fulfillment-close.spec.ts` to open the list and find the order with its open case

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none.
- **Foundational (Phase 2)**: after Setup. BLOCKS every story. T005 before T006; T006–T010 in order (one migration file); T011–T014 in parallel once T010 is applied; T015 after T014; T016 after T012; T017 after T003.
- **US1 (Phase 3)**: after Foundational.
- **US2 (Phase 4)**: after Foundational; its db cases use week-8 picks only, so it can run beside US1. The "after a return to work" case in T027 needs US1's return route only through `operations.ts`, which T011 provides.
- **US3 (Phase 5)**: after US2 (packing needs a reviewed line, and shares `line-progress.tsx`).
- **US4 (Phase 6)**: after Foundational; T037's progress case needs T011 only. Independent of the other stories.
- **US5 (Phase 7)**: backend T043 after Foundational; frontend after US1–US3 have put their states on the page.
- **Polish (Phase 8)**: after all stories.

### Within Each Story

- Tests first, failing, then service → route → hook → component → page.

### Parallel Opportunities

- T001–T004 are separate files.
- T011, T012, T013, T014 run beside each other once the migration is applied.
- In each story, the [P] tests are in different files (db-spec, e2e, component test). The
  `fulfillment-close-rules.db-spec.ts` cases of different stories share one file, so write them
  one story at a time.
- US1, US2, and US4 can proceed in parallel after Phase 2; US3 follows US2.

---

## Parallel Example: User Story 1

```bash
# Tests together (different files):
Task: "T018 scenario-07-stock-discrepancy.db-spec.ts"
Task: "T020 resolution routes in fulfillment.e2e-spec.ts"
Task: "T021 resolve-line-panel.test.tsx"
```

## Parallel Example: User Stories 2 and 4

```bash
Task: "T026 scenario-10-review.db-spec.ts"
Task: "T037 scenario-11 on InFulfillment"
Task: "T039 order-detail-page.test.tsx edit notice"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2.
2. Phase 3 (US1): resolve a held line.
3. **Stop and validate**: scenario 7 passes; a held line leaves `Held` from the admin.

### Incremental Delivery

1. US1 → resolution; scenario 7 passes.
2. US2 → review; scenario 10 passes.
3. US3 → packing; lines are ready for week 10's shipment.
4. US4 → edit block tested on `InFulfillment`; scenario 11 extended.
5. US5 → timeline, badge, both languages.
6. Polish → isolation, Playwright, full checks.
