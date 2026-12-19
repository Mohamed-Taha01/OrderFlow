# Implementation Plan: Order Confirmation, Deposit, Reservation, and Cancellation

**Branch**: `007-order-confirmation` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/007-order-confirmation/spec.md`

## Summary

Moderators record each call on an order awaiting confirmation. "No answer" and "wrong number"
leave it waiting. "Confirmed" reserves every open line at once and moves the order to `Ready`, or
waits for a requested deposit. "Refused" cancels it (E-18).

Members with `orders.deposit`:

- request, correct, withdraw, or receive the deposit;
- by receiving it, reserve the order and set the balance due.

Members with `orders.cancel` cancel any order before courier handover. Each active reservation is
released once, physical stock is unchanged, and a received deposit gets a manual disposition.

Every state change is a PL/pgSQL function, run as `orderflow_app` under RLS (research.md R1, R2):

- `reserve_order`;
- `record_contact_attempt`;
- `set_deposit`, `withdraw_deposit`, and `receive_deposit`;
- `cancel_order`.

The function locks the order, then the stock rows in variant order, so the last-unit race has one
winner (R3). A trigger keeps `inventory.reserved_quantity` equal to the active reservations (R4).
A shortage is a returned outcome, not an error, so the recorded call survives it (R5).

In the `orders` module, a new `order-confirmation.service.ts` checks the extra permission boxes,
calls the function in `withTenant`, maps refusals, and returns the fresh detail. The admin detail
gains three inline panels: the call, the deposit, and cancellation. The scenario 2–5 tests are
wired to the functions and un-skipped (R15).

## Technical Context

**Language/Version**: TypeScript 6, Node 24. PL/pgSQL on PostgreSQL 17.

**Primary Dependencies**:

- Backend: NestJS 12, Prisma 7.10, Zod 4 through Standard Schema.
- Frontend: React 19, React Router, TanStack Query 5, React Hook Form, Zod, Tailwind, and
  shadcn/ui (existing components only).
- **No new dependency.**

**Storage**: PostgreSQL 17.

- One migration, `order_confirmation`:
  - 5 new CHECKs and 1 replaced;
  - 1 trigger;
  - 9 functions (6 public, 3 internal: `order_for_action`, `reserve_order_steps`,
    `cancel_order_steps`), with `EXECUTE` granted to `orderflow_app`.
- No table, column, or table grant changes.
- Writes go to `contact_attempts`, `inventory_reservations`, `inventory` (through the trigger),
  `orders`, `order_items`, and `order_status_history`.
- Redis is not used.

**Testing**:

- Vitest:
  - shared: `orders.test.ts` (new schemas) and `status/actions.test.ts`;
  - frontend: the detail page with the three panels.
- Jest unit: `order-confirmation.errors.spec.ts` (database code → API answer) and an enum-parity
  test for `CONTACT_RESULTS` and `DEPOSIT_DISPOSITIONS`.
- `test:db`:
  - scenarios 2, 3, 4, and 5, un-skipped with their expectations unchanged;
  - scenario 11's week-7 case;
  - new `scenario-15-contact-attempts.db-spec.ts`;
  - new `reservation-ledger.db-spec.ts`: reserved equals the active sum, the trigger, and
    `EXECUTE` as `orderflow_app` with `asApp`;
  - new `order-confirmation-rules.db-spec.ts`: each new CHECK, a cancelled incomplete draft, a
    refused attempt, the disposition rules, stale refusal, and refusal after a shipment exists.
- API e2e as `orderflow_api`:
  - new `order-confirmation.e2e-spec.ts`: each route, 403 with a denial row, 409 codes, shortage
    200;
  - `scenario-12-tenant-isolation.e2e-spec.ts` extended to the six routes.
- Playwright: `e2e/order-confirmation.spec.ts`.

**Target Platform**: Linux containers behind Nginx and Cloudflare. The admin runs on desktop and
on a moderator's phone.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-001: a call is recorded and the order is `Ready` in under 30 seconds of use.
- Each action is one transaction holding the order row lock and, while reserving, the inventory
  rows of the order's variants: at most 50 rows (the week-6 line limit), locked in variant order.

**Constraints**:

- Money is `numeric(12,2)`, sent as two-decimal strings.
- No history row carries a name, phone, address, channel, or reference (data-model.md § History
  rows).
- The new free-text keys are scrubbed before Sentry.
- Every answer is `Cache-Control: no-store`.

**Scale/Scope**:

- 6 user stories and 40 functional requirements.
- 6 new routes, plus the detail and the edit changed.
- 1 migration and 9 functions (6 public, 3 internal).
- 1 admin screen extended with 3 panels.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Status, reservation, deposit state, and balance due are decided in the database functions. The screen offers actions from `orderActions` but decides nothing. The deposit amount is a staff input checked against the server's total | Pass |
| I. One transaction + history | Each function runs inside the caller's single transaction and writes its history rows there: reservation, order, line, and deposit. Confirmation, deposit receipt, reservation, and cancellation each fit this rule | Pass |
| II. `store_id` + FK + index | No new table. Reservations carry `store_id` with composite FKs since week 1 | Pass |
| II. Scoped; the slug is not authorization | Routes take the store from `@Member()`. Functions run under RLS with `app.store_id` and take no store argument. A foreign order is not found | Pass |
| II. RLS | `SECURITY INVOKER`, so the existing policies apply inside the functions. No `BYPASSRLS` and no `SECURITY DEFINER` | Pass |
| II. Disabled member | `ActiveMemberGuard` on every route | Pass |
| III. `physical ≥ reserved ≥ 0` in the database | The week-1 CHECKs stay. Reserved changes only through the reservation trigger | Pass |
| III. One reservation per line, at confirmation | The week-1 partial unique index. `reserve_order` reserves only after a `Confirmed` attempt and with no pending deposit (the BR-01 CHECK) | Pass |
| III. Physical changes only at handover | No function writes `physical_quantity` or `stock_movements`. Cancellation releases only | Pass |
| IV. Append-only; reservation one way | Attempts and history are insert-only (E-05). The one-way trigger refuses a second release. Orders, lines, and numbers are never deleted | Pass |
| V. Scenarios | Scenarios 2–5 pass in their due week with unchanged expectations. 15 is added. 11 and 12 are extended. Races and constraints are tested on a real PostgreSQL | Pass |
| VI. Narrow scope | No payment gateway, refund, messaging, or single-line cancellation after `Ready` (Clarifications). No new dependency | Pass |
| VII. Privacy | Free-text keys are scrubbed. History holds amounts and codes only | Pass |
| VII. Locale | Arabic RTL default, English LTR. Text is in `messages.ts`. Amounts are in EGP and times in the store's timezone | Pass |
| Stack | Locked stack only | Pass |
| No empty folders | New files arrive with their code | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Five design points were tested
against the principles:

- **A refused call cancels under `orders.confirm` (E-18).** This departs from plan.md §10, so it
  is appended to §24 as the constitution requires.
- **A shortage commits the attempt and a history row without reserving (R5).** Constitution I
  needs a confirmation to be one transaction. It is: the attempt, the refusal rows, and no status
  change commit together.
- **The BR-01 CHECK (R7).** It makes "Ready with a pending deposit" impossible in the database
  too, so a week-8 bug cannot prepare an unpaid order.
- **`orders_complete_unless_draft_check` is replaced (R8).** The week-1 rule stays for every
  status except a cancelled draft, which keeps its missing items. This is an amendment to a
  week-1 rule, made in a new migration rather than an edited one.
- **Week 6's edit now subtracts a received deposit from the balance due (R13).** It is a
  behaviour change in an existing service, covered by the new balance CHECK and its e2e test.

## Project Structure

### Documentation (this feature)

```text
specs/007-order-confirmation/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R16: functions, rights, locking, reserved trigger, shortage outcome, confirmed attempt, CHECKs, cancellation, permissions, detail, actions, stale, week-6 edit, error codes, tests, frontend
├── data-model.md        # the migration; what each action writes; history rows; validation; transitions
├── quickstart.md        # validation guide
├── contracts/
│   ├── database.md      # function signatures, steps, refusal codes
│   ├── http-api.md      # six routes, detail and edit changes
│   └── shared.md        # schemas, OrderActionResult, DepositView, orderActions
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── orders.ts (+ .test.ts)                    # CONTACT_RESULTS, DEPOSIT_DISPOSITIONS, action schemas, OrderActionResult, DepositView, ContactAttemptView, detail + timeline additions
├── status/actions.ts (+ .test.ts)            # orderActions
├── status/index.ts                           # + actions
└── scrub.ts (+ .test.ts)                     # + channel, reference, dispositionnote, reason

