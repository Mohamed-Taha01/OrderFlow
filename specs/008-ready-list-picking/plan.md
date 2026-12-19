# Implementation Plan: Ready List and Picking per Line

**Branch**: `008-ready-list-picking` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/008-ready-list-picking/spec.md`

## Summary

Preparers with `fulfillment.pick` open the ready list: the store's `Ready` orders, oldest
confirmation first. They start one order, which moves it to `InFulfillment` with them as the
current preparer, or take over an order a colleague started. The current preparer records a
pick per line:

- picked in full: a "picked" record, final for that line;
- short: a "short" record, the line moves `Open` → `Held`, and a stock-discrepancy case opens
  (E-19). The reservation stays and no stock moves.

Every state change is a PL/pgSQL function, run as `orderflow_app` under RLS, as in week 7
(research.md R1):

- `start_preparation`;
- `take_over_preparation`;
- `record_pick`.

Each locks the order with week 7's `order_for_action`, so two starts on one order have one
winner (R3). Two partial unique indexes make "one picked record per line" and "one open case
per line" database rules, and picking records become insert-only (R5, R6, R7).

A new `fulfillment` backend module (named in `apps/backend/AGENTS.md`) owns the three routes and
the preparation view. It reaches orders through `OrderRegisterService`, which the `orders` module
now exports, and which gains the ready-list query and the preparer on the detail (R2). A new
`features/admin/fulfillment` frontend feature holds the ready list and the preparation page. The
order detail shows the preparer and the new timeline events. Scenario 6 gets its database test
(R14).

## Technical Context

**Language/Version**: TypeScript 6, Node 24. PL/pgSQL on PostgreSQL 17.

**Primary Dependencies**:

- Backend: NestJS 12, Prisma 7.10, Zod 4 through Standard Schema.
- Frontend: React 19, React Router, TanStack Query 5, React Hook Form, Zod, Tailwind, and
  shadcn/ui (existing components only).
- **No new dependency.**

**Storage**: PostgreSQL 17.

- One migration, `ready_list_picking`:
  - 2 partial unique indexes and 1 CHECK;
  - `picking_records` made insert-only; `stock_discrepancies` UPDATE narrowed to its
    resolution columns;
  - 3 public functions plus 1 internal (`order_for_preparation`), `EXECUTE` to `orderflow_app`.
- No table and no column (E-01).
- Writes go to `orders`, `order_items`, `picking_records`, `stock_discrepancies`, and
  `order_status_history`. Nothing writes `inventory`, `inventory_reservations`, or
  `stock_movements`.
- Redis is not used.

**Testing**:

- Vitest:
  - shared: `fulfillment.test.ts` (pick schema) and `status/preparation.test.ts`
    (`preparationActions`);
  - frontend: ready-list page, preparation page, pick form.
- Jest unit: `fulfillment.errors.spec.ts` (database code → API answer).
- `test:db`:
  - new `scenario-06-ready-list.db-spec.ts`;
  - new `fulfillment-rules.db-spec.ts`: each refusal, the two indexes, the CHECK, insert-only
    picking records, the narrowed discrepancy grant, nothing written to stock, a cross-store id;
  - `append-only.db-spec.ts` extended with `picking_records`;
  - `support/operations.ts`: `startPreparation` wired; `takeOverPreparation` and `recordPick`
    added.
- API e2e as `orderflow_api`:
  - new `fulfillment.e2e-spec.ts`: each route, 403 with a denial row, the 409 codes, the 400
    short pick without a reason;
  - `scenario-12-tenant-isolation.e2e-spec.ts` extended to the new routes.
- Playwright: `e2e/ready-list-picking.spec.ts`.

**Target Platform**: Linux containers behind Nginx and Cloudflare. Preparers use the admin on a
phone in the warehouse.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-001: start in under 10 seconds from the list, a pick in under 5 seconds.
- Each action is one transaction holding one order row lock. No inventory row is locked.
- The ready list is paged at 25 (`ORDER_LIST_PAGE_SIZE`) and uses the
  `(store_id, order_id, created_at)` history index for the "ready since" time.

**Constraints**:

- History rows hold codes, quantities, and user ids only; the shortage reason lives on the
  discrepancy case (data-model.md § History rows).
- `reason` is already scrubbed before Sentry (week 7).
- Every answer is `Cache-Control: no-store`.

**Scale/Scope**:

- 5 user stories and 27 functional requirements.
- 5 new routes; the order detail changes.
- 1 migration and 4 functions (3 public, 1 internal).
- 2 new admin pages and the order detail extended.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Order and line status, the preparer, and the short/picked verdict are decided in the functions. The screen offers actions from `preparationActions` but decides nothing | Pass |
| I. One transaction + history | Start, takeover, and pick each run in one function inside the caller's single transaction and write their history rows there. "Picking exceptions" (constitution I) are covered: the short pick, the hold, and the case commit together | Pass |
| II. `store_id` + FK + index | No new table. `picking_records` and `stock_discrepancies` carry `store_id` with composite FKs since week 1 | Pass |
| II. Scoped; slug not authorization | Routes take the store from `@Member()`. Functions run under RLS and take no store argument. A foreign order or line is not found | Pass |
| II. RLS | `SECURITY INVOKER`; existing policies apply. No `BYPASSRLS`, no `SECURITY DEFINER` | Pass |
| II. Disabled member | `ActiveMemberGuard` on every route | Pass |
| III. Inventory integrity | No function writes `inventory`, `inventory_reservations`, or `stock_movements`. A shortage does not adjust stock (BR-06) and keeps the reservation (BR-05) | Pass |
| IV. Append-only | Picking records become insert-only; history stays insert-only. Discrepancy cases can change only their resolution columns (week 9) | Pass |
| V. Scenarios | Scenario 6 gets its database test this week. 12 is extended. Races and indexes are tested on a real PostgreSQL | Pass |
| VI. Narrow scope | No named batch, no assignment queue, no un-start. Review, packing, and resolution stay in week 9. The short-pick hold arriving now is decision E-19 | Pass |
| VII. Privacy | The reason stays on the case, already scrubbed. No history row carries free text from the preparer | Pass |
| VII. Locale | Arabic RTL default, English LTR. Text in the feature's `messages.ts` | Pass |
| Stack | Locked stack only | Pass |
| No empty folders | `modules/fulfillment` and `features/admin/fulfillment` arrive with their code, in the week AGENTS.md names | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Four design points were tested
against the principles:

- **E-19 moves the hold and the case into week 8.** It departs from the §18 split, so it is in
  plan.md §24 as the constitution requires.
- **No stale check on start, takeover, or pick (R4).** Constitution I is unaffected: each action
  is still one locked transaction, and the state checks refuse a repeat. Spec US4 scenario 5
  asks that two takeovers both apply, which a stale check would refuse.
- **`fulfillment` calls functions that write `orders` and `order_items`.** AGENTS.md forbids a
  module reaching another module's tables. The functions are the database's transitions (plan.md
  §6, E-17), not the module's queries; the module's TypeScript reads `orders` only through
  `OrderRegisterService` (R2).
- **An open case survives the order's cancellation (R10).** The shelf is still wrong after the
  order ends, so the case waits for week 9's resolution. BR-03 is kept: cancellation still
  releases the held line's reservation.

## Project Structure

### Documentation (this feature)

```text
specs/008-ready-list-picking/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R15: functions, module, locking, no stale check, indexes, grants, history, ready since, cancellation, actions, timeline, errors, tests, frontend
├── data-model.md        # the migration; what each action writes; history rows; transitions
├── quickstart.md        # validation guide
├── contracts/
│   ├── database.md      # function signatures, steps, refusal codes
│   ├── http-api.md      # five routes, detail changes
│   └── shared.md        # pick schema, ReadyOrderRow, PreparationView, preparationActions, timeline events
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── fulfillment.ts (+ .test.ts)               # recordPickSchema, ReadyOrderRow, PreparationView, PickingView, DiscrepancyView
├── orders.ts                                 # OrderDetail.preparation; timeline events
├── status/preparation.ts (+ .test.ts)        # preparationActions, linePickable
├── status/index.ts                           # + preparation
└── index.ts                                  # + fulfillment

