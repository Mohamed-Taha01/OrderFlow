---

description: "Task list for week 7: confirmation, deposit, atomic reservation, and cancellation"
---

# Tasks: Order Confirmation, Deposit, Reservation, and Cancellation

**Input**: Design documents from `/specs/007-order-confirmation/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-036 to FR-040 and constitution V make tests part of the feature. Within
each story, write the test first and watch it fail before the code makes it pass. The week-1
scenario tests (2, 3, 4, 5) already exist: their expectations MUST NOT change (E-06).

**Organization**: Tasks are grouped by user story, so each story can be implemented and tested on
its own. The database functions call each other (`record_contact_attempt` uses the reservation
and cancellation steps), so the migration is written whole in Phase 2. The stories then wire,
test, and show each operation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US6 from spec.md)

## Path and command conventions

- **Paths**:
  - Backend paths start at `apps/backend/`.
  - Frontend paths start at `apps/frontend/`.
  - Shared paths start at `packages/shared/`.
- **One migration** this week: `order_confirmation`. Create it with
  `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name order_confirmation`,
  fill it in, and apply it with `pnpm --filter @orderflow/api db:migrate`. While it is unmerged,
  correct it in place and reset the dev database (`prisma migrate reset`); never add a second
  migration to fix the first. `pnpm --filter @orderflow/api db:drift` must report no difference.
- **Citations**:
  - `data-model.md Order.field`, `ContactAttempt.field`, `Reservation.field`, and
    `Inventory.field` refer to [data-model.md](./data-model.md) § What this week writes; input
    rules are in its § Validation table.
  - `History:<event>` refers to its § History rows table.
  - `DB §fn` refers to [contracts/database.md](./contracts/database.md), `API §route` to
    [contracts/http-api.md](./contracts/http-api.md), and `Shared §` to
    [contracts/shared.md](./contracts/shared.md).
  - `R<n>` refers to [research.md](./research.md).
- **Database functions**:
  - `LANGUAGE plpgsql SECURITY INVOKER SET search_path = public`.
  - A refusal is `RAISE … USING ERRCODE = 'check_violation', CONSTRAINT = '<code>'` (R14).
  - Every function starts with `order_for_action` and ends by setting `updated_at = now()`.
- **Admin routes**, the week-2 and week-6 rules:
  - Routes go in `OrdersAdminController`, with the store from `@Member()` only.
  - Use `@RequirePermission(key)` and the `ORDER_ID` pipe.
  - Every call runs in `TenantService.withTenant(member.storeId, …)`.
  - Answers set `Cache-Control: no-store`.
- **Text**: in `features/admin/orders/messages.ts` (ar and en). Logical Tailwind classes only.
  Order numbers, amounts, and references are `dir="ltr"` content.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: The shared contract the API and the admin both import.

- [X] T001 [P] Write tests first in `packages/shared/src/order-confirmation.test.ts` (a file of its own beside `orders.test.ts`):
  - **Value lists**: `CONTACT_RESULTS` and `DEPOSIT_DISPOSITIONS` hold their four and three values.
  - **`contactAttemptSchema` accepts**: each result with an optional note; `Confirmed` with a deposit; `Refused` with a disposition.
  - **`contactAttemptSchema` refuses**: a deposit with any other result; a disposition with any other result; a note of 501 characters; a missing `expectedUpdatedAt`.
  - **`depositInputSchema` refuses**: amounts `0`, `-1`, and `10.005`; a blank channel; a 61-character channel; a 101-character reference.
  - **`cancelOrderSchema`**: requires a trimmed reason of 1–200 characters.
- [X] T002 [P] Write tests first in `packages/shared/src/status/actions.test.ts`: one case per row of Shared § status/actions.ts. Cover each action's state and box, `cancel` refused when there is a shipment and on `Cancelled`, `OutForDelivery`, or `Delivered`, and `cancel` needing `orders.deposit` as well when the deposit is `Received`.
- [X] T003 Implement `packages/shared/src/orders.ts` additions per Shared § orders.ts, with input rules from data-model.md § Validation (`ContactAttempt.notes`, `Order.deposit_amount`, `Order.deposit_channel`, `Order.deposit_reference`, `Order.deposit_disposition`, cancel `reason`, `dispositionNote`, `expectedUpdatedAt`). Reuse the money-string and trimming helpers week 6 already uses.
  - **New types**: `OrderActionResult`, `ContactAttemptView`, and `DepositView`.
  - **`OrderDetail` changes**: `deposit` becomes `DepositView`, plus `contact`, `hasShipment`, and `lines[].available`.
  - **`TimelineEvent`**: gains the nine new events.
- [X] T004 Implement `packages/shared/src/status/actions.ts` (`orderActions`) per Shared § status/actions.ts. Export it from `packages/shared/src/status/index.ts` and `packages/shared/src/index.ts`.
- [X] T005 [P] Add `channel`, `reference`, `dispositionnote`, and `reason` to the scrubbed keys in `packages/shared/src/scrub.ts`, with cases in `packages/shared/src/scrub.test.ts` (Shared § scrub.ts).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The migration with every rule and function, the error mapping, the detail
additions, and the wired test helpers. Every story depends on this phase.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T006 Create the migration `apps/backend/prisma/migrations/…_order_confirmation/migration.sql` with the CHECKs of data-model.md § Migration:
  - add `orders_deposit_fields_check` (`Order.deposit_amount`, `Order.deposit_channel`, `Order.deposit_reference`);
  - add `orders_deposit_received_check` (`Order.deposit_received_by`, `Order.deposit_received_at`);
  - add `orders_ready_no_pending_deposit_check` (`Order.order_status`, `Order.deposit_status`);
  - add `orders_disposition_check` (`Order.deposit_disposition`);
  - add `orders_balance_due_check` (`Order.balance_due`);
  - drop and re-add `orders_complete_unless_draft_check` with the cancelled-draft exception (R8).
- [X] T007 In the same migration, add the trigger function and trigger `inventory_reservations_apply_to_inventory` (R4, data-model.md `Inventory.reserved_quantity`, `Reservation.status`). It is modelled on `stock_movements_apply_to_inventory` in `…_catalog_stock_rules`:
  - AFTER INSERT with status `Active`: reserved rises by the quantity;
  - AFTER UPDATE OF `status` from `Active` to `Released` or `Consumed`: reserved falls by the quantity;
  - no inventory row: raise.
- [X] T008 In the same migration, add `order_for_action(p_order_id, p_expected_updated_at)`. It locks the order `FOR UPDATE` and raises `order_not_found` or `order_stale` (DB § Common behaviour, R12). Also add the internal `reserve_order_steps(p_order_id, p_actor)` (no lock, no stale check: DB § Internal steps) and the public `reserve_order` that runs `order_for_action` then the steps, per DB § reserve_order:
  - the variants are checked first (`NotForSale`);
  - the inventory rows are locked `ORDER BY variant_id FOR UPDATE`, and quantities are summed per variant (R3);
  - the outcome is returned as jsonb;
  - one reservation per open line is inserted with data-model.md `Reservation.order_item_id`, `Reservation.variant_id`, `Reservation.quantity`, and `Reservation.status` (`Active`);
  - the order moves to `Ready` in one UPDATE with `Order.updated_at` (DB § One statement per row change);
  - the `History:Reserved`, `History:Order ready`, and `History:Reservation refused` rows are written, with `changed_by` the actor.
- [X] T009 In the same migration, add the internal `cancel_order_steps(p_order_id, p_actor, p_reason, p_disposition, p_disposition_note)` and the public `cancel_order` that runs `order_for_action` then the steps, per research R8 and DB § cancel_order:
  - refusals: `order_already_cancelled`, `order_handed_over` (status, a `Shipped` line, or any shipment), `disposition_required`, `disposition_not_allowed`;
  - each `Active` reservation is released (data-model.md `Reservation.status` → `Released`, `Reservation.released_at`), with `History:Released`;
  - `Open` and `Held` lines are cancelled (data-model.md § Order line, `line_status`), with `History:Line cancelled`;
  - the order is set to `Cancelled` together with data-model.md `Order.deposit_disposition` and `Order.updated_at` in **one** UPDATE (DB § One statement per row change), with `History:Order cancelled`;
  - an optional `History:Disposition` row is written.
- [X] T010 In the same migration, add the deposit and attempt functions:
  - `set_deposit`, `withdraw_deposit`, and `receive_deposit` per DB § of each (`History:Deposit requested`, `History:Deposit corrected`, `History:Deposit withdrawn`, `History:Deposit received`). Each writes its tied columns in **one** UPDATE per DB § One statement per row change: data-model.md `Order.deposit_status`, `Order.deposit_amount`, `Order.deposit_channel`, `Order.deposit_reference`, `Order.payment_method` (`CodWithDeposit` on request, `Cod` on withdrawal), `Order.deposit_received_by`, `Order.deposit_received_at`, `Order.balance_due` (on receipt), and `Order.updated_at`. Withdraw and receive then call `reserve_order_steps`, never `reserve_order`, so the stale check does not run twice;
  - `record_contact_attempt` per DB § record_contact_attempt: insert data-model.md `ContactAttempt.result`, `ContactAttempt.notes`, and `ContactAttempt.created_by` (the actor); then `Confirmed` → `reserve_order_steps`, and `Refused` → `cancel_order_steps` with reason `customer_refused` (E-18). Set `Order.updated_at` on every result, `NoAnswer` and `WrongNumber` included (R12).

  End the migration with `REVOKE EXECUTE … FROM PUBLIC` and `GRANT EXECUTE … TO orderflow_app` for all nine new functions, the internal ones included. Apply it, then confirm `db:drift` reports no difference.
- [X] T011 [P] Write tests first in `apps/backend/src/modules/orders/order-confirmation.errors.spec.ts`. Each code of DB § Refusal codes maps to its API status and code:
  - `deposit_above_total` → 400 with `fields.amount` (or `fields.deposit.amount` for an attempt);
  - `order_stale` → 409 with the current detail.

  Also add a parity test, `apps/backend/src/modules/orders/order-enums.spec.ts`: `CONTACT_RESULTS` and `DEPOSIT_DISPOSITIONS` equal the Prisma enums `ContactResult` and `DepositDisposition`.
- [X] T012 Implement `apps/backend/src/modules/orders/order-confirmation.errors.ts`. Map a Prisma raw-query error with `isCheckViolation(error, code)` to the `ApiError` or `HttpException` in API § each route. Add the `deposit_above_total` 409 for the week-6 edit.
- [X] T013 Extend `OrderRegisterService.detailIn` and `timeline` in `apps/backend/src/modules/orders/order-register.service.ts` per research R10 and Shared § orders.ts:
  - **`deposit`**: a `DepositView`, with the receiver's email.
  - **`contact`**: `confirmed`, plus the latest attempt with the author's email.
  - **`hasShipment`**.
  - **`lines[].available`**: physical minus reserved from `inventory`, for open lines while the order is `AwaitingConfirmation`, otherwise null.
  - **The timeline**: merges `contact_attempts` by time and maps the history rows of data-model.md § History rows to the new events. The cancellation reason stays apart from `removed_before_confirmation`.
- [X] T014 Create `apps/backend/src/modules/orders/order-confirmation.service.ts` with a private `run(member, orderId, sql, expectedUpdatedAt)` helper:
  - opens `withTenant`;
  - executes `SELECT fn(...)` through `tx.$queryRaw`;
  - parses the jsonb outcome;
  - reads `detailIn` in the same transaction;
  - returns `OrderActionResult`;
  - maps errors with T012. On `order_stale`, it reads the detail in a new transaction for the 409 body.

  Also add a `requireBox(member, key)` helper that writes the denial through `PermissionDenialService` and throws 403 (R9). Register the service in `apps/backend/src/modules/orders/orders.module.ts`.
- [X] T015 Wire `confirmOrder`, `markDepositReceived`, and `cancelOrder` in `apps/backend/test/db/support/operations.ts` to `record_contact_attempt` (`Confirmed`, the optional deposit, a null reference), `receive_deposit`, and `cancel_order` (reason `test cancellation`, no disposition). Pass `null` for `expectedUpdatedAt`, and run each call inside a savepoint that is rolled back on error, as `attempt` in `support/db.ts` does (R15). Update the file's header comment.
- [X] T016 [P] Write `apps/backend/test/db/reservation-ledger.db-spec.ts` (R4, R2):
  - reserved equals the sum of active reservations after insert, release, and consume (set directly);
  - a release lowers reserved once, and a second release is refused by the one-way trigger;
  - with `asApp(client, store.id)`, `orderflow_app` can `EXECUTE` each function, and another store's order is `order_not_found`;
  - `PUBLIC` cannot execute them.

**Checkpoint**: the shared contract builds, the migration is applied with no drift, the helpers
call the real functions, and `pnpm test:db` still passes, with the week-7 scenarios still
skipped.

---

## Phase 3: User Story 1 - The moderator confirms an order and its pieces are reserved (Priority: P1) 🎯 MVP

**Goal**: A confirmed call with no deposit reserves every open line once and moves the order to
`Ready`. A repeat is refused.

**Independent Test**: spec US1 § Independent Test. Scenario 2 passes, and in the admin a
"Confirmed" call moves the badge to "Ready for fulfillment".

### Tests for User Story 1

- [X] T017 [P] [US1] Remove `.skip` from `apps/backend/test/db/scenario-02-confirmation-reservation.db-spec.ts`, and from the "refuses the edit after a real confirmation" case in `apps/backend/test/db/scenario-11-edit-around-confirmation.db-spec.ts`. Change nothing else.
- [X] T018 [P] [US1] Write `apps/backend/test/db/order-confirmation-rules.db-spec.ts` (confirmation part):
  - `reserve_order` refuses on `Draft`, `Ready`, and `Cancelled` (`order_not_awaiting_confirmation`), and without a `Confirmed` attempt (`order_not_confirmed`);
  - an archived variant or product returns `not_for_sale` and reserves nothing;
  - `orders_ready_no_pending_deposit_check` refuses setting `Ready` while `AwaitingTransfer`;
  - `order_stale` is raised on a mismatched timestamp.
- [X] T019 [P] [US1] Write the confirmation cases in `apps/backend/test/order-confirmation.e2e-spec.ts`. Use a store, a moderator, and an order via the week-6 e2e support:
  - `POST …/contact-attempts` `Confirmed` answers 200 `ready`, with an active reservation and the timeline events;
  - a repeat with the new `updatedAt` answers 409 `order_not_awaiting_confirmation`;
  - a repeat with the old one answers 409 `order_stale` with `order`;
  - without `orders.confirm`: 403 and a `permission_denials` row.

### Implementation for User Story 1

- [X] T020 [US1] Add `recordAttempt(member, id, body)` and `retryReservation(member, id, body)` to `apps/backend/src/modules/orders/order-confirmation.service.ts`. `recordAttempt` calls `requireBox(orders.deposit)` when the body has `deposit` or `disposition`. Add the routes `POST admin/orders/:id/contact-attempts` (`contactAttemptSchema`) and `POST admin/orders/:id/reservation` (`orderActionSchema`), both `@RequirePermission('orders.confirm')`, to `apps/backend/src/modules/orders/orders.admin.controller.ts` (API § contact-attempts, § reservation).
- [X] T021 [P] [US1] Add `useRecordAttempt` and `useRetryReservation` to `apps/frontend/src/features/admin/orders/api.ts`:
  - on success, set the detail query from `result.order` and invalidate `['orders', 'list']`;
  - on 409 `order_stale`, set the detail from the body and rethrow, so the panel can say the order changed.
- [X] T022 [P] [US1] Write tests first in `apps/frontend/src/features/admin/orders/components/contact-attempt-panel.test.tsx`:
  - the four results are offered;
  - "Confirmed" sends `expectedUpdatedAt`, and on `ready` the panel closes and shows the success message;
  - the panel is not rendered without `orders.confirm`.
- [X] T023 [US1] Implement `apps/frontend/src/features/admin/orders/components/contact-attempt-panel.tsx`: the result radios, the note textarea, and the submit, using React Hook Form with `contactAttemptSchema`. While the request runs, the submit is disabled and shows a loading state; an error shows the message with a retry; success shows the outcome (FR-035). The same three states apply to every panel in T036 and T046. Add the US1 texts to `apps/frontend/src/features/admin/orders/messages.ts` (results, outcomes, refusal codes).
- [X] T024 [US1] Update `apps/frontend/src/features/admin/orders/order-detail-page.tsx`, with cases in `order-detail-page.test.tsx`. The test gets the member's permissions the way the page already does for `canEdit`. The page:
  - computes `orderActions(...)` from the detail and the member's permissions;
  - renders the contact-attempt panel when `recordAttempt` is offered;
  - renders the new timeline events in `components/order-timeline.tsx` (`contact_attempt`, `reserved`, `reservation_refused`).

**Checkpoint**: scenario 2 and scenario 11's week-7 case pass. A moderator confirms an order in
the admin.

---

## Phase 4: User Story 2 - Two moderators confirm orders for the last piece at the same time (Priority: P1)

**Goal**: One winner on the last piece. The other order stays waiting with the short lines named,
and the moderator can fix the line and reserve again.

**Independent Test**: spec US2 § Independent Test. Scenario 4 passes, and the admin marks the
short line and offers "reserve again".

### Tests for User Story 2

- [X] T025 [P] [US2] Remove `.skip` from `apps/backend/test/db/scenario-04-last-unit-race.db-spec.ts`. Change nothing else.
- [X] T026 [P] [US2] Add shortage cases to `apps/backend/test/db/order-confirmation-rules.db-spec.ts`:
  - two lines where the second is short: nothing reserved, `shortage` with that line's wanted and available, and `History:Reservation refused` rows;
  - one variant on two lines summed against stock;
  - after the line is lowered (direct SQL as owner), `reserve_order` succeeds;
  - the attempt row survives the shortage.
- [X] T027 [P] [US2] Add e2e cases to `apps/backend/test/order-confirmation.e2e-spec.ts`:
  - a shortage answers 200 `shortage` with `lines`;
  - the detail shows `lines[].available`;
  - `POST …/reservation` before any `Confirmed` answers 409 `order_not_confirmed`;
  - after the week-6 edit lowers the line, `POST …/reservation` answers `ready`.

### Implementation for User Story 2

- [X] T028 [US2] In `apps/frontend/src/features/admin/orders/order-detail-page.tsx`, mark a short line when `available` is below the quantity summed per variant over the order's open lines (research R10). Show the available quantity beside it, and a "reserve again" button when `retryReservation` is offered. The `shortage` and `not_for_sale` outcomes show which lines failed. Add the texts to `messages.ts` and the cases to `order-detail-page.test.tsx`.

**Checkpoint**: scenario 4 passes, and a shortage is visible and recoverable in the admin.

---

## Phase 5: User Story 3 - The customer must send a deposit before the order is prepared (Priority: P1)

**Goal**: Request, correct, withdraw, and receive a deposit. Receipt reserves the order and sets
the balance due.

**Independent Test**: spec US3 § Independent Test. Scenario 3 passes, and the admin walk-through
of quickstart step 4 works.

### Tests for User Story 3

- [X] T029 [P] [US3] Remove `.skip` from `apps/backend/test/db/scenario-03-deposit.db-spec.ts`. Change nothing else.
- [X] T030 [P] [US3] Add deposit cases to `apps/backend/test/db/order-confirmation-rules.db-spec.ts`:
  - `deposit_above_total` and an amount equal to the total (balance due 0);
  - `set_deposit` without a `Confirmed` attempt (`order_not_confirmed`), and on `Received` (`deposit_already_received`);
  - a correction writes `History:Deposit corrected`;
  - a withdrawal clears the fields, sets `Cod`, and reserves;
  - a receipt on a shortage keeps `Received` and leaves the order waiting;
  - each of `orders_deposit_fields_check`, `orders_deposit_received_check`, and `orders_balance_due_check` refuses a direct bad update.
- [X] T031 [P] [US3] Add e2e cases to `apps/backend/test/order-confirmation.e2e-spec.ts` for `PUT …/deposit`, `…/deposit/withdraw`, and `…/deposit/receive`, and a `Confirmed` attempt with a `deposit`:
  - each happy path and each 409 of API § deposit routes;
  - a member with `orders.confirm` but not `orders.deposit` sending an attempt with a deposit gets 403 and a denial row;
  - the week-6 `PATCH` lowering the total below a requested deposit answers 409 `deposit_above_total`.

### Implementation for User Story 3

- [X] T032 [US3] Add `setDeposit`, `withdrawDeposit`, and `receiveDeposit` to `apps/backend/src/modules/orders/order-confirmation.service.ts`. Add `PUT admin/orders/:id/deposit` (`setDepositSchema`), `POST admin/orders/:id/deposit/withdraw`, and `POST admin/orders/:id/deposit/receive` (`orderActionSchema`), all `@RequirePermission('orders.deposit')`, to `apps/backend/src/modules/orders/orders.admin.controller.ts`.
- [X] T033 [US3] Update the week-6 edit in `apps/backend/src/modules/orders/manual-orders.service.ts` (research R13):
  - set `balance_due` to total minus `deposit_amount` when the deposit is `Received` (data-model.md `Order.balance_due`);
  - map `orders_deposit_amount_check` to 409 `deposit_above_total` through `order-confirmation.errors.ts`.

  Extend `manual-order-rules.spec.ts` if the balance computation lives there.
- [X] T034 [P] [US3] Add `useSetDeposit`, `useWithdrawDeposit`, and `useReceiveDeposit` to `apps/frontend/src/features/admin/orders/api.ts`, with the same cache rules as T021.
- [X] T035 [P] [US3] Write tests first in `apps/frontend/src/features/admin/orders/components/deposit-panel.test.tsx`:
  - request with an amount and a channel;
  - an amount above the total is shown as the field error from the 400;
  - correct, withdraw, and receive are offered only in `AwaitingTransfer`;
  - the panel is hidden without `orders.deposit`.

  Add cases to `contact-attempt-panel.test.tsx`: the deposit fields appear only for "Confirmed", and only with `orders.deposit`.
- [X] T036 [US3] Implement `apps/frontend/src/features/admin/orders/components/deposit-panel.tsx`. It shows the `DepositView` (amount, channel, reference, who received it and when, balance due) and the request, correct, withdraw, and receive actions. Each action has the loading, error-with-retry, and success states of T023 (FR-035). Add the optional deposit fields to `contact-attempt-panel.tsx`, render the panel in `order-detail-page.tsx`, and add the texts and the deposit timeline events to `messages.ts` and `components/order-timeline.tsx`.

**Checkpoint**: scenario 3 passes, and a deposit order goes from "Awaiting deposit" to "Ready for
fulfillment" in the admin.

---

## Phase 6: User Story 4 - The moderator records every call, answered or not (Priority: P1)

**Goal**: "No answer" and "wrong number" are recorded and append-only, the latest attempt is
shown, and a later "Confirmed" still reserves.

**Independent Test**: spec US4 § Independent Test. Scenario 15 passes.

### Tests for User Story 4

- [X] T037 [P] [US4] Write `apps/backend/test/db/scenario-15-contact-attempts.db-spec.ts` (plan.md §17 scenario 15):
  - `NoAnswer`, then `WrongNumber`, each leaves the order `AwaitingConfirmation`, with no reservation and one more attempt row;
  - the phone is corrected by a direct update while `AwaitingConfirmation`;
  - `Confirmed` reserves and moves the order to `Ready`;
  - three attempt rows exist.

  Add to `order-confirmation-rules.db-spec.ts`:
  - attempts are refused on `Draft`, `Ready`, and `Cancelled`;
  - as `orderflow_app`, `UPDATE` and `DELETE` on `contact_attempts` are refused.
- [X] T038 [P] [US4] Add e2e cases to `apps/backend/test/order-confirmation.e2e-spec.ts`: `NoAnswer` answers `recorded`, and the detail's `contact.latest` carries the result, the note, and the author's email.

### Implementation for User Story 4

- [X] T039 [US4] Implement `apps/frontend/src/features/admin/orders/components/latest-attempt.tsx`: result, member, time in the store's timezone, and note. Render it at the top of `order-detail-page.tsx`. Add cases to `order-detail-page.test.tsx`, including that the attempt panel stays open for another call after `recorded`.

**Checkpoint**: scenario 15 passes, and the order screen shows the latest call.

---

## Phase 7: User Story 5 - Staff cancel an order before it leaves the store (Priority: P1)

**Goal**: Cancel with a reason before handover. Reservations are released once, the order is
kept, and a received deposit gets its disposition. "Refused" cancels (E-18).

**Independent Test**: spec US5 § Independent Test. Scenario 5 passes.

### Tests for User Story 5

- [X] T040 [P] [US5] Remove `.skip` from `apps/backend/test/db/scenario-05-cancellation-before-handover.db-spec.ts`. Change nothing else.
- [X] T041 [P] [US5] Add cancellation cases to `apps/backend/test/db/order-confirmation-rules.db-spec.ts`:
  - an incomplete `Draft` is cancelled and keeps its `missing_fields` (R8);
  - an `AwaitingConfirmation` order is cancelled with nothing released;
  - a `Received` deposit without a disposition is `disposition_required`, and with one it is stored with `History:Disposition`;
  - a disposition without a received deposit is `disposition_not_allowed`;
  - a shipment row (inserted directly) is `order_handed_over`;
  - a week-6 removed line stays untouched;
  - a `Refused` attempt cancels with reason `customer_refused` and reserves nothing;
  - `orders_disposition_check` refuses a direct bad update.
- [X] T042 [P] [US5] Add e2e cases to `apps/backend/test/order-confirmation.e2e-spec.ts`:
  - `POST …/cancel` answers 200 `cancelled`, and the storefront's available quantity rises again;
  - the cancelled order is still returned by `GET /api/admin/orders?status=Cancelled` and by a search on its number (FR-024);
  - a repeat answers 409 `order_already_cancelled`;
  - without `orders.cancel`: 403 and a denial row;
  - a cancellation with a received deposit by a member without `orders.deposit`: 403;
  - a member with only `orders.confirm` records `Refused` and gets 200 `cancelled` (E-18).

### Implementation for User Story 5

- [X] T043 [US5] Add `cancel(member, id, body)` to `apps/backend/src/modules/orders/order-confirmation.service.ts`. It reads the deposit status in the transaction and calls `requireBox(orders.deposit)` when it is `Received`. Add `POST admin/orders/:id/cancel` (`cancelOrderSchema`, `@RequirePermission('orders.cancel')`) to `apps/backend/src/modules/orders/orders.admin.controller.ts`.
- [X] T044 [P] [US5] Add `useCancelOrder` to `apps/frontend/src/features/admin/orders/api.ts`, with the same cache rules as T021.
- [X] T045 [P] [US5] Write tests first in `apps/frontend/src/features/admin/orders/components/cancel-panel.test.tsx`:
  - a reason is required;
  - the disposition radios and note appear only when the deposit is `Received`, and are required then;
  - the panel is hidden without `orders.cancel`, and when `orderActions` does not offer `cancel`.

  Add a case to `contact-attempt-panel.test.tsx`: "Refused" asks for the disposition only when the deposit is `Received`.
- [X] T046 [US5] Implement `apps/frontend/src/features/admin/orders/components/cancel-panel.tsx`, and render it in `order-detail-page.tsx`. The panel has the loading, error-with-retry, and success states of T023 (FR-035). Show the disposition in the deposit view once the order is cancelled. Add the texts and the `released` and `deposit_disposition` timeline events to `messages.ts` and `components/order-timeline.tsx`.

**Checkpoint**: scenario 5 passes, and an order can be cancelled from the admin with its pieces
returned to available stock.

---

## Phase 8: User Story 6 - Everyone sees the same state in Arabic or English (Priority: P2)

**Goal**: Badges, panels, outcomes, and refusals read correctly in both languages and
directions.

**Independent Test**: spec US6 § Independent Test.

- [X] T047 [P] [US6] Complete the ar and en texts in `apps/frontend/src/features/admin/orders/messages.ts`: results, outcomes, every refusal code of DB § Refusal codes, dispositions, and every timeline event. The stored reason code `customer_refused` is shown as "العميل رفض" / "Customer refused". Add a test in `order-detail-page.test.tsx` that renders in `en` and checks `dir` follows the locale, and that amounts and references are `dir="ltr"`.
- [X] T048 [US6] Write `e2e/order-confirmation.spec.ts` (Playwright, Arabic), following quickstart steps 1, 2, 4, and 6:
  - "no answer";
  - "confirmed" with a deposit: badge "بانتظار العربون";
  - receive the deposit: badge "جاهز للتجهيز", and the storefront available quantity drops;
  - cancel with a disposition: badge "ملغي", and the available quantity returns.

  Reuse the helpers in `e2e/support/`.

**Checkpoint**: every story works in both languages, and the end-to-end flow passes.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T049 [P] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts` to the six new routes: a member of store A acting on store B's order by id gets 404 `order_not_found`, and nothing is written in store B (FR-039).
- [X] T050 [P] Update the header comment of `apps/backend/test/db/support/operations.ts` to say the week-7 helpers are wired and list the helpers still pending for weeks 8–10. If any week-7 task is left unfinished, add it under "Unfinished" at the end of this file (constitution: unfinished work moves in the open).
- [X] T051 Run the quickstart's automated checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:db` (no skipped week-7 test), `pnpm --filter @orderflow/api test:e2e`, `pnpm test:e2e`, and `db:drift`. Fix any failure.
- [ ] T052 Walk through [quickstart.md](./quickstart.md) § Manual walk-through in the running app (`pnpm dev`, started by the user) and note any deviation in this file.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies.
- **Foundational (Phase 2)**: Depends on Setup, because the service and detail use the shared types. It BLOCKS every story.
- **US1 (Phase 3)**: Depends on Foundational. It provides the contact-attempt route and panel that US2, US3, and US4 extend.
- **US2 (Phase 4)**: Depends on US1 (the reservation route and the detail page wiring).
- **US3 (Phase 5)**: Depends on US1 (the attempt panel gains the deposit fields).
- **US4 (Phase 6)**: Depends on US1 (the attempt route). It is independent of US2 and US3.
- **US5 (Phase 7)**: Depends on Foundational only for the backend (T040–T043). The frontend uses the detail page from US1.
- **US6 (Phase 8)**: After US1–US5.
- **Polish (Phase 9)**: After all stories.