apps/backend/
├── prisma/migrations/…_order_confirmation/   # CHECKs, replaced completeness CHECK, reservation trigger, 9 functions, grants
├── src/modules/orders/
│   ├── orders.admin.controller.ts            # + contact-attempts, reservation, deposit (PUT, withdraw, receive), cancel
│   ├── order-confirmation.service.ts         # permission extras, withTenant, SELECT fn(...), detail
│   ├── order-confirmation.errors.ts (+ .spec.ts) # database code → ApiError / HttpException
│   ├── order-register.service.ts             # detail: deposit view, contact, available, hasShipment, timeline events
│   ├── manual-orders.service.ts              # balance due with a received deposit; deposit_above_total
│   └── orders.module.ts                      # + OrderConfirmationService
└── test/
    ├── order-confirmation.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts   # + six routes
    └── db/
        ├── support/operations.ts                  # confirmOrder, markDepositReceived, cancelOrder wired (savepoint)
        ├── scenario-02-confirmation-reservation.db-spec.ts   # .skip removed
        ├── scenario-03-deposit.db-spec.ts                    # .skip removed
        ├── scenario-04-last-unit-race.db-spec.ts             # .skip removed
        ├── scenario-05-cancellation-before-handover.db-spec.ts # .skip removed
        ├── scenario-11-edit-around-confirmation.db-spec.ts   # week-7 case un-skipped
        ├── scenario-15-contact-attempts.db-spec.ts
        ├── reservation-ledger.db-spec.ts
        └── order-confirmation-rules.db-spec.ts