apps/backend/
├── prisma/migrations/…_ready_list_picking/   # indexes, CHECK, grants, 4 functions
├── src/app.module.ts                         # + FulfillmentModule
├── src/modules/orders/
│   ├── orders.module.ts                      # exports OrderRegisterService
│   └── order-register.service.ts             # readyList; detail.preparation; timeline: takeover, picks, hold
├── src/modules/fulfillment/
│   ├── fulfillment.module.ts
│   ├── fulfillment.admin.controller.ts       # /api/admin/fulfillment: ready list, preparation view, start, takeover, pick
│   ├── fulfillment.service.ts                # withTenant, SELECT fn(...), preparation view from its own tables
│   └── fulfillment.errors.ts (+ .spec.ts)    # database code → ApiError
└── test/
    ├── fulfillment.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts   # + new routes
    └── db/
        ├── support/operations.ts                  # startPreparation wired; takeOverPreparation, recordPick
        ├── scenario-06-ready-list.db-spec.ts
        ├── fulfillment-rules.db-spec.ts
        └── append-only.db-spec.ts                 # + picking_records

apps/frontend/src/
├── app/admin-routes.tsx                      # fulfillment, fulfillment/orders/:id (lazy); nav item for fulfillment.pick
└── features/admin/
    ├── fulfillment/
    │   ├── api.ts                            # useReadyList, usePreparation, useStartPreparation, useTakeOver, useRecordPick
    │   ├── messages.ts                       # ar / en
    │   ├── ready-list-page.tsx (+ .test.tsx)
    │   ├── preparation-page.tsx (+ .test.tsx)
    │   └── components/
    │       ├── preparation-header.tsx
    │       └── pick-line-form.tsx (+ .test.tsx)
    └── orders/
        ├── messages.ts                       # new timeline events, preparer
        ├── order-detail-page.tsx             # preparer, link to the preparation page
        └── components/order-timeline.tsx     # new events

e2e/
└── ready-list-picking.spec.ts
```

**Structure Decision**: this follows the modular-monolith layout in `apps/backend/AGENTS.md` and
`apps/frontend/AGENTS.md`, which name `fulfillment` as the week-8 module and feature.

- **Backend**: `fulfillment` owns picking records and discrepancy cases and the three
  transitions. It reads orders through the exported `OrderRegisterService` (R2).
- **Frontend**: `features/admin/fulfillment` does not import from `features/admin/orders`. The
  order detail links to the preparation page by route only. The badge component moves from
  `features/admin/orders/components/` to `components/` (R15).

## Complexity Tracking

No constitution violation needs justification. The points below are choices to revisit.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| A new `fulfillment` module (R2) | AGENTS.md names it for week 8, and weeks 9–10 add review, packing, and discrepancy resolution there | Growing `orders` further puts three weeks of fulfillment behind one controller |
| `OrdersModule` exports `OrderRegisterService` (R2) | AGENTS.md: a module reaches another through its exported service | Reading `orders` from `fulfillment` breaks the module rule |
| Two partial unique indexes (R5, R6) | "Picked is final" and "one open case per line" hold under any concurrency | A check inside the function alone loses to two concurrent requests outside the order lock |