### Within Each Story

- Tests are written first and fail before implementation.
- Service, then route, then hook, then component, then page.
- The scenario `.skip` removals pass as soon as Phase 2 is in, because the functions exist. They
  sit in their story so each story closes its scenario.

### Parallel Opportunities

- T001, T002, and T005 are in different files.
- T011 and T016 can run beside the migration tasks T006–T010 once the migration is applied.
- In each story, the tasks marked [P] are in different files: the db-spec, the e2e, the hook, and
  the component test.
- After US1, US4 and the backend half of US5 (T040–T043) can proceed in parallel with US2 and US3.

---

## Parallel Example: User Story 3

```bash
# Tests together (different files):
Task: "T029 Remove .skip from scenario-03-deposit.db-spec.ts"
Task: "T030 Deposit cases in order-confirmation-rules.db-spec.ts"
Task: "T031 Deposit e2e cases in order-confirmation.e2e-spec.ts"

# Then frontend pieces together:
Task: "T034 Deposit hooks in api.ts"
Task: "T035 deposit-panel.test.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 (shared) and Phase 2 (migration, mapping, detail, helpers).
2. Phase 3 (US1): confirm and reserve.
3. **Stop and validate**: scenario 2 passes, and an order reaches `Ready` from the admin.

### Incremental Delivery

1. US1 → confirm and reserve (scenario 2).
2. US2 → the race and the shortage recovery (scenario 4).
3. US3 → the deposit (scenario 3).
4. US4 → unanswered calls (scenario 15).
5. US5 → cancellation and "Refused" (scenario 5, E-18).
6. US6 and Polish → both languages, Playwright, isolation, and the full check run.

The week is done when the Definition of Done in plan.md §21 holds: all suites pass and scenarios
2, 3, 4, 5, and 15 run unskipped.

## Unfinished

- T052: the manual walk-through in quickstart.md needs the running app (`pnpm dev`, started by
  the user). Every automated check of T051 passes (2026-12-19): lint, typecheck, `pnpm test`,
  `pnpm test:db` (no skipped week-7 test), the API e2e suite, Playwright (9 tests, including
  `e2e/order-confirmation.spec.ts`), and `db:drift`.
