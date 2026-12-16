# Quickstart: Validate the Week 1 Data Model

How to prove this feature works on a fresh clone. What each check covers is in
[spec.md](./spec.md). The rules it checks are in [data-model.md](./data-model.md) and
[contracts/](./contracts/).

## Prerequisites

- Node 24 and pnpm 10.12.1.
- Docker, with `pnpm db:up` running PostgreSQL 17 and Redis.
- `.env` copied from `.env.example`. `DATABASE_URL` points at the migration owner (`orderflow`).

## 1. Apply the migrations to the dev database

```bash
pnpm install
pnpm db:migrate        # prisma migrate dev: applies the week-1 migrations
```

**Expected**: six migrations are applied (`data_model`, then `record_rules`, `inventory_rules`,
`order_number`, `app_role`, and `tenant_rules`), and
`pnpm --filter @orderflow/api db:drift` exits 0 (no drift between the migrated database and
the schema).

## 2. Shared rules (no database)

```bash
pnpm --filter @orderflow/shared test
```

**Expected**: the transition tests cover all 49 order, 16 line, and 9 shipment pairs (SC-003).
The badge and label tests cover every row of plan.md §6.5 and §6.6.

## 3. Prisma enums match the shared values

```bash
pnpm --filter @orderflow/api test
```

**Expected**: the enum-parity spec passes, so every Prisma enum equals its shared value set.

## 4. Database tests

```bash
pnpm test:db
```

This recreates the `orderflow_test` database, deploys the migrations, and runs
`apps/backend/test/db/*.db-spec.ts`.

**Expected**:

| Spec file | Result |
|---|---|
| `record-rules.db-spec.ts` | passes: money, quantity, and shape CHECKs (FR-025, FR-026) |
| `inventory-integrity.db-spec.ts` | passes: impossible balances and a second active reservation are rejected (User Story 1) |
| `scenario-13-order-number.db-spec.ts` | passes: 1,000 concurrent allocations give 1,000 distinct consecutive numbers; Cairo month boundary; the five-digit sequence (User Story 2) |
| `status-values.db-spec.ts` | passes: an out-of-set value is rejected for every enum column (User Story 3) |
| `append-only.db-spec.ts` | passes: as `orderflow_app`, UPDATE and DELETE are refused where data-model.md says so (User Story 4) |
| `tenant-links.db-spec.ts` | passes: cross-store links are rejected, per-store uniqueness holds, and a new store gets one default warehouse (User Story 5) |
| `scenario-02-…`, `-03-…`, `-04-…`, `-05-…` | skipped, titles end `(due week 7)` |
| `scenario-08-…`, `-09-…` | skipped, titles end `(due week 10)` |

The run exits 0 (SC-005).

## 5. Full gate

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm test:db && pnpm test:e2e
```

**Expected**: everything passes locally. The CI job runs the same steps, with
`prisma migrate deploy` and `db:drift` before `test:db`.

## Manual spot check (optional)

```bash
docker compose exec postgres psql -U orderflow -d orderflow
```

```sql
INSERT INTO stores (name, slug, store_code) VALUES ('Run X', 'runx', 'RUNX') RETURNING id;
SELECT allocate_order_number('<id>', '2026-12-31 23:30+00');  -- RUNX-2701-0001 (Cairo is UTC+2)
SELECT count(*) FROM warehouses WHERE store_id = '<id>' AND is_default;  -- 1
```

The rows stay in the dev database, because stores cannot be deleted by design. Use a
throwaway slug.
