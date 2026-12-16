# OrderFlow Constitution

`plan.md` is the execution source of truth for product behavior. This constitution holds the
engineering rules every spec, plan, task list, and implementation must obey. When a spec conflicts
with `plan.md`, `plan.md` wins until a decision is appended to it.

## Core Principles

### I. Server-Authoritative Operations (NON-NEGOTIABLE)

- Order status, line status, shipment status, inventory, reservations, deposits, collection, and
  prices MUST be decided on the server. The browser is never the source of truth.
- Confirmation, deposit receipt, reservation, cancellation, adjustment, picking exceptions,
  partial shipment, and courier handover MUST each run in one database transaction and write a
  status-history row.
- Prices and totals MUST be calculated on the server. The storefront never accepts a
  customer-entered price.

Rationale: oversells and wrong stock come from rules enforced only in the UI (plan.md §16, §22).

### II. Tenant Isolation From Day One

- Every operational table MUST carry `store_id`, with a foreign key and an index.
- Every query MUST be scoped by the caller's store membership. The subdomain slug resolves the
  store but is never an authorization mechanism.
- PostgreSQL Row Level Security MUST be enabled on operational tables as a second defense.
- A disabled member MUST be rejected on every API request, not only at login.

Rationale: the pilot runs one store, but any merchant can register (plan.md §5.1, BR-11,
scenario 12).

### III. Inventory Integrity Lives in the Database

- `physical_quantity >= reserved_quantity` and `reserved_quantity >= 0` MUST be database
  constraints.
- Reservation happens once per line, when confirmation (and any requested deposit) is complete.
  One `Active` reservation per order line MUST be enforced by a unique index.
- Physical quantity decreases only at courier handover. Cancellation, failed delivery, and
  picking discrepancies MUST NOT change stock automatically.
- Order numbers MUST come from a locked per-store monthly counter row. `MAX(...) + 1` is
  forbidden.

Rationale: concurrent confirmations on the last unit must not oversell (plan.md §9, scenario 4).

### IV. Append-Only Audit Trail

- Stock movements, status history, contact attempts, and permission denials are append-only.
  Ordinary database roles MUST NOT update or delete them.
- A reservation row MUST change at most once, one way, from `Active` to `Released` or
  `Consumed`, and the database MUST enforce that. Its quantity and links never change, it is
  never deleted, and every reservation change MUST write an append-only status-history row.
- Orders, order numbers, and cancelled records are never deleted or reused.
- Order lines store snapshots of name, SKU, size, color, and price.

Rationale: the merchant needs to explain every stock and status change (BR-10, BR-17).

### V. Acceptance Scenarios Are the Contract

- The scenarios in plan.md §17 are the acceptance tests. Each feature names the scenarios it
  closes, and its critical path MUST be covered by an automated test.
- Database rules (constraints, transactions, races) MUST be tested against a real PostgreSQL
  instance, not mocks.
- Contract tests for unfinished scenarios MAY exist ahead of the code, but they MUST be marked
  pending so CI stays green, and they MUST pass in the week plan.md assigns.
- A visually finished screen is not a finished feature. The Definition of Done in plan.md §21
  applies to every feature.

Rationale: correctness of stock and status is the product (plan.md §17, §21).

### VI. Narrow Scope

- plan.md §5.2 (out of the MVP) is binding. A spec MUST NOT add a payment gateway, courier or
  messaging integration, customer accounts, returns workflow, named batches, or an in-transit
  status.
- Finish the order cycle before isolated features. Prefer the simplest design that satisfies
  the scenario; extra layers need a written reason in the plan's complexity section.

Rationale: one developer at 3–4 hours per day (plan.md §19).

### VII. Privacy, Locale, and Phone Form

- Phone numbers, addresses, and auth headers MUST NOT reach Sentry or logs. Scrubbing lives in
  `packages/shared`.
- Phones are stored in E.164 form and normalized with the shared Zod schema on both API and
  forms. The pilot accepts `+20` only.
- The storefront is Arabic RTL by default and English LTR, with no hardcoded direction.
  User-facing storefront errors are in Arabic.
- Secrets live in environment variables and never ship to the browser.

Rationale: plan.md §11.1, §16 Practices.

## Technology Constraints

The stack is locked (plan.md §16). A spec or plan MUST NOT replace any part of it without an
appended decision in plan.md.

- **Monorepo**: pnpm workspaces. `apps/frontend`, `apps/backend`, `packages/shared`. Node 24.
- **Frontend**: React, TypeScript strict, Vite, React Router, TanStack Query, Zustand,
  React Hook Form, Zod, Tailwind, shadcn/ui. Vitest and React Testing Library.
- **Backend**: NestJS, TypeScript, PostgreSQL through Prisma, Redis, BullMQ, Socket.IO. Jest.
  Zod validation through Standard Schema. Routes under the `api` prefix.
- **Database changes**: Prisma migrations. Constraints, partial indexes, RLS policies, and
  transition functions that Prisma cannot express go in SQL inside the same migration.
- **End to end**: Playwright for the plan.md §17 flows.
- **Deployment**: Docker images, Nginx, Cloudflare TLS, GitHub Actions, Sentry.

## Development Workflow

- Work follows the Spec Kit cycle: `/speckit-specify` → `/speckit-clarify` when the spec has
  open questions → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` →
  `/speckit-implement`.
- One feature per branch. A feature maps to a week or a slice of the plan.md §18 week plan.
- Before merge, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm test:e2e` MUST pass
  locally and in CI.
- Unfinished work moves to the next week in the open. It is not hidden by starting another
  feature.

## Governance

- This constitution overrides other engineering practices in the repository. plan.md overrides
  it on product behavior.
- Amendments go through `/speckit-constitution`, state the reason, and bump the version:
  MAJOR for a removed or redefined principle, MINOR for a new principle or section, PATCH for
  wording.
- Every `/speckit-plan` MUST pass the Constitution Check gate. A violation is either fixed or
  justified in the plan's complexity tracking table.
- Every review checks tenant isolation, transaction boundaries, and the audit trail for the
  changed code.

**Version**: 1.0.1 | **Ratified**: 2026-12-16 | **Last Amended**: 2026-12-16
