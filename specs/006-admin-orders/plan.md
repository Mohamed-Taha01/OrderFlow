# Implementation Plan: Admin Orders Register and Manual Orders

**Branch**: `006-admin-orders` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-admin-orders/spec.md`

## Summary

Staff get one register of the store's orders, whatever the source. They can search it by number,
phone, or SKU, filter it by status, source, and date, and open an order to see its lines,
snapshots, money state, and timeline. A member with `orders.create_manual` types in orders from
WhatsApp, Instagram, Facebook, a call, or elsewhere:

- An incomplete order is saved as `Draft` with its missing items and a number.
- A complete order is saved as `AwaitingConfirmation`.
- Until confirmation, staff may correct the customer, the address, and the lines, on storefront
  orders too.
- A member with `customers.read` can look up a phone.
- Nothing is reserved.

The week-5 `orders` module grows (research.md R1):

- **Controllers**: an admin controller (`/api/admin/orders`: list, detail, quote, create, edit)
  and a customers controller (`/api/admin/customers/lookup`).
- **`order-register.service.ts`** holds the reads.
- **`manual-orders.service.ts`** holds the writes. They run in one `withTenant` transaction:
  - lock the order;
  - check its status and `updatedAt`;
  - price through `StorefrontService.cartVariants`;
  - write the order, lines, and customer;
  - write history rows (R2, R6, R7, R10).
- **`order-writing.ts`** holds the creation steps that storefront and staff orders now share
  (R8, R9).
- **`manual-order-rules.ts`** holds completeness, repricing, the edit diff, and the history rows,
  as pure functions in `packages/shared` and the module.

One migration adds three CHECKs on `missing_fields` and two triggers that freeze customer, address,
and line columns once an order is past `AwaitingConfirmation` (R3, R5). No table and no column is
added.

## Technical Context

**Language/Version**: TypeScript 6, Node 24

**Primary Dependencies**:

- Backend: NestJS 12, Prisma 7.10, Zod 4 through Standard Schema.
- Frontend: React 19, React Router, TanStack Query 5, React Hook Form, Zod, Tailwind, and
  shadcn/ui.
- **No new dependency.**

**Storage**: PostgreSQL 17.

- One migration, `orders_draft_rules`, with three CHECK constraints and two triggers. No new grant
  is needed.
- Writes go to `orders`, `order_items`, `customers`, `order_status_history`, and `order_counters`.
- Redis is not used.

**Testing**:

- Vitest:
  - shared: `orders.test.ts`;
  - frontend: orders list, detail, and form pages.
- Jest unit: `manual-order-rules.spec.ts`.
- `test:db`:
  - `order-draft-rules.db-spec.ts`;
  - `scenario-11-edit-around-confirmation.db-spec.ts`, with its week-7 step pending.
- API e2e against the real database as `orderflow_api`:
  - `admin-orders.e2e-spec.ts`;
  - scenarios 1, 12, and 13, extended.
- Playwright:
  - `e2e/manual-order-draft.spec.ts`;
  - `scenario-01-storefront-order.spec.ts`, extended (R15).

**Target Platform**: Linux containers behind Nginx and Cloudflare. The admin runs on desktop and
on a moderator's phone.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-001: a two-line manual order is entered in under 2 minutes.
- The list is one indexed query a page, at hundreds of orders a month.
- Create and edit are one transaction each, with fewer than 40 statements at 50 lines, holding the
  order row lock (and the counter lock on create).

**Constraints**:

- Money travels as two-decimal strings and is summed in piastres.
- No history row carries a name, phone, or address value (R10).
- Phone and address are scrubbed before Sentry (R14).
- Every answer is `Cache-Control: no-store`.

**Scale/Scope**:

- 7 user stories and 43 functional requirements.
- 6 endpoints, plus one extended.
- 1 migration.
- 3 admin screens: list, detail, and form (new and edit).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Unit prices, line totals, subtotal, fee, total, balance due, status, and missing fields are set by the API. The form shows the quote's figures. A manual price is a staff input with a mandatory reason, kept beside the catalog price (plan.md §7.1) | Pass |
| I. One transaction + history | Create: customer, number, order, lines, and creation row commit together. Edit: lock, check, write, and history rows commit together. Draft → `AwaitingConfirmation` writes its status row in the same transaction | Pass |
| II. `store_id` + FK + index | No new table or column. The triggers read the parent order by `(store_id, id)` | Pass |
| II. Scoped; the slug is not authorization | Admin routes take the store from `@Member()`. Every query runs in `withTenant`. Foreign ids answer 404 like unknown ones. Composite FKs reject cross-store lines and customers in the database | Pass |
| II. RLS | Unchanged policies cover every table. Scenario 12 is extended to every new route | Pass |
| II. Disabled member | `ActiveMemberGuard` on every route, as since week 2 | Pass |
| III. Inventory integrity | No write to `inventory`, `inventory_reservations`, or `stock_movements`. Numbers come from `allocate_order_number` | Pass |
| IV. Append-only, snapshots | History is insert-only. A removed line becomes `Cancelled` and is never deleted. Snapshots of name, SKU, size, and color never change after a line is added. Orders and numbers are never deleted | Pass |
| V. Scenarios | Scenario 1 closes with the admin half. Scenario 11 runs on a real database for this week's part, and the week-7 step is pending with its due week. Scenarios 12 and 13 are extended | Pass |
| VI. Narrow scope | No confirmation, deposit, cancellation, reservation, customers screen, export, or integration. No new dependency | Pass |
| VII. Privacy | The new bodies reuse scrubbed field names, and `customerphone` is added. History holds no personal values | Pass |
| VII. Phone | The shared `egyptianPhoneSchema` in the form, the lookup, the list search, and the API | Pass |
| VII. Locale | Arabic RTL default, English LTR. Text is in `messages.ts` keyed by the shared status, source, badge, and missing-field keys. Phone, number, and SKU are `dir="ltr"` content | Pass |
| Stack | Locked stack only | Pass |
| No empty folders | `features/admin/orders` and the new backend files arrive with their code. No `customers` module | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Four design points were tested
against the principles:

- **`AwaitingConfirmation` never returns to `Draft` (R4).** The spec first allowed removing the
  last line to do that. `ORDER_TRANSITIONS` and plan.md §6.1 are forward-only, so the spec was
  aligned: that removal is refused, and dropping the order is a week-7 cancellation.
- **The freeze after `Ready` is also a trigger (R5).** BR-07 holds even if a later week's code
  forgets the service check. It covers only customer, address, and line-content columns, so weeks
  7–10 keep their status, review, packing, and deposit writes.
- **Raising a quantity (E-16)** goes beyond plan.md §7.1's wording. It is appended to plan.md §24
  as the constitution requires.
- **Two transitions before confirmation run in the service (R2).** Completing a draft and removing
  a line are transitions, which plan.md §6 places in database functions. Decision E-17 is appended
  to plan.md §24: they run in the service transaction, before any reservation, guarded by the CHECKs
  and triggers. Week 7's transitions stay database functions.
- **Reusing `checkout_key` for manual orders (R9)** keeps one idempotency mechanism with no
  migration. E-15's rule that keyless orders are unaffected still holds.

## Project Structure

### Documentation (this feature)

```text
specs/006-admin-orders/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R15: layout, transaction, drafts, lines, freeze, stale edits, pricing, customer, double create, history, search, permissions, frontend, privacy, tests
├── data-model.md        # the migration; what create and edit write; validation; read models
├── quickstart.md        # validation guide
├── contracts/
│   ├── http-api.md      # list, detail, quote, create, edit, lookup, variant picker
│   └── shared.md        # orders.ts, VariantPick, scrub
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── orders.ts (+ .test.ts)                         # schemas, limits, missingFields, OrderRow/OrderDetail/TimelineEntry, CustomerLookup
├── catalog.ts                                     # VariantPick + unitPrice, available; search forSale
├── scrub.ts (+ .test.ts)                          # + customerphone
└── index.ts                                       # + orders

