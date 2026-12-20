# Implementation Plan: Daily Dashboard and Store Settings

**Branch**: `011-daily-dashboard` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/011-daily-dashboard/spec.md`

## Summary

Weeks 5–10 built the whole order cycle. This week turns it into a daily routine. Store identity
moves to week 12 (spec Clarifications).

- **Dashboard** (every active member): the admin opens on seven counters for the member's store.
  - The six order counters are named **queues**. The count and the order list's new `queue`
    filter use one backend predicate per queue (R1), so a counter always equals the list it opens.
  - The low-stock counter counts variants at or below the threshold, with the storefront's rule.
    It opens a new variant-level low-stock list (R3).
  - All seven come from one transaction in a new `dashboard` module that reads through the
    exported services of `orders`, `inventory`, and `stores` (R4).
  - The screen refreshes on focus and every minute (R11).
- **Settings** (`settings.manage`): `GET` and `PATCH /api/admin/settings` in `stores` for the flat
  shipping fee, the low-stock threshold, and the different-reviewer switch (R6).
  - The settings form validates with one shared schema (R8).
  - Checkout's existing `fee_changed` refusal and the week-9 review check need no change (R9,
    R10); tests prove them through the new route.
  - One small migration caps the threshold at 1000.

## Technical Context

**Language/Version**: TypeScript 6, Node 24. SQL on PostgreSQL 17.

**Primary Dependencies**:

- Backend: NestJS 12, Prisma 7.10, Zod 4 through Standard Schema.
- Frontend: React 19, React Router, TanStack Query 5, React Hook Form, Zod, Tailwind, and
  shadcn/ui (existing components; `switch` added through the shadcn CLI if it is not there yet).
- **No new dependency.**

**Storage**: PostgreSQL 17.

- One hand-written migration, `store_settings_limits`, with one CHECK.
- No new table, column, index, function, or grant.
- Writes: `stores` (three columns), plus `permission_denials` through the existing guard.
- Redis is not used.

**Testing**:

- Vitest:
  - shared: `queue` on the list query, `storeSettingsUpdateSchema`, `lowStockQuerySchema`;
  - frontend: dashboard page, settings page, low-stock page, the queue chip on the orders page,
    and the nav items by permission.
- Jest unit: `order-queues.spec.ts` (each queue name maps to a predicate; nothing missing).
- `test:db`:
  - `record-rules.db-spec.ts` gains the threshold maximum;
  - scenario 10 stays green unchanged.
- API e2e as `orderflow_api`:
  - `dashboard.e2e-spec.ts`, `settings.e2e-spec.ts`;
  - `scenario-12-tenant-isolation.e2e-spec.ts` extended.
- Playwright: `e2e/daily-dashboard.spec.ts`.

**Target Platform**: Linux containers behind Nginx and Cloudflare. The owner opens the admin on a
phone or a desktop each morning.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-002: counters in under 2 s at 10,000 orders and 2,000 variants.
- One transaction, three statements: the settings row, one `COUNT … FILTER` over the open orders
  through `orders (store_id, order_status, created_at)`, and one low-stock count.

**Constraints**:

- The dashboard holds counters only: no charts or money (FR-008).
- The store comes from the session only (FR-016).
- Every answer is `Cache-Control: no-store`.

**Scale/Scope**:

- 5 user stories and 19 functional requirements.
- 4 new routes and 1 changed route (`queue` on the order list).
- 1 migration.
- 3 new pages (dashboard, settings, low stock). The orders page gains a chip; the nav gains one
  item.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Counts, availability, and the low rule are computed on the server. The fee is stored on the store and copied onto orders by the existing server code. The browser shows numbers and sends settings, nothing more | Pass |
| I. One transaction + history | No status, stock, or reservation change this week. A settings save is one `UPDATE` in `withTenant`. It is not a transition, so there is no history row (spec Assumptions) | Pass |
| II. `store_id` + FK + index | No new table | Pass |
| II. Scoped; slug not authorization | Store from `@Member()` on all four routes; no id or slug in a request; every query filters `store_id` | Pass |
| II. RLS | `withTenant`; `stores_update` limits writes to `app_store_id()`; counts read RLS-protected tables | Pass |
| II. Disabled member | `ActiveMemberGuard` on every admin route | Pass |
| III. Inventory integrity | Reads only. Available = physical − reserved, as everywhere | Pass |
| IV. Append-only | Denials are written by the existing guard. No append-only table is touched otherwise | Pass |
| V. Scenarios | Scenario 10 is exercised through the new route (API e2e) and the screen (Playwright). Scenario 12 is extended. Constraint tests run on a real PostgreSQL | Pass |
| VI. Narrow scope | No charts, reports, alerts, or exports. Identity moved to week 12 in the open (plan.md §18) | Pass |
| VII. Privacy | Counts and settings carry no personal data | Pass |
| VII. Locale | Arabic and English in each feature's `messages.ts`; logical classes only | Pass |
| Stack | Locked stack only | Pass |
| No empty folders | `modules/dashboard`, `features/admin/dashboard`, and `features/admin/settings` arrive with their feature | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Three design points were tested
against the principles and AGENTS.md:

- **The dashboard reads no table of its own.** It calls `queueCounts` and `lowStockCount`, which
  take the caller's `tx` and so share one snapshot. This follows the module rule.
- **The queue SQL lives once, in `orders`.** The shared package holds only the names. A
  browser-side rule would be a second source of truth for what a counter means.
- **Settings sit in `stores`,** which owns the table. There is no new module.

## Project Structure

### Documentation (this feature)

```text
specs/011-daily-dashboard/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R15
├── data-model.md        # migration, settings, queues, low-stock rule
├── quickstart.md        # validation guide
├── contracts/
│   ├── http-api.md      # new and changed routes
│   └── shared.md        # schemas and views
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── orders.ts (+ .test.ts)                    # ORDER_QUEUES, OrderQueue, queue on orderListQuerySchema
├── dashboard.ts                              # DashboardView
├── inventory.ts (+ .test.ts)                 # lowStockQuerySchema, LowStockRow
├── store.ts (+ .test.ts)                     # storeSettingsUpdateSchema, StoreSettings, LOW_STOCK_THRESHOLD_MAX
└── index.ts

