---

description: "Task list for the week 1 data model and status foundation"
---

# Tasks: Data Model and Status Foundation

**Input**: Design documents from `/specs/001-data-model/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-027 to FR-029 and constitution V make database tests part of the
feature. Within each story, write the test first and watch it fail before the migration or
module makes it pass.

**Organization**: Tasks are grouped by user story, so each story can be implemented and
tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US6 from spec.md)

## Path and command conventions

- **Paths**: Backend paths start at `apps/backend/` and shared paths at `packages/shared/`.
- **Hand-written migrations**:
  - Create each one with
    `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name <name>`, write
    its SQL, then apply it with `pnpm db:migrate`.
  - Each story's database rules go in their own migration, so a story can land without
    another.
  - `<ts>` below is the timestamp prefix Prisma generates.
- **Citations**: `data-model.md Entity.field` refers to the canonical rule in
  [data-model.md](./data-model.md). Read the rule there rather than restating it.
- **Constraint names**: Name constraints so the error tables in
  [contracts/database.md](./contracts/database.md) hold:
  - a CHECK is `<table>_<rule>_check`
  - a partial unique index is `<table>_<rule>_uq`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: The database test runner and the scripts that call it.

- [X] T001 Add the database test config in apps/backend/test/jest-db.json:
  - `testRegex` `\.db-spec\.ts$`
  - `rootDir` `..`
  - `maxWorkers` 1
  - `testTimeout` 30000
  - `globalSetup` `<rootDir>/test/db/support/global-setup.ts`
  - the `ts-jest` transform and `.js` moduleNameMapper copied from apps/backend/test/jest-e2e.json
- [X] T002 Add `test:db` (with a `pretest:db` that runs `prisma generate`) to apps/backend/package.json, mirroring the `test:e2e` script but pointing at `./test/jest-db.json`
- [X] T003 [P] Add a root `test:db` script running `pnpm --filter @orderflow/api test:db` in package.json
- [X] T004 [P] Document an optional, commented-out `TEST_DATABASE_URL` in .env.example. The default is `DATABASE_URL` with the database name `orderflow_test` (research.md R6)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Every table, enum, foreign key, and plain unique index from data-model.md, plus
the test harness. Each story adds its rules on top.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Schema (one file, so sequential)

- [X] T005 Declare the 20 enums with their `@@map` type names in apps/backend/prisma/schema.prisma, per data-model.md § Enums (including `Reservation` in `HistorySubject`)
- [X] T006 Add the models for `users` and `stores` in apps/backend/prisma/schema.prisma. Map every model to its snake_case table (`@@map`) and every field to its snake_case column (`@map`). Cite these fields:
  - `data-model.md users.email`, `users.auth_ref` (unique)
  - `data-model.md stores.name`
  - `data-model.md stores.slug`, `stores.store_code` (unique, `@db.Char(4)`)
  - `data-model.md stores.default_language`, `stores.currency`, `stores.timezone`, `stores.shipping_fee`, `stores.low_stock_threshold`, `stores.require_different_reviewer`, `stores.status` (defaults and types)
- [X] T007 Add the `store_memberships` model in apps/backend/prisma/schema.prisma. Cite `data-model.md store_memberships.user_id`, `store_memberships.is_owner`, `store_memberships.status`, and `store_memberships.permissions`, with UNIQUE `(store_id, user_id)`
- [X] T008 Add the catalog and inventory models in apps/backend/prisma/schema.prisma: `categories`, `products`, `product_variants`, `product_images`, `warehouses`, `inventory`, and `stock_movements`.
  - Give each linkable parent `@@unique([storeId, id])`.
  - Write every same-store link as a composite relation `fields: [storeId, xId], references: [storeId, id], onDelete: Restrict` (research.md R2).
  - Give every model whose unique keys do not start with `storeId` an `@@index([storeId])`, per data-model.md § Conventions (Store scope). Prisma does not index foreign keys on its own.
  - Cite `data-model.md products.category_id` (optional same-store link), `categories.status`, `products.status`, `product_variants.product_id` (same-store link), `product_images.product_id` (same-store link), `stock_movements.variant_id` (same-store link), `product_variants.sku` (UNIQUE `(store_id, sku)`), `product_variants.price_override`, `product_variants.status`, `product_images.color`, `warehouses.is_default`, `inventory.variant_id`, `inventory.warehouse_id` (UNIQUE `(store_id, variant_id, warehouse_id)`), `stock_movements.movement_type`, and `stock_movements.created_by`.
- [X] T009 Add the customer and order models in apps/backend/prisma/schema.prisma: `customers`, `orders`, `order_items`, `order_counters`, and `inventory_reservations`. Use `@db.Decimal(12, 2)` for money and `@db.Timestamptz(3)` for times. Add `@@index([storeId])` where no unique key starts with `storeId` (data-model.md § Conventions). Cite:
  - `data-model.md customers.phone_e164` (UNIQUE `(store_id, phone_e164)`)
  - `data-model.md orders.order_number` (UNIQUE `(store_id, order_number)`), `orders.customer_id` (optional same-store link), `orders.source`, `orders.order_status`, `orders.missing_fields`, `orders.payment_method`, `orders.deposit_status`, `orders.deposit_disposition`, `orders.collection_status`
  - `data-model.md orders.deposit_received_by`, `orders.collected_by`, `orders.preparation_started_by`, `orders.created_by` (links to `users`)
  - `data-model.md order_items.order_id`, `order_items.variant_id`, `order_items.line_status`, `order_items.reviewed_by`, `order_items.packed_by`
  - `data-model.md order_items.product_name`, `order_items.sku`, `order_items.size`, `order_items.color` (snapshot columns)
  - `data-model.md order_counters.year_month` (`@db.Char(6)`, composite PK with `store_id`)
  - `data-model.md inventory_reservations.order_item_id`, `inventory_reservations.variant_id`, `inventory_reservations.status`
- [X] T010 Add the preparation, shipping, and audit models in apps/backend/prisma/schema.prisma: `contact_attempts`, `picking_records`, `stock_discrepancies`, `shipments`, `shipment_items`, `order_status_history`, and `permission_denials`. Cite:
  - `data-model.md contact_attempts.result`, `contact_attempts.order_id` (same-store link)
  - `data-model.md picking_records.status`, `picking_records.order_item_id` (same-store link)
  - `data-model.md stock_discrepancies.status`, `stock_discrepancies.resolution`, `stock_discrepancies.order_item_id`, `stock_discrepancies.variant_id` (same-store links)
  - `data-model.md shipments.status`, `shipments.cancellation_requested`, `shipments.order_id` (same-store link), `shipments.handed_over_by`
  - `data-model.md shipment_items.shipment_id`, `shipment_items.order_item_id` (UNIQUE `(shipment_id, order_item_id)`)
  - `data-model.md order_status_history.subject`, `order_status_history.field`, `order_status_history.order_id` (same-store link)
  - `data-model.md permission_denials.user_id`

  Add the indexes listed for `stock_movements`, `orders`, `contact_attempts`, and `order_status_history`, and `@@index([storeId])` on every model here whose unique keys do not start with `storeId` (data-model.md § Conventions).
- [X] T011 Run `pnpm --filter @orderflow/api exec prisma validate`. Then create and apply the generated migration with `pnpm --filter @orderflow/api exec prisma migrate dev --name data_model`, which writes apps/backend/prisma/migrations/<ts>_data_model/migration.sql. Confirm every PK uses `DEFAULT gen_random_uuid()`

### Test harness

- [X] T012 Implement apps/backend/test/db/support/global-setup.ts (research.md R6):
  1. Resolve `TEST_DATABASE_URL`, or derive it from `DATABASE_URL` with the database name `orderflow_test`.
  2. Drop and recreate that database through a `pg` client on the `postgres` maintenance database.
  3. Run `prisma migrate deploy` with `DATABASE_URL` set to the test URL.
  4. Export the URL through `process.env` for the workers.
- [X] T013 [P] Implement apps/backend/test/db/support/db.ts:
  - a shared `pg` Pool on the test URL
  - `inTransaction(fn)`, which runs `fn(client)` inside `BEGIN … ROLLBACK`
  - `asApp(client)`, which runs `SET LOCAL ROLE orderflow_app`
  - `expectPgError(promise, code, constraint?)`, which asserts SQLSTATE and constraint name
  - `closePool()` for `afterAll`
- [X] T014 [P] Implement apps/backend/test/db/support/factories.ts. Each factory takes a `pg` client and returns ids:
  - `createUser`
  - `createStore` (random unique slug and 4-letter code)
  - `createVariantWithStock(store, {physical})`
  - `createOrder(store, {status, lines: [{variant, quantity, unitPrice}]})`, which computes `line_total`, `subtotal`, and `total` so the record rules hold

  They insert with plain SQL and never use the Prisma client (SC-001).
- [X] T015 Add a `db:drift` script to apps/backend/package.json: `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`. It compares a migrated database with the schema and needs no shadow database, so schema drift exits non-zero (research.md R1). CI runs it in T044

### Record rules (FR-025, FR-026, cross-story money and shape checks)

- [X] T016 Write apps/backend/test/db/record-rules.db-spec.ts so that it fails first. It covers every rule in T017 with one rejected write and one accepted write each, expecting SQLSTATE `23514`
- [X] T017 Create the migration apps/backend/prisma/migrations/<ts>_record_rules/migration.sql with these CHECKs:
  - `data-model.md stores.name` (not empty), `stores.shipping_fee`, `stores.low_stock_threshold` (≥ 0), and `stores.default_language`
  - `data-model.md products.base_price`, `product_variants.price_override` (≥ 0)
  - `data-model.md stock_movements.quantity` (≠ 0)
  - `data-model.md orders.subtotal`, `orders.shipping_fee`, `orders.total`, `orders.balance_due` (≥ 0, and `total = subtotal + shipping_fee`)
  - `data-model.md orders.deposit_amount` (deposit rule, FR-026) and `orders.payment_method` (matches the deposit)
  - the non-Draft required snapshot rule on `data-model.md orders.customer_id`, `orders.customer_name`, `orders.customer_phone`, `orders.governorate`, `orders.area`, `orders.street`
  - `data-model.md order_items.catalog_unit_price`, `order_items.unit_price`, `order_items.price_override_reason`, `order_items.quantity`, `order_items.line_total`, `order_items.packed_at`
  - `data-model.md picking_records.expected_quantity`, `picking_records.picked_quantity`
  - `data-model.md stock_discrepancies.expected_quantity`, `stock_discrepancies.actual_quantity`, and the resolved-fields rule on `stock_discrepancies.resolution`
  - the agreement trio on `data-model.md shipments.customer_agreed_by`
  - `data-model.md shipment_items.quantity` (> 0)

**Checkpoint**: The schema is migrated with no drift, `pnpm test:db` runs, and `record-rules`
passes. User stories can now proceed in any order.

---

## Phase 3: User Story 1 - Stock balances cannot become impossible (Priority: P1) 🎯 MVP

**Goal**: The database refuses any balance where more is reserved than exists, any negative
reservation, and a second active reservation for a line (FR-009 to FR-011).

**Independent Test**: `pnpm test:db -- inventory-integrity` passes. Each impossible write is
rejected by a constraint, with no application code involved.

### Tests for User Story 1

- [X] T018 [US1] Write apps/backend/test/db/inventory-integrity.db-spec.ts covering spec.md US1 acceptance scenarios 1–5 and the "racing writes" edge case:
  - The race uses two pool clients that each `UPDATE inventory SET reserved_quantity = reserved_quantity + 1` on a 1/0 balance, and expects exactly one to fail with `23514`.
  - Available quantity is asserted as `physical_quantity - reserved_quantity` read in SQL.
  - **One-way reservations**: `Active` to `Released` or `Consumed` succeeds once. `Released` back to `Active`, `Released` to `Consumed`, and any change of `quantity`, `order_item_id`, or `variant_id` fail with `23514` and constraint `inventory_reservations_one_way` (constitution IV).
  - The test must fail before T019.

### Implementation for User Story 1

- [X] T019 [US1] Create the migration apps/backend/prisma/migrations/<ts>_inventory_rules/migration.sql with:
  - CHECKs on `data-model.md inventory.reserved_quantity` and `inventory.physical_quantity`, named `inventory_reserved_nonneg_check` and `inventory_physical_gte_reserved_check`
  - a CHECK on `data-model.md inventory_reservations.quantity` (> 0)
  - a CHECK on `data-model.md inventory_reservations.released_at` (set exactly when not `Active`)
  - the partial unique index `inventory_reservations_one_active_uq` on `data-model.md inventory_reservations.order_item_id` `WHERE status = 'Active'`
  - the `BEFORE UPDATE` trigger `inventory_reservations_one_way` on `data-model.md inventory_reservations.status`, per contracts/database.md § Trigger `inventory_reservations_one_way`

  Apply it, and run T018 until it passes.

**Checkpoint**: User Story 1 is done. The stock ledger cannot hold an impossible state.

---

## Phase 4: User Story 2 - Unique public order numbers, never reused (Priority: P1)

**Goal**: `allocate_order_number` produces `CODE-YYMM-NNNN` from a locked monthly counter
(FR-012 to FR-014, [contracts/database.md](./contracts/database.md)).

**Independent Test**: `pnpm test:db -- scenario-13-order-number` passes, including 1,000
concurrent allocations (SC-002).

### Tests for User Story 2

- [X] T020 [US2] Write apps/backend/test/db/scenario-13-order-number.db-spec.ts covering spec.md US2 acceptance scenarios 1–6:
  - **First number**: the first number is `RUNX-2612-0001`.
  - **Concurrency**: run 1,000 concurrent calls with `Promise.all`, each on its own pool connection (pool max 20), and expect 1,000 distinct values with sequences `1..1000`.
  - **Month boundary**: `2026-01-31 23:30Z` maps to `2602`.
  - **Cancellation**: cancelling order `0042` does not stop the next allocation from returning `0043`.
  - **Per store**: two stores each start at `0001`.
  - **Five digits**: seed `order_counters.last_value = 9999`, and the next number is `-10000`.
  - **Unknown store**: expect `P0002`.
  - **Rollback**: an allocation in a rolled-back transaction does not consume a number.

  The test must fail before T021.

### Implementation for User Story 2

- [X] T021 [US2] Create the migration apps/backend/prisma/migrations/<ts>_order_number/migration.sql with:
  - a CHECK on `data-model.md order_counters.last_value` (≥ 0)
  - the function `allocate_order_number(p_store_id uuid, p_at timestamptz DEFAULT now())`, exactly as specified in contracts/database.md § Function and research.md R4:
    - upsert `ON CONFLICT (store_id, year_month) DO UPDATE ... RETURNING`
    - month in `stores.timezone`
    - pad to 4 only when shorter
    - `RAISE ... USING ERRCODE = 'P0002'` for an unknown store

  Apply it, and run T020 until it passes.

**Checkpoint**: User Stories 1 and 2 are done. Both P1 guarantees hold.

---

## Phase 5: User Story 3 - Statuses follow one agreed rule table (Priority: P2)

**Goal**: One shared definition of every value set, the transition tables, and the staff badge
and customer label derivations, matched by the database enums (FR-015 to FR-019).

**Independent Test**:

- `pnpm --filter @orderflow/shared test` passes, with all 74 status pairs covered (SC-003).
- `pnpm --filter @orderflow/api test` passes the enum-parity spec.
- `pnpm test:db -- status-values` passes.

### Tests for User Story 3

- [X] T022 [P] [US3] Write packages/shared/src/status/transitions.test.ts.
  - Build a table of every pair for order (7×7), line (4×4), and shipment (3×3), with the expected result taken from data-model.md § State transitions.
  - Assert `canTransition` for each pair, including `from === to` being `false`.
  - Add the named cases from spec.md US3 scenarios 1–4.
- [X] T023 [P] [US3] Write packages/shared/src/status/display.test.ts.
  - Cover every row of data-model.md § Derived displays for `staffBadge` and for `customerLabel`.
  - Cover the precedence cases: `partially_shipped` beats `preparing`; `on_hold` beats `partially_shipped`; a fully cancelled order gives `cancelled`; `OutForDelivery` with a `Failed` shipment gives the badge `delivery_failed` and the label `shipped`.
  - Cover spec.md US3 scenario 5.
- [X] T024 [P] [US3] Write apps/backend/src/infrastructure/prisma/enum-parity.spec.ts. Import the generated enums from `../../generated/prisma/enums` and the value sets from `@orderflow/shared`, then assert each of the 13 shared lists equals its Prisma enum's values in order (contracts/shared-status.md § Value sets)
- [X] T025 [P] [US3] Write apps/backend/test/db/status-values.db-spec.ts.
  - For every enum column in data-model.md (for example `orders.order_status`, `order_items.line_status`, `shipments.status`, `orders.deposit_status`, `orders.collection_status`, `inventory_reservations.status`, `orders.source`, `contact_attempts.result`, `stock_movements.movement_type`), insert or update with `'Bogus'` and expect `22P02` (spec.md US3 scenario 6).
  - Drive the columns from a table in the test, not one test per column.

### Implementation for User Story 3

- [X] T026 [P] [US3] Implement packages/shared/src/status/values.ts: the 13 `as const` value sets, their types, and Zod enum schemas, named as in contracts/shared-status.md § Value sets
- [X] T027 [US3] Implement packages/shared/src/status/transitions.ts: `ORDER_TRANSITIONS`, `LINE_TRANSITIONS`, `SHIPMENT_TRANSITIONS`, and the overloaded `canTransition`, per contracts/shared-status.md § Transitions. Depends on T026
- [X] T028 [US3] Implement packages/shared/src/status/display.ts: `OrderStatusSnapshot`, `StaffBadge`, `CustomerLabel`, `staffBadge`, and `customerLabel`, per contracts/shared-status.md § Derived displays. Depends on T026
- [X] T029 [US3] Export the status module from packages/shared/src/index.ts. Run `pnpm --filter @orderflow/shared build` and the tests T022–T025 until they pass

**Checkpoint**: User Story 3 is done. The backend and frontend can import one status
definition.

---

## Phase 6: User Story 4 - The audit trail cannot be rewritten (Priority: P2)

**Goal**: The application role cannot update or delete the audit records, cannot delete
orders, and changes reservations only by status (FR-020 to FR-024).

**Independent Test**: `pnpm test:db -- append-only` passes. Each refused statement fails with
`42501` under `SET LOCAL ROLE orderflow_app`.

### Tests for User Story 4

- [X] T030 [US4] Write apps/backend/test/db/append-only.db-spec.ts covering spec.md US4 scenarios 1–5:
  - **Refusals**: for each row of data-model.md § Application role grants, insert as `asApp`, then expect UPDATE and DELETE to give `42501` where the grant is missing.
  - **Reservations**: updating `inventory_reservations.status` and `released_at` succeeds; updating `quantity` fails with `42501`.
  - **Immutable keys**: as `asApp`, updating `stores.store_code`, `orders.order_number`, or any table's `id` or `store_id` fails with `42501`. Updating `stores.slug` succeeds.
  - **Variant with history**: deleting a variant referenced by an order line fails with `23503` (FR-024).
  - **Snapshots**: changing `products.name` and `product_variants.price_override` leaves `order_items.product_name` and `unit_price` unchanged.

  The test must fail before T031.

### Implementation for User Story 4

- [X] T031 [US4] Create the migration apps/backend/prisma/migrations/<ts>_app_role/migration.sql:
  1. `DO $$ … CREATE ROLE orderflow_app NOLOGIN … $$` when the role is missing.
  2. `GRANT USAGE ON SCHEMA public`.
  3. The exact table and column grants in data-model.md § Application role grants, including `UPDATE (status, released_at)` on `inventory_reservations`. UPDATE is granted as a column list that leaves out `id`, `store_id`, `data-model.md stores.store_code`, and `data-model.md orders.order_number`.
  4. `GRANT EXECUTE` on `allocate_order_number` when the function exists (`to_regprocedure`), so this story does not depend on US2.

  Apply it, and run T030 until it passes.
- [X] T032 [US4] If US2 lands after US4, add `GRANT EXECUTE ON FUNCTION allocate_order_number(uuid, timestamptz) TO orderflow_app` at the end of apps/backend/prisma/migrations/<ts>_order_number/migration.sql. Assert that grant in apps/backend/test/db/scenario-13-order-number.db-spec.ts by calling the function under `asApp`

**Checkpoint**: User Story 4 is done. The history the merchant relies on cannot be edited by
the application.

---

## Phase 7: User Story 5 - Every record belongs to exactly one store (Priority: P2)

**Goal**: Cross-store links are rejected, uniqueness is per store, and every store gets
exactly one default warehouse and at most one owner (FR-002 to FR-008).

**Independent Test**: `pnpm test:db -- tenant-links` passes, using two stores.

### Tests for User Story 5

- [X] T033 [US5] Write apps/backend/test/db/tenant-links.db-spec.ts covering spec.md US5 scenarios 1–4:
  - **Per-store uniqueness**: the same SKU, phone, or order number is accepted in two stores and rejected twice in one (`23505`).
  - **Cross-store links**: each of these links from store B to store A fails with `23503`: line → order, reservation → line, shipment → order, history → order, variant → product, and inventory → warehouse.
  - **New store**: it has exactly one default warehouse, and a second `is_default` row fails.
  - **Owner**: a second owner fails, and disabling the owner fails.
  - **Shapes**: a slug like `Run X` or a code like `RUNXX` or `runx` fails; a phone like `0101234` fails; an email with uppercase letters fails.
  - **Slug change**: changing the slug leaves `store_code` and existing order numbers unchanged.
  - **Store scope catalog check**: query `pg_constraint` and `pg_index` and assert that every table with a `store_id` column has a foreign key from `store_id` to `stores` and an index whose first column is `store_id` (constitution II, data-model.md § Conventions).

  The test must fail before T034.

### Implementation for User Story 5

- [X] T034 [US5] Create the migration apps/backend/prisma/migrations/<ts>_tenant_rules/migration.sql with:
  - CHECKs on `data-model.md stores.slug` and `stores.store_code`
  - a CHECK on `data-model.md users.email` (lowercase)
  - a CHECK on `data-model.md customers.phone_e164`
  - the partial unique index `warehouses_one_default_uq` on `data-model.md warehouses.is_default`
  - the partial unique index `store_memberships_one_owner_uq` on `data-model.md store_memberships.is_owner`
  - the owner-not-disabled CHECK on `data-model.md store_memberships.status`
  - the `AFTER INSERT` trigger `stores_default_warehouse` with its function, per contracts/database.md § Trigger

  Apply it, and run T033 until it passes.
- [X] T035 [US5] Update `createStore` in apps/backend/test/db/support/factories.ts to rely on the trigger for the default warehouse rather than inserting one. Re-run the whole `pnpm test:db` suite so earlier stories still pass

**Checkpoint**: User Story 5 is done. Tenant isolation holds at the link level, ready for RLS
in week 2.

---

## Phase 8: User Story 6 - The reservation and shipping contract exists from day one (Priority: P3)

**Goal**: Scenarios 2, 3, 4, 5, 8, and 9 are written in full and skipped with their due week
(FR-027, research.md R7, plan.md E-06).

**Independent Test**: `pnpm test:db` passes and lists six skipped suites, titled
`(due week 7)` and `(due week 10)` (SC-005).

### Implementation for User Story 6

- [X] T036 [US6] Implement apps/backend/test/db/support/operations.ts with typed signatures:
  - `confirmOrder(client, orderId, {depositRequested?, amount?, channel?})`
  - `markDepositReceived(client, orderId)`
  - `cancelOrder(client, orderId)`
  - `createShipment(client, orderId, {lines, customerAgreed?})`
  - `handOver(client, shipmentId)`
  - `setShipmentStatus(client, shipmentId, status)`

  Each throws `new Error('not implemented until week N')` with its due week (7 or 10). Add `reviewAndPackLine(client, orderItemId)` for weeks 8–9, so scenarios 8–9 can reach a shippable line.
- [X] T037 [P] [US6] Write apps/backend/test/db/scenario-02-confirmation-reservation.db-spec.ts as `describe.skip('Scenario 02: confirmation and reservation (due week 7)')`. Follow plan.md §17 scenario 2:
  - After `confirmOrder`, `reserved_quantity` rises by the line quantity once and available falls.
  - `order_status` is `Ready`, and one `Active` reservation exists per line.
  - A second `confirmOrder` changes nothing.
  - A status-history row exists for the order, and one with subject `Reservation` exists per reservation.
- [X] T038 [P] [US6] Write apps/backend/test/db/scenario-03-deposit.db-spec.ts as `describe.skip('Scenario 03: deposit (due week 7)')`:
  - Confirming with a deposit leaves the order `AwaitingConfirmation` with no reservation.
  - `markDepositReceived` reserves and sets `Ready`.
  - `balance_due = total - deposit_amount`.
- [X] T039 [P] [US6] Write apps/backend/test/db/scenario-04-last-unit-race.db-spec.ts as `describe.skip('Scenario 04: race on the last unit (due week 7)')`. Two orders await confirmation on a variant with physical 1 and reserved 0; `confirmOrder` runs on both concurrently on separate connections:
  - Exactly one order is `Ready`.
  - `reserved_quantity` is 1.
  - The other order stays `AwaitingConfirmation` with no `Active` reservation.
- [X] T040 [P] [US6] Write apps/backend/test/db/scenario-05-cancellation-before-handover.db-spec.ts as `describe.skip('Scenario 05: cancellation before handover (due week 7)')`:
  - `cancelOrder` releases each reservation once, setting `Released` and `released_at`, and `reserved_quantity` drops. Each release writes a status-history row with subject `Reservation`.
  - `physical_quantity` is unchanged.
  - A second `cancelOrder` is rejected and releases nothing.
  - The order row still exists as `Cancelled`.
- [X] T041 [P] [US6] Write apps/backend/test/db/scenario-08-partial-shipment.db-spec.ts as `describe.skip('Scenario 08: partial shipment (due week 10)')`. Ship one of two lines with agreement recorded:
  - Only the shipped line's physical and reserved quantities fall, and its reservation is `Consumed`, with a status-history row with subject `Reservation` for that change.
  - A `ShipmentIssue` stock movement exists.
  - The other line stays `Open` with an `Active` reservation.
  - The order stays `InFulfillment`, and `customerLabel` from `@orderflow/shared` returns `partially_shipped`.
- [X] T042 [P] [US6] Write apps/backend/test/db/scenario-09-handover-then-cancel.db-spec.ts as `describe.skip('Scenario 09: handover, then cancellation before receipt (due week 10)')`:
  - After `handOver`, `cancelOrder` leaves `physical_quantity` unchanged and sets `shipments.cancellation_requested`.
  - `setShipmentStatus` to `Failed`, then to `Delivered`, moves no stock.
  - After `Delivered`, `cancelOrder` is rejected.
- [X] T043 [US6] Run `pnpm test:db` and confirm the six suites appear as skipped with their due weeks, and the run exits 0. Run `pnpm --filter @orderflow/api typecheck` so the skipped bodies compile against the schema

**Checkpoint**: All six user stories are done.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T044 Add steps to .github/workflows/ci.yml after `pnpm test`: `pnpm --filter @orderflow/api exec prisma migrate deploy`, then `pnpm --filter @orderflow/api db:drift`, then `pnpm test:db`
- [X] T045 [P] Update the "Database tests" paragraph in apps/backend/AGENTS.md: the config is `test/jest-db.json`, the command is `pnpm test:db`, the suite runs on a recreated `orderflow_test` database, and the skip convention lives in `test/db/support/operations.ts`
- [X] T046 [P] Add the week-1 commands to README.md: `pnpm db:migrate` and `pnpm test:db`
- [X] T047 Run the quickstart.md validation end to end: migrate, check for no drift, run the shared tests, the backend tests, `test:db`, and the full gate. Confirm `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:db`, and `pnpm test:e2e` all pass
- [X] T048 Update the "Delivery status" row at the top of plan.md to say week 1 is done and week 2 is next, only after T047 passes

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies.
- **Foundational (Phase 2)**: Depends on Setup. T005–T011 are sequential, because they share
  schema.prisma. T013 and T014 run in parallel after T012. T016 and T017 come after T011–T014.
  This phase blocks every story.
- **User stories (Phases 3–8)**: Each depends only on Foundational. US6 also needs the
  US3 shared module for `customerLabel` in T041. If US3 is not merged yet, write T041 last.
- **Polish (Phase 9)**: After the stories you intend to ship this week.

### User Story Dependencies

- **US1 (P1)**: Foundational only.
- **US2 (P1)**: Foundational only.
- **US3 (P2)**: Foundational only. Its shared tests need no database.
- **US4 (P2)**: Foundational only. T031 grants EXECUTE conditionally, and T032 covers the case
  where US2 lands later.
- **US5 (P2)**: Foundational only. T035 re-runs every earlier suite after the factory change.
- **US6 (P3)**: Foundational. T041 also needs US3.

### Within Each User Story

- Write the test, run it, and see it fail. Then write the migration or module, apply it, and
  see the test pass.
- Each migration is created after the previous one has been applied, because Prisma orders
  them by timestamp.

### Parallel Opportunities

- **Phase 1**: T003 and T004.
- **Phase 2**: T013 and T014. T015 can run any time after T011.
- **US3**: T022, T023, T024, and T025 together, then T026. T027 and T028 come after T026.
- **US6**: T037 to T042 together, after T036.
- **Across stories**: US3's shared-package work does not touch the database or migrations, so
  it runs alongside US1, US2, US4, or US5. The migration-writing stories are serialized by the
  migration timestamp order.
- **Polish**: T045 and T046.

---

## Parallel Example: User Story 3

```bash
# Tests first, together:
Task: "Write packages/shared/src/status/transitions.test.ts"
Task: "Write packages/shared/src/status/display.test.ts"
Task: "Write apps/backend/src/infrastructure/prisma/enum-parity.spec.ts"
Task: "Write apps/backend/test/db/status-values.db-spec.ts"