apps/backend/
├── prisma/migrations/…_orders_draft_rules/        # 3 CHECKs, 2 triggers
├── src/modules/
│   ├── catalog/
│   │   ├── catalog.schemas.ts                     # variant search + forSale
│   │   └── products.service.ts                    # searchVariants: forSale filter, unitPrice, available; variantPhotos for the detail
│   └── orders/
│       ├── orders.module.ts                       # + admin controllers and services
│       ├── orders.admin.controller.ts             # /api/admin/orders
│       ├── customers.admin.controller.ts          # /api/admin/customers/lookup
│       ├── order-register.service.ts              # list (search, filters, badge), detail (timeline), lookup
│       ├── manual-orders.service.ts               # quote, create, edit
│       ├── order-writing.ts                       # attachCustomer, allocateNumber, lineRows, history rows (shared with the storefront)
│       ├── manual-order-rules.ts (+ .spec.ts)     # completeness, repricing, merge, edit diff, history rows, last-line rule
│       ├── orders.service.ts                      # storefront, now through order-writing.ts
│       └── orders.errors.ts                       # + orderNotFound, lineNotFound, orderLocked, orderStale, orderIncomplete, lastLine
└── test/
    ├── admin-orders.e2e-spec.ts
    ├── scenario-01-storefront-order.e2e-spec.ts    # + admin list and detail
    ├── scenario-12-tenant-isolation.e2e-spec.ts    # + admin order routes
    ├── scenario-13-phone-and-order-number.e2e-spec.ts # + manual orders
    ├── support/admin-orders.ts                     # body builders
    └── db/
        ├── order-draft-rules.db-spec.ts
        └── scenario-11-edit-around-confirmation.db-spec.ts

