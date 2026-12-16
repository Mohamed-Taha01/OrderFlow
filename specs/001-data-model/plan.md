# Implementation Plan: Data Model and Status Foundation

**Branch**: `001-data-model` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-data-model/spec.md`

## Summary

Week 1 of plan.md §18: freeze the plan.md §14 schema, the order, line, and shipment status
rules, and the monthly order-number counter. The database itself guards stock, uniqueness,
same-store links, and the append-only trail, so later weeks inherit the guarantees rather than
re-implement them.

- **Prisma migration**: tables, enums, foreign keys, and unique indexes.
- **Hand-written SQL migrations, one per user story**: CHECK constraints, partial unique
  indexes, `allocate_order_number`, the default-warehouse trigger, the `orderflow_app` role, and
  its grants.
- **`packages/shared`**: the status value sets, the transition table, and the staff badge and
  customer label derivations.
- **New `test:db` suite**: runs against a fresh PostgreSQL database. It proves each constraint
  now, and it holds scenarios 2–5 and 8–9 as skipped contracts due in weeks 7 and 10.

## Technical Context

**Language/Version**: TypeScript 6 on Node 24.

**Primary Dependencies**:

- Prisma 7.10 (`prisma-client` generator, `@prisma/adapter-pg`).
- `pg` 8, used directly by the database tests.
- Zod 4, in the shared package.
- NestJS 12, unchanged this week.

**Storage**: PostgreSQL 17 (Docker Compose locally, a service container in CI).

**Testing**:

- Vitest for `packages/shared`.
- Jest for backend unit specs.
- A new Jest config, `test/jest-db.json`, for `*.db-spec.ts` against a real PostgreSQL.

**Target Platform**: Linux server (Docker image). No browser-facing change this week.

**Project Type**: pnpm monorepo web application (`apps/backend`, `apps/frontend`,
`packages/shared`).

**Performance Goals**: The pilot runs 30–50 orders a day, so the volume is trivial. The one
real requirement is 1,000 concurrent order-number allocations with no duplicates (SC-002), and
the test suite finishes in under a minute locally.

**Constraints**:

- Every rule from constitution III and IV is enforced in the database.
- No migration drift between `schema.prisma` and the migration history.
- No RLS, login role, endpoint, or screen this week.

**Scale/Scope**: 22 tables, 20 enums, 1 SQL function, 2 triggers, 1 role, about 30 CHECK and
unique rules, and 12 database spec files (6 passing, 6 skipped).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Status |
|---|---|---|
| I. Server-authoritative operations | No status or stock operation is built this week. The transition table is shared so the server can check it. Money arithmetic is guarded by CHECKs (`line_total`, `total`, deposit ≤ total) | Pass |
| II. Tenant isolation | Every operational table has `store_id`, a FK, and an index, checked by a catalog test in `tenant-links`. Composite same-store FKs (research R2). RLS is in week 2 per plan.md §18 and is recorded in the spec's Assumptions. No API exists yet, so there is nothing to scope or reject | Pass, with RLS scheduled for week 2 |
| III. Inventory integrity in the database | CHECK `physical >= reserved` and `reserved >= 0`. Partial unique index for one `Active` reservation per line. Locked counter row via `allocate_order_number`, with no `MAX()+1` | Pass |
| IV. Append-only audit trail (1.0.1) | `orderflow_app` gets no UPDATE or DELETE on the four append-only tables and no DELETE on orders. Reservations move one way, once, enforced by a trigger, and each change writes a `Reservation` history row. Keys, store code, and order number cannot be updated. Line snapshots are columns | Pass |
| V. Scenarios are the contract | Scenarios 2–5 and 8–9 are written as skipped, executable blocks naming weeks 7 and 10. Constraint tests run against a real PostgreSQL | Pass |
| VI. Narrow scope | No out-of-MVP entity (no batches, no in-transit status, no payment gateway). Only the §14 entities | Pass |
| VII. Privacy, locale, phone | E.164 shape CHECK. The `+20` rule stays in the shared Zod schema. No logging of phones or addresses is added | Pass |
| Technology constraints | Prisma migrations, with SQL in the same migration set for what Prisma cannot express. Jest and Vitest. No new runtime dependency | Pass |

**Post-design re-check (after Phase 1)**: Still passes.

- The grant table and the composite FKs in data-model.md add no layer.
- The one new script, `test:db`, is the one AGENTS.md anticipates.
- The shared status module follows the "Shared contract" section of apps/backend/AGENTS.md.

## Project Structure

### Documentation (this feature)

```text
specs/001-data-model/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1–R10
├── data-model.md        # Phase 1: tables, enums, constraints, grants, transitions
├── quickstart.md        # Phase 1: validation run
├── contracts/
│   ├── database.md      # roles, allocate_order_number, trigger, error codes
│   └── shared-status.md # @orderflow/shared status exports
├── checklists/
│   └── requirements.md  # spec quality checklist
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
packages/shared/src/
├── index.ts                         # + status exports
└── status/
    ├── values.ts                    # value sets, types, Zod enums
    ├── transitions.ts               # transition tables + canTransition
    ├── display.ts                   # staffBadge, customerLabel
    ├── transitions.test.ts
    └── display.test.ts