apps/frontend/src/features/admin/orders/
├── api.ts                                    # useRecordAttempt, useRetryReservation, useSetDeposit, useWithdrawDeposit, useReceiveDeposit, useCancelOrder
├── messages.ts                               # ar / en: results, outcomes, deposit, dispositions, refusals, new timeline events
├── order-detail-page.tsx (+ .test.tsx)       # panels by orderActions, short-line marks, deposit view
└── components/
    ├── contact-attempt-panel.tsx (+ .test.tsx)
    ├── deposit-panel.tsx (+ .test.tsx)
    ├── cancel-panel.tsx (+ .test.tsx)
    ├── latest-attempt.tsx
    └── order-timeline.tsx                    # new events

e2e/
└── order-confirmation.spec.ts
```

**Structure Decision**: this follows the modular-monolith layout in `apps/backend/AGENTS.md` and
`apps/frontend/AGENTS.md`.

- **Backend**: the operations stay in `orders`. No new module is needed, because reservation is
  an order operation that writes inventory through the database trigger, not through the
  `inventory` module's tables. The status rules the screen needs live in `packages/shared` as
  pure functions; the authoritative ones live in SQL.
- **Frontend**: the feature stays `features/admin/orders`.

## Complexity Tracking

No constitution violation needs justification. The points below are choices to revisit.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Nine PL/pgSQL functions: six public, three internal steps (R1) | plan.md §6, E-14, and E-17 put these transitions in the database. The scenario tests then test the real operation | A service transaction contradicts §6 and needs a second implementation for `test:db` |
| Reservation trigger maintaining `reserved_quantity` (R4) | One place keeps reserved equal to the active reservations, including week 10's consumption | Updating `inventory` in each function means three places to keep in step |
| `expectedUpdatedAt` on every action (R12) | Double taps, retries, and two members on one order end in one result without a key column | A per-action idempotency column on several tables for the same effect |
| CHECK replacement for cancelled drafts (R8) | A cancelled draft keeps what it lacked | Clearing `missing_fields` on cancel loses information |