apps/frontend/src/
├── app/admin-routes.tsx                           # + /orders, /orders/new, /orders/:id, /orders/:id/edit; nav item
├── components/governorate-select.tsx              # moved from features/storefront/checkout/components
└── features/admin/orders/
    ├── api.ts                                     # useOrders, useOrder, useOrderQuote, useCreateOrder, useEditOrder, useCustomerLookup, useVariantOptions
    ├── messages.ts                                # ar / en: list, detail, form, badges, sources, statuses, missing items, timeline, errors
    ├── orders-page.tsx (+ .test.tsx)
    ├── order-detail-page.tsx (+ .test.tsx)
    ├── order-form-page.tsx (+ .test.tsx)          # new and edit
    └── components/
        ├── order-filters.tsx                      # search + status/source/date, kept in the URL
        ├── order-badge.tsx
        ├── order-lines-editor.tsx                 # quantities, manual price + reason, remove
        ├── variant-picker.tsx
        ├── customer-lookup.tsx
        ├── order-totals.tsx
        └── order-timeline.tsx

e2e/
├── manual-order-draft.spec.ts
└── scenario-01-storefront-order.spec.ts           # + open the order in admin
```

**Structure Decision**: this follows the modular-monolith layout in `apps/backend/AGENTS.md` and
`apps/frontend/AGENTS.md`.

- **Backend**: `orders` gains its admin controllers. The admin and public controllers stay apart,
  so no guard can be left off. The catalog is reached through its exported services, and no
  module reads another's tables.
- **Frontend**: one `orders` feature under `admin`. The governorate select moves to
  `src/components`, because the storefront checkout and the admin form both use it.

## Complexity Tracking

No constitution violation needs justification. The points below are choices to revisit.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Triggers freezing customer, address, and line columns after `AwaitingConfirmation` (R5) | BR-07 and scenario 11 must hold whatever later code does, and `test:db` then tests the database | A service-only check can be forgotten by week 7–10 code. Column grants cannot depend on status |
| Two services in `orders` (register and manual orders) plus `order-writing.ts` (R1) | Storefront and staff creation write the same rows one way. Reads and writes stay in files of one job each | One service file would pass 700 lines. A repository layer is forbidden by AGENTS.md |
| Creation, edits, draft completion, and line removal in a service transaction, not SQL functions (R2, E-17) | Pricing and completeness stay in one TypeScript definition shared with the storefront and the form | PL/pgSQL would duplicate pricing. **Revisit in week 7**, when confirmation and reservation arrive as database functions |