# Then the value sets, then both modules together:
Task: "Implement packages/shared/src/status/values.ts"
Task: "Implement packages/shared/src/status/transitions.ts"
Task: "Implement packages/shared/src/status/display.ts"
```

## Parallel Example: User Story 6

```bash
# After operations.ts (T036), all six scenario files together:
Task: "Write scenario-02-confirmation-reservation.db-spec.ts"
Task: "Write scenario-03-deposit.db-spec.ts"
Task: "Write scenario-04-last-unit-race.db-spec.ts"
Task: "Write scenario-05-cancellation-before-handover.db-spec.ts"
Task: "Write scenario-08-partial-shipment.db-spec.ts"
Task: "Write scenario-09-handover-then-cancel.db-spec.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Phases 1 and 2: the schema, the harness, and the record rules.
2. Phase 3 (US1): the inventory constraints.
3. **Stop and validate**: run `pnpm test:db`. The oversell guarantee now holds in the database.

### Incremental Delivery (about 15–20 hours this week)

1. Setup and Foundational, about 6 hours. Most of it is schema.prisma.
2. US1 and US2 (P1), about 3 hours.
3. US3 and US4 (P2), about 4 hours.
4. US5 (P2), about 2 hours.
5. US6 (P3), about 3 hours.
6. Polish and the full gate, about 1 hour.

If the week runs short, US6 is the one to move to week 2, in the open (constitution workflow).
US1 to US5 are what week 2 builds on.

---

## Notes

- [P] tasks touch different files and have no dependency on an unfinished task.
- Never edit a migration after it has been applied. Fix forward with a new migration.
- Do not add a business module under `apps/backend/src/modules/` this week.
- Leave changes uncommitted for review. The project's working rule is that commits are made by
  the user.
