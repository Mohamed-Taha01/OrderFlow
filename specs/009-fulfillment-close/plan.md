# Implementation Plan: Fulfillment Close (Hold, Discrepancy, Review, Packing, Edit Block)

**Branch**: `009-fulfillment-close` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/009-fulfillment-close/spec.md`

## Summary

Week 8 left orders `InFulfillment` with picked lines and held lines that have an open
discrepancy case. This week closes preparation:

- **Resolve a held line** (`inventory.resolve_discrepancy`), with one decision per case (E-20):
  - return it to work;
  - adjust stock (also `inventory.adjust`; refused below reserved), which returns it to work;
  - record the customer's agreement to a partial shipment, which keeps the line held and reserved;
  - cancel it (also `orders.cancel`), which releases its reservation, and cancels the order when
    it was the last line.
- **Review** each picked line (`fulfillment.review`). The only result is "passed". When the store
  requires a different reviewer, the current preparer is refused.
- **Pack** each reviewed line (`fulfillment.pack`).
- **Edit block after `Ready`**: already enforced by week 6 in the database, the API, and the
  screen. This week adds the tests for `InFulfillment`.

Each action is a PL/pgSQL function run as `orderflow_app` under RLS, locking the order through
week 7's `order_for_action`: six public functions and two internal ones (research.md R1, R2). The
database guards the rules:

- CHECKs on review, packing, and resolution;
- triggers that make a resolution and a review or packing write-once;
- the week-1 CHECK that refuses an adjustment below reserved.

One nullable column holds the partial-shipment agreement note.

The `fulfillment` module gains six routes. `@RequirePermission` becomes variadic (all keys), and
a new `@RequireAnyPermission` opens the preparation view to reviewers, packers, and resolvers
(R4). The preparation page gains review, pack, and resolve actions per line. Scenarios 7 and 10
get their tests; scenario 11 extends to `InFulfillment`.

## Technical Context

**Language/Version**: TypeScript 6, Node 24. PL/pgSQL on PostgreSQL 17.

**Primary Dependencies**:

- Backend: NestJS 12, Prisma 7.10, Zod 4 through Standard Schema.
- Frontend: React 19, React Router, TanStack Query 5, React Hook Form, Zod, Tailwind, and
  shadcn/ui (existing components only).
- **No new dependency.**

**Storage**: PostgreSQL 17.

- Two migrations:
  - `discrepancy_resolution_note`: Prisma, one nullable column;
  - `fulfillment_close`: hand-written, with 3 CHECKs, 2 triggers, 1 column grant, 6 public and
    2 internal functions.
- Writes go to `order_items`, `stock_discrepancies`, `stock_movements` (adjust only),
  `inventory_reservations` (cancel only), `orders`, and `order_status_history`.
- Redis is not used.

**Testing**:

- Vitest:
  - shared: the three schemas, `lineActions`;
  - frontend: preparation page line states, the resolve panel, review and pack buttons, the
    detail notice on `InFulfillment`.
- Jest unit:
  - `fulfillment.errors.spec.ts`: the new codes;
  - `permission.guard.spec.ts`: all-of and any-of keys, one denial row.
- `test:db`:
  - new `scenario-07-stock-discrepancy.db-spec.ts`, `scenario-10-review.db-spec.ts`, and
    `fulfillment-close-rules.db-spec.ts`;
  - `scenario-11-edit-around-confirmation.db-spec.ts` extended to `InFulfillment`;
  - `operations.ts`: `reviewAndPackLine` wired; new `resolveHeldLine`.
- API e2e as `orderflow_api`:
  - `fulfillment.e2e-spec.ts` extended: six routes, 403 with denial rows (scenario 10's
    permission half), the 409 codes;
  - `scenario-12-tenant-isolation.e2e-spec.ts` extended.
- Playwright: `e2e/fulfillment-close.spec.ts`.

**Target Platform**: Linux containers behind Nginx and Cloudflare. Staff use the admin on a phone
in the warehouse.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-001: a resolution in under 30 seconds from the screen; a review or pack in under 5 seconds.
- Each action is one transaction with one order row lock, plus at most one `inventory` row lock
  (adjust, cancel).

**Constraints**:

- History rows hold codes, quantities, user ids, and the cancel reason (as week 7). The
  adjustment reason stays on its movement, and the agreement note on its case.
- Reasons and notes are already scrubbed before Sentry (week 7).
- Every answer is `Cache-Control: no-store`.

**Scale/Scope**:

- 5 user stories and 32 functional requirements.
- 6 new routes; 2 changed (the preparation view and the guard placement).
- 2 migrations and 8 functions.
- The preparation page and the order detail extended; no new page.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Line status, review, packing, case resolution, adjustment, and release are decided in the functions. `lineActions` only hides buttons | Pass |
| I. One transaction + history | Each resolution, review, and packing is one function in one transaction, writing its history rows there. Adjustment, partial shipment, and line cancellation are the constitution's "adjustment, picking exceptions, partial shipment, cancellation" | Pass |
| II. `store_id` + FK + index | No new table. The new column is on a store-scoped table | Pass |
| II. Scoped; slug not authorization | Store from `@Member()`; functions take no store argument; a foreign line is not found | Pass |
| II. RLS | `SECURITY INVOKER`; existing policies. No `BYPASSRLS`, no `SECURITY DEFINER` | Pass |
| II. Disabled member | `ActiveMemberGuard` on every route | Pass |
| III. Inventory integrity | Physical changes only through an `Adjustment` movement, guarded by the week-1 CHECK `physical ≥ reserved`. A reservation is released once, through the week-7 trigger and one-way rule. No automatic adjustment (BR-06) | Pass |
| IV. Append-only | History and movements stay insert-only. A resolved case and a review or packing are write-once by trigger. Case facts stay ungranted for update (week 8) | Pass |
| V. Scenarios | 7 and 10 get tests this week; 11 is extended; 12 is extended; races are tested on a real PostgreSQL | Pass |
| VI. Narrow scope | No returns workflow, no shipment (week 10), no reviewer-setting screen (week 11). Partial shipment only records agreement | Pass |
| VII. Privacy | Free text stays on the case, movement, and cancel history, as week 7, all scrubbed | Pass |
| VII. Locale | Arabic RTL default, English LTR; text in `features/admin/fulfillment/messages.ts` | Pass |
| Stack | Locked stack only | Pass |
| No empty folders | No new folder except the test and migration files | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Four design points were tested
against the principles:

- **A case outlives its order's cancellation** (week 8 R10, spec FR-009 amended). On a cancelled
  order, only "adjusted" and "line cancelled" close it, and neither touches the line.
  Constitution III is unaffected: the reservation was released by the cancellation.
- **`cancel_held_line` delegates the last line to week 7's `cancel_order_steps`.** One
  whole-order path keeps the disposition rule and the stock lock order of the week-7 deadlock fix.
- **`fulfillment` reads stock through `InventoryService.balancesIn`.** This follows AGENTS.md: a
  module reaches another through its exported service.
- **The guard learns two keys.** The second permission for adjust and cancel is fixed per route,
  so the guard checks it before any transaction. Only the disposition's `orders.deposit` depends
  on the body and stays in the service, as week 7.

## Project Structure

### Documentation (this feature)

```text
specs/009-fulfillment-close/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R15
├── data-model.md        # migrations; what each action writes; history rows; transitions
├── quickstart.md        # validation guide
├── contracts/
│   ├── database.md      # function steps and refusal codes
│   ├── http-api.md      # six routes, changed routes, detail changes
│   └── shared.md        # schemas, views, lineActions, timeline events
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── fulfillment.ts (+ .test.ts)               # 3 schemas; DiscrepancyView, PreparationLineView, PreparationView, outcomes
├── orders.ts                                 # OrderLineView.reviewed/packed; timeline events
├── status/values.ts                          # DISCREPANCY_STATUSES, DISCREPANCY_RESOLUTIONS
└── status/preparation.ts (+ .test.ts)        # lineActions (replaces linePickable)