apps/backend/
├── prisma/migrations/…_store_settings_limits/
├── src/app.module.ts                         # + DashboardModule
├── src/modules/dashboard/
│   ├── dashboard.module.ts
│   ├── dashboard.admin.controller.ts         # GET /api/admin/dashboard
│   └── dashboard.service.ts
├── src/modules/orders/
│   ├── order-queues.ts (+ .spec.ts)          # queuePredicate, the open statuses
│   └── order-register.service.ts             # queue filter in list; queueCounts(tx, storeId)
├── src/modules/inventory/
│   ├── stock.admin.controller.ts             # GET /api/admin/stock/low
│   └── inventory.service.ts                  # lowStock(member, page), lowStockCount(tx, storeId, threshold)
├── src/modules/stores/
│   ├── settings.admin.controller.ts          # GET, PATCH /api/admin/settings
│   ├── stores.service.ts                     # settings, updateSettings
│   └── stores.module.ts
└── test/
    ├── dashboard.e2e-spec.ts
    ├── settings.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts
    └── db/record-rules.db-spec.ts            # threshold maximum

apps/frontend/src/
├── app/admin-routes.tsx                      # index → dashboard; settings; stock/low; nav
├── components/store-address-card.tsx         # moved from stores/store-home-page.tsx
├── features/admin/
│   ├── dashboard/
│   │   ├── api.ts                            # useDashboard (60 s, focus)
│   │   ├── messages.ts
│   │   └── dashboard-page.tsx (+ .test.tsx)
│   ├── settings/
│   │   ├── api.ts                            # useSettings, useUpdateSettings
│   │   ├── messages.ts
│   │   └── settings-page.tsx (+ .test.tsx)
│   ├── orders/
│   │   ├── orders-page.tsx (+ .test.tsx)     # ?queue= chip
│   │   └── messages.ts                       # queue labels
│   ├── products/
│   │   ├── api.ts                            # useLowStock
│   │   ├── messages.ts
│   │   └── low-stock-page.tsx (+ .test.tsx)
│   └── stores/store-home-page.tsx            # removed
└── lib/messages.ts                           # nav: dashboard

e2e/
└── daily-dashboard.spec.ts
```

**Structure Decision**: the new `dashboard` module owns no table. It reads through
`OrderRegisterService`, `InventoryService`, and `StoresService`, which `orders`, `inventory`, and
`stores` already export. The queue rule stays in `orders` beside the list it filters. The
settings routes join `stores`. On the frontend, the dashboard and settings are new features. The
queue labels used by both the dashboard and the orders chip live in each feature's own
`messages.ts`; the names themselves come from `@orderflow/shared`. The address card moves to
`components/`, so no feature imports another.

## Complexity Tracking

No constitution violation needs justification. The points below are choices to revisit.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Named order queues with one backend predicate (R1) | SC-001: counter and list must agree by construction | Status and badge filters cannot express "awaiting deposit" or "on hold" without rebuilding the rule in the browser |
| Variant-level low-stock list (R3) | The counter counts variants; the product list counts products | A product filter shows a different number from the counter |
| `dashboard` module with no table (R4) | AGENTS.md names it; the module rule forbids reading other modules' tables | Counting inside `orders` would pull inventory into it |
