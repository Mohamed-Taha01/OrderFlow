# Research: Data Model and Status Foundation

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-12-16

Each decision below closes an unknown from the plan's Technical Context. Items marked
**verified** were tried against the local PostgreSQL 17 with Prisma 7.10.1 during planning.

## R1. Constraints Prisma cannot express, and migration drift

**Decision**: Model tables, enums, foreign keys, and plain unique indexes in `schema.prisma`.
Put CHECK constraints, partial unique indexes, triggers, functions, the application role, and
grants in hand-written SQL migrations, one per user story, created with
`prisma migrate dev --create-only`.

**Rationale**: Prisma 7.10 has no schema syntax for CHECK constraints or partial indexes.
**Verified**: a migration that adds `CREATE UNIQUE INDEX ... WHERE status = 'Active'` and a
`CHECK (qty > 0)` produces an empty `prisma migrate diff --from-migrations --to-schema`, so a
later `migrate dev` does not try to drop them.

**Alternatives considered**: triggers for every rule (slower, harder to read, and CHECK is the
native tool); application-only validation (rejected by constitution III).

## R2. Keeping links inside one store (FR-003)

**Decision**: Every store-scoped parent gets `@@unique([storeId, id])`. Every child links to it
with a composite foreign key `(store_id, parent_id) → parent(store_id, id)`, plus the plain
`store_id → stores(id)` key. All operational foreign keys use `ON DELETE RESTRICT`.

**Rationale**: The database itself rejects a line of store B on an order of store A, with no
trigger. **Verified**: Prisma accepts an optional relation over `[storeId, categoryId]` where
`storeId` is required and `categoryId` is optional; PostgreSQL's default `MATCH SIMPLE` skips
the check when `categoryId` is null, which is the wanted behavior.

**Alternatives considered**: a trigger per table comparing `store_id` (more code, easy to miss
a table); trusting RLS alone (week 2, and RLS filters reads rather than validating links).

## R3. Enforcing value sets (FR-015, FR-016)

**Decision**: Prisma enums, which become PostgreSQL enum types. Prisma enum names are
PascalCase and mapped to snake_case type names with `@@map`. Values are the exact strings from
plan.md (`AwaitingConfirmation`, `HandedOver`, ...).

**Rationale**: The database rejects unknown values with no extra CHECK. The generated client
exposes the same values, so a unit test can compare them with the shared package.

**Alternatives considered**: text plus CHECK (duplicates the list in SQL); lookup tables
(joins for no gain).

Status history keeps `old_status` and `new_status` as text, because one table records order,
line, shipment, deposit, and collection changes. The writing operation validates them.

## R4. Order number allocation (FR-012 to FR-014)

**Decision**: A SQL function `allocate_order_number(p_store_id uuid, p_at timestamptz)` in the
constraints migration:

1. Reads the store's `store_code` and `timezone`.
2. Computes `year_month` as `to_char(p_at AT TIME ZONE timezone, 'YYYYMM')`.
3. Runs `INSERT INTO order_counters ... ON CONFLICT (store_id, year_month) DO UPDATE SET
   last_value = order_counters.last_value + 1 RETURNING last_value`. The upsert takes the row
   lock, so concurrent callers queue on it.
4. Formats `code-YYMM-seq`, zero-padding to 4 digits only when the sequence is shorter. `lpad`
   is not used alone, because `lpad('10000', 4, '0')` truncates to `1000`.

The caller runs it inside the order insert transaction (week 5). If that transaction rolls
back, the counter increment rolls back too, so no gap appears from a failed insert.

**Rationale**: A locked counter row as required by constitution III, with no `MAX()+1`. A
function keeps the format in one place and is testable with plain SQL.

**Alternatives considered**: a PostgreSQL sequence per store and month (sequences ignore
rollback, so gaps; one object per store-month); allocating in TypeScript with
`SELECT ... FOR UPDATE` (two round trips and the same lock, with the format split from the
counter).

The store's `timezone` column (default `Africa/Cairo`) is used instead of a hardcoded zone, so
a GCC store later needs no function change.

## R5. Application role and append-only records (FR-020 to FR-022)

**Decision**: The constraints migration creates a `NOLOGIN` role `orderflow_app` when it is
missing, and grants it:

- `SELECT, INSERT, UPDATE` on ordinary tables, no `DELETE`.
- `SELECT, INSERT` only on `stock_movements`, `order_status_history`, `contact_attempts`, and
  `permission_denials`.
- `SELECT, INSERT, UPDATE (status, released_at)` only on `inventory_reservations`, plus a
  `BEFORE UPDATE` trigger that allows only `Active` to `Released` or `Consumed`, once
  (constitution 1.0.1, principle IV).
- UPDATE always as a column list without `id`, `store_id`, `stores.store_code`, and
  `orders.order_number`, so keys and public numbers never change.
- `DELETE` only on the catalog tables where deletion is allowed (category, product, variant,
  product image, and the inventory row of a deleted variant). A member is disabled, never
  deleted. Foreign keys with `RESTRICT` still block deleting a variant that order lines
  reference (FR-024).
- `EXECUTE` on `allocate_order_number`.

The migration owner stays the table owner. Tests check permissions by running
`SET LOCAL ROLE orderflow_app` inside a transaction.

**Rationale**: Grants are the native mechanism for "ordinary roles cannot update or delete"
(constitution IV) and cost nothing at runtime. A `NOLOGIN` group role keeps passwords out of
migrations.