apps/backend/
├── package.json                     # + test:db script
├── prisma/
│   ├── schema.prisma                # all §14 models and enums
│   └── migrations/
│       ├── <ts>_data_model/migration.sql         # generated by Prisma
│       ├── <ts>_record_rules/migration.sql       # hand-written: money and shape CHECKs
│       ├── <ts>_inventory_rules/migration.sql    # US1: stock CHECKs, one active reservation
│       ├── <ts>_order_number/migration.sql       # US2: allocate_order_number
│       ├── <ts>_app_role/migration.sql           # US4: orderflow_app and grants
│       └── <ts>_tenant_rules/migration.sql       # US5: shape CHECKs, trigger, partial indexes
├── src/infrastructure/prisma/
│   └── enum-parity.spec.ts          # Prisma enums == shared value sets
└── test/
    ├── jest-db.json
    └── db/
        ├── support/
        │   ├── global-setup.ts      # recreate orderflow_test, migrate deploy
        │   ├── db.ts                # pool, inTransaction (rollback), asApp (SET LOCAL ROLE)
        │   ├── factories.ts         # store, user, product/variant/inventory, order + lines
        │   └── operations.ts        # week 7/10 actions; throw until implemented
        ├── record-rules.db-spec.ts
        ├── inventory-integrity.db-spec.ts
        ├── status-values.db-spec.ts
        ├── append-only.db-spec.ts
        ├── tenant-links.db-spec.ts
        ├── scenario-13-order-number.db-spec.ts
        ├── scenario-02-confirmation-reservation.db-spec.ts   # skip, due week 7
        ├── scenario-03-deposit.db-spec.ts                    # skip, due week 7
        ├── scenario-04-last-unit-race.db-spec.ts             # skip, due week 7
        ├── scenario-05-cancellation-before-handover.db-spec.ts  # skip, due week 7
        ├── scenario-08-partial-shipment.db-spec.ts           # skip, due week 10
        └── scenario-09-handover-then-cancel.db-spec.ts       # skip, due week 10

package.json                         # + root test:db
.env.example                         # + optional TEST_DATABASE_URL
.github/workflows/ci.yml             # + prisma migrate deploy, pnpm test:db
```

**Structure Decision**: The existing monorepo layout is kept as is.

- Nothing goes under `apps/backend/src/modules/`. No business module exists until its week
  (AGENTS.md: no empty module ahead of its feature), and `PrismaService` already exposes the
  generated client.
- The frontend is untouched.
- Database tests live in `apps/backend/test/db/`, named after the scenario as AGENTS.md
  requires.

## Complexity Tracking

No constitution violations to justify. Two choices are worth recording for review:

| Choice | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Composite `(store_id, x_id)` foreign keys on every child table | FR-003: a record cannot link to another store's record | A plain `x_id` FK accepts a cross-store link, and RLS (week 2) filters reads but does not validate links |
| Hand-written migrations beside the Prisma one, one per user story | Prisma cannot express CHECK, partial unique indexes, functions, triggers, roles, or grants. One per story lets each story land and be tested alone | Editing the generated migration by hand works too, but separate files keep the generated part regenerable and each rule set easy to review |