apps/backend/
├── prisma/schema.prisma                      # StockDiscrepancy.resolutionNote
├── prisma/migrations/…_discrepancy_resolution_note/
├── prisma/migrations/…_fulfillment_close/    # CHECKs, triggers, grant, 8 functions
├── src/common/auth/
│   ├── require-permission.decorator.ts       # variadic; + RequireAnyPermission
│   └── permission.guard.ts (+ .spec.ts)      # all-of / any-of
├── src/modules/inventory/
│   └── inventory.service.ts                  # balancesIn(tx, storeId, variantIds)
├── src/modules/orders/
│   └── order-register.service.ts             # lines reviewed/packed; timeline events
├── src/modules/fulfillment/
│   ├── fulfillment.module.ts                 # imports InventoryModule
│   ├── fulfillment.admin.controller.ts       # 6 routes; keys per handler
│   ├── fulfillment.service.ts                # review, pack, return, adjust, partial, cancel; view grows
│   └── fulfillment.errors.ts (+ .spec.ts)    # new codes
└── test/
    ├── fulfillment.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts
    └── db/
        ├── support/operations.ts             # reviewAndPackLine wired; resolveHeldLine
        ├── scenario-07-stock-discrepancy.db-spec.ts
        ├── scenario-10-review.db-spec.ts
        ├── scenario-11-edit-around-confirmation.db-spec.ts   # + InFulfillment
        └── fulfillment-close-rules.db-spec.ts

apps/frontend/src/
├── app/admin-routes.tsx                      # preparation route open to the four keys
└── features/admin/
    ├── fulfillment/
    │   ├── api.ts                            # useReviewLine, usePackLine, useReturnLine, useAdjustLine, useAgreePartial, useCancelLine
    │   ├── messages.ts                       # ar / en
    │   ├── preparation-page.tsx (+ .test.tsx)
    │   └── components/
    │       ├── line-progress.tsx             # review and pack state and buttons
    │       └── resolve-line-panel.tsx (+ .test.tsx)
    └── orders/
        ├── messages.ts                       # new timeline events
        ├── order-detail-page.tsx (+ .test.tsx)   # link for the four keys; notice tested on InFulfillment
        └── components/order-timeline.tsx

e2e/
└── fulfillment-close.spec.ts
```

**Structure Decision**: this extends the week-8 `fulfillment` module and feature. Nothing moves
between modules. `fulfillment` reaches stock through the exported `InventoryService` and orders
through the exported `OrderRegisterService`. The frontend feature imports from neither the orders
nor the catalog feature.

## Complexity Tracking

No constitution violation needs justification. The points below are choices to revisit.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Variadic `@RequirePermission` and `@RequireAnyPermission` (R4) | Adjust and cancel need two boxes; reviewers and packers must read the preparation view without `fulfillment.pick` | A second check in the service duplicates the guard's denial logging per route |
| `stock_discrepancies.resolution_note` (R6) | The partial-shipment agreement belongs on the case it closes | The history `reason` would make the case view read history |
| Write-once triggers on review, packing, and resolution (R5, R6) | Constitution IV: these are evidence | Column grants cannot express "set once"; the functions alone do not stop a direct `UPDATE` |