**Deferred to week 2**: a login user that is a member of `orderflow_app`, the switch of the
API's `DATABASE_URL` to that user, and the RLS policies. They are needed together: RLS is
meaningless while the API connects as the owner.

**Risk**: a managed production database may not let the migration owner `CREATE ROLE`. The
migration only creates the role when it is missing, so an operator can create it in advance.

**Alternatives considered**: `BEFORE UPDATE OR DELETE` triggers that raise (they would also
block the owner during data repair, and they duplicate what grants do); RLS policies with no
UPDATE policy (week 2, and harder to read).

## R6. Database test harness

**Decision**:

- `test/jest-db.json` with `testRegex: "\\.db-spec\\.ts$"`, `maxWorkers: 1` across files, and
  a `globalSetup` that drops and recreates the `orderflow_test` database, then runs
  `prisma migrate deploy` against it.
- The test URL is `TEST_DATABASE_URL`, defaulting to `DATABASE_URL` with the database name
  replaced by `orderflow_test`. The dev database is never touched.
- Tests talk to PostgreSQL with `pg` (already a dependency), not the Prisma client, so each
  constraint is tested without application code (SC-001).
- Most tests run inside a transaction that is rolled back. Concurrency tests open separate
  connections, commit, and isolate themselves by creating their own store.
- Script `test:db` in `apps/backend`, root script `test:db`, and a CI step after `pnpm test`.

**Rationale**: AGENTS.md asks for a real PostgreSQL, a `test/db/` folder, and a separate
config added with the first test. A fresh database per run keeps results repeatable even
though append-only tables cannot be cleaned.

**Alternatives considered**: running against the dev database (append-only rows pile up and
tests become order-dependent); Testcontainers (an extra dependency while Docker Compose and the
CI service already provide PostgreSQL).

## R7. Pending acceptance scenarios (FR-027)

**Decision**: Each of scenarios 2, 3, 4, 5, 8, and 9 is a full `describe.skip` block named
`Scenario NN: <title> (due week W)`. Setup and assertions are written now against the database
state: balances, reservation rows, statuses, and history rows. The action steps call functions
in `test/db/support/operations.ts` (`confirmOrder`, `markDepositReceived`, `cancelOrder`,
`createShipment`, `handOver`, `setShipmentStatus`). Today each throws
`not implemented until week W`.

When week 7 or 10 lands, the operation helpers are wired to the real code and `.skip` is
removed. The expectations do not change.

**Rationale**: `it.todo` holds only a title, so nothing would hold the expectations until the
due week. A skipped block still typechecks, so a schema change that breaks a scenario is caught
now.

**Alternatives considered**: `it.todo` per step (no executable contract); calling future
database functions by guessed names (fixes an interface weeks early).

## R8. Where the status rules live (FR-017 to FR-019)

**Decision**: `packages/shared/src/status/`:

- `values.ts`: the value sets as `as const` arrays, with types and Zod enums.
- `transitions.ts`: `canTransition(kind, from, to)`, plus the tables themselves.
- `display.ts`: `staffBadge(snapshot)` and `customerLabel(snapshot)`, which return keys and not
  text. Arabic and English text stays in each frontend feature's `messages.ts`.

A backend unit spec compares the generated Prisma enums with the shared value sets, so the two
cannot drift.

**Rationale**: AGENTS.md puts status enums in `packages/shared`, and the frontend needs the
badge and label. Pure functions with Vitest tests need no database.

**Alternatives considered**: `order-status.ts` inside a backend `orders` module (that module
arrives in week 6, and the frontend cannot import it); generating the shared enums from Prisma
(a build step for 13 short lists).

## R9. Money and quantities

**Decision**: `Decimal(12, 2)` for money (`numeric(12,2)`), `Int` for quantities, `timestamptz(3)`
for times, and `uuid` primary keys generated by the database (`gen_random_uuid()`). CHECK
constraints:

- Money is not negative.
- Line, reservation, and shipment-item quantities are greater than zero.
- `line_total = unit_price * quantity`.
- `total = subtotal + shipping_fee`.
- A requested deposit is greater than zero and not greater than `total`.
- `payment_method` is `CodWithDeposit` exactly when a deposit is requested.

**Rationale**: Exact decimals for EGP, and the arithmetic the server must always get right is
guarded in the database as a second line.

**Alternatives considered**: integer piastres (clearer arithmetic, but every display and input
converts, and plan.md speaks in pounds).

## R10. Small invariants

- **Default warehouse**: an `AFTER INSERT` trigger on `stores` inserts the default warehouse,
  and a partial unique index allows one `is_default` row per store. Every store gets exactly
  one, whoever creates it.
- **One owner**: a partial unique index on `store_memberships(store_id) WHERE is_owner` caps it
  at one. "At least one" is guaranteed by the store-creation transaction in week 2.
- **Store code**: `CHECK (store_code ~ '^[A-Z]{4}$')`. Slug: lowercase letters, digits, and
  hyphens, `CHECK (slug ~ '^[a-z0-9](-?[a-z0-9])*$')`.
- **Phone**: `CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')`, the E.164 shape. The pilot's `+20`
  rule stays in the shared Zod schema, so a GCC code needs no migration.
- **Draft missing fields**: `orders.missing_fields text[]`, empty when the order is not
  `Draft`.
