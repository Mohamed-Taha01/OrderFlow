# AGENTS.md

## NestJS

This app's version of NestJS is likely newer than what you know. https://docs.nestjs.com/llms.txt indexes its documentation, with a markdown page per chapter.

Nest has first-party packages for these, so check them before adding another library or writing your own:

- Databases: [`@nestjs/typeorm`](https://docs.nestjs.com/data/typeorm.md), [`@nestjs/drizzle`](https://docs.nestjs.com/data/drizzle.md), [`@nestjs/mongoose`](https://docs.nestjs.com/data/mongodb.md), [`@nestjs/sequelize`](https://docs.nestjs.com/data/sequelize.md).
- OpenAPI: [`@nestjs/swagger`](https://docs.nestjs.com/openapi/introduction.md). GraphQL: [`@nestjs/graphql`](https://docs.nestjs.com/graphql/quick-start.md). WebSockets: [`@nestjs/websockets`](https://docs.nestjs.com/websockets/gateways.md). Microservices: [`@nestjs/microservices`](https://docs.nestjs.com/microservices/basics.md).
- Sign-in: [`@nestjs/authentication`](https://docs.nestjs.com/security/authentication.md). Permissions: [`@nestjs/authorization`](https://docs.nestjs.com/security/authorization.md). Rate limiting: [`@nestjs/throttler`](https://docs.nestjs.com/security/rate-limiting.md).
- Configuration: [`@nestjs/config`](https://docs.nestjs.com/application/configuration.md). Caching: [`@nestjs/cache-manager`](https://docs.nestjs.com/data/caching.md). Health checks: [`@nestjs/terminus`](https://docs.nestjs.com/reliability/terminus.md). Events inside the app: [`@nestjs/event-emitter`](https://docs.nestjs.com/application/events.md).
- Email: [`@nestjs/mail`](https://docs.nestjs.com/application/mail.md). Files, S3 included: [`@nestjs/storage`](https://docs.nestjs.com/application/file-storage.md). Translations: [`@nestjs/i18n`](https://docs.nestjs.com/application/i18n.md).
- Retries, timeouts and circuit breakers: [`@nestjs/resilience`](https://docs.nestjs.com/reliability/resilience.md).
- Idempotency keys: [`@nestjs/idempotency`](https://docs.nestjs.com/reliability/idempotency.md). Transactional outbox: [`@nestjs/outbox`](https://docs.nestjs.com/reliability/outbox.md). Sending and receiving webhooks: [`@nestjs/webhooks`](https://docs.nestjs.com/http/webhooks.md).
- Queues: [`@nestjs/bullmq`](https://docs.nestjs.com/application/queues.md). Scheduled jobs: [`@nestjs/schedule`](https://docs.nestjs.com/application/task-scheduling.md).
- Running a scheduled job on one instance, and locks: [`@nestjs/locks`](https://docs.nestjs.com/reliability/locks.md). Processes that take days: [`@nestjs/workflows`](https://docs.nestjs.com/reliability/workflows.md).
- Language models, tools and agents: [`@nestjs/ai`](https://docs.nestjs.com/ai/overview.md). MCP servers: [`@nestjs/mcp`](https://docs.nestjs.com/mcp/overview.md).

Validation works with Zod, Valibot, ArkType or any other Standard Schema library, with no classes or decorator metadata: `StandardSchemaValidationPipe` with `@Body({ schema })` or `@Param('id', { schema })` (https://docs.nestjs.com/application/validation.md). `class-validator` still works, through `ValidationPipe`.

`NodeAdapter` from `@nestjs/platform-node` is the fastest HTTP adapter, ahead of Fastify (https://docs.nestjs.com/http/performance.md).

A route handler can return a web `Response`, a `ReadableStream` or an async generator, and Nest streams it as it's produced (https://docs.nestjs.com/http/streaming-responses.md).

Nest's packages are ESM only. A CommonJS project loads them through `require(esm)`, which needs Node.js 20.19+ or 22.12+, and doesn't have to convert (https://docs.nestjs.com/migration-guide.md).

In this project, `src/main.ts` loads environment variables, initializes Sentry, and listens on `PORT` (3000 by default). `src/app.module.ts` is the root module. HTTP routes live under the `api` prefix. Unit tests sit beside the code as `*.spec.ts` and the e2e test is in `test/`; Jest runs them (`pnpm test`, `pnpm run test:e2e`).

## Structure

A modular monolith: one NestJS app, one module per business area.

```
src/
  main.ts, app.module.ts, configure-app.ts, load-env.ts
  infrastructure/   config, prisma, redis, queue, realtime, sentry, health: technical plumbing, no business rules
  common/
    tenant/         the current store and `withTenant`
    auth/           guards: signed in, active member, has permission
    errors/         one error response shape
  modules/          one folder per business area, added with its feature
  generated/        Prisma client output, never edited or committed
test/
  *.e2e-spec.ts     HTTP tests
  db/               acceptance scenarios against a real PostgreSQL
```

Business modules arrive with their week in plan.md §18 (`auth`, `stores`, `catalog`, `inventory`, `orders`, `fulfillment`, `shipments`, `dashboard`). `common/` pieces arrive with the first feature that needs them (tenant and auth in week 2). Do not add an empty module or folder ahead of its feature.

### Inside `modules/<name>/`

```
orders/
  orders.module.ts
  orders.admin.controller.ts    /api/admin/orders: signed-in active member with the permission
  orders.public.controller.ts   /api/public/...: storefront, store resolved from the slug, no login
  orders.service.ts             transactions and queries
  order-status.ts               the transition table, as pure functions
  orders.schemas.ts             Zod input schemas used only by the API
  *.spec.ts                     unit tests beside the code
```

- A module has only the controllers it needs. Admin and public endpoints never share a controller, so a guard cannot be left off by mistake.
- The service talks to Prisma directly. No repository layer, DDD layers, or CQRS: an extra layer needs a written reason in the plan's complexity table.
- Status rules live in pure functions (`order-status.ts`) with fast unit tests. The service checks them, then runs the transaction.
- A module reaches another module through its exported service, never through that module's tables.

### Tenant isolation

- Every query is scoped by the caller's `store_id`. The slug resolves the store but is never an authorization mechanism.
- Operational writes and reads run through `withTenant(storeId, (tx) => ...)` in `common/tenant`. It opens a transaction and runs `SELECT set_config('app.store_id', $1, true)` so RLS policies see the store. The setting is transaction-local on purpose: Prisma pools connections, and a session-level setting would leak to the next request on that connection.
- The app connects with a database role that does not own the tables, and operational tables use `FORCE ROW LEVEL SECURITY`, so RLS is never bypassed silently. Migrations run as the owner role.
- Two database URLs. `MIGRATION_DATABASE_URL` is the owner, for `prisma migrate`, `db:drift`, and `db:app-user`. `DATABASE_URL` is the `orderflow_api` login (member of `orderflow_app`, `NOBYPASSRLS`) that the API uses. No migration creates `orderflow_api`, because its password must not be in a migration: `pnpm --filter @orderflow/api db:app-user` creates it or updates its password from `APP_DATABASE_PASSWORD`. `db:migrate` and `db:deploy` run it after migrating.
- Before a store is known, use `withUser(userId, …)`: it sets `app.user_id`, which lets a member read their own `store_memberships` row and nothing else. `users`, `auth_sessions`, and `auth_email_tokens` are global, with no RLS.
- The only read without a store is through a `SECURITY DEFINER` function such as `find_invitation(token_hash)`, which returns ids, never rows. The service then opens `withTenant` with the store it found.
- Admin routes take the store from `@Member()`, which `ActiveMemberGuard` loads on every request. A path, query, or body never carries a store id or a slug. A route that needs a permission box uses `@RequirePermission(key)`: `PermissionGuard` refuses with 403 and writes a `permission_denials` row. A route before any store (sign-in, `auth/me`, store creation) is `@NoStoreRequired()`, or `@PublicRoute()` with no session.
- Status changes run in one transaction and write a status-history row (see `.specify/memory/constitution.md`).

### Shared contract

`packages/shared` holds what the frontend and backend must agree on: status enums (`OrderStatus`, `LineStatus`, `ShipmentStatus`), Zod schemas for input both sides validate (phone, checkout, product forms), and response types. A schema only the API uses stays in the module's `*.schemas.ts`.

### Database tests

Scenario tests from plan.md §17 live in `test/db/`, named after the scenario (`scenario-04-last-unit-race.db-spec.ts`). Constraint tests sit beside them, named after what they guard (`inventory-integrity.db-spec.ts`). They run against a real PostgreSQL, never mocks.

- `pnpm test:db` runs them with `test/jest-db.json`. Its global setup drops and recreates `orderflow_test` (or `TEST_DATABASE_URL`) and runs `prisma migrate deploy`, so every run starts clean and the dev database is never touched.
- Tests write with plain SQL through `pg` (`test/db/support/db.ts`, `factories.ts`), not the Prisma client, so the database itself is what is tested. `asApp(client)` switches to the `orderflow_app` role to check grants.
- A scenario not built yet is a full `describe.skip('Scenario NN: … (due week W)')`. Its actions go through `test/db/support/operations.ts`, which throws until the week. In that week, wire the helper to the real operation and remove `.skip`. Do not change the expectations.

### Migrations

Prisma generates tables, enums, and foreign keys. CHECK constraints, partial unique indexes, functions, triggers, and grants go in hand-written migrations (`prisma migrate dev --create-only --name <name>`). The rules:

- A new table needs its `orderflow_app` grants in the same migration. UPDATE is granted as a column list without `id` and `store_id` (see `prisma/migrations/*_app_role`).
- A new table with `store_id` also needs, in the same migration, `ENABLE` and `FORCE ROW LEVEL SECURITY` and the policy `TO orderflow_app USING (store_id = app_store_id()) WITH CHECK (store_id = app_store_id())` (see `prisma/migrations/*_rls`). `test/db/row-level-security.db-spec.ts` fails until it has them.
- When `prisma migrate dev` refuses to run non-interactively (it does for a new unique index), write the SQL from `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` into a new migration folder and run `pnpm db:deploy`.
- `pnpm --filter @orderflow/api db:drift` must report no difference.

When a task says how to test, follow it. When it says nothing, cover the behaviour you change with focused tests rather than adding broad e2e suites.

## Errors

This API reports errors to Sentry when `SENTRY_DSN` is set. Do not add NestJS Observe. Phone numbers, addresses, authorization headers, and cookies are stripped in `src/infrastructure/sentry/instrument.ts` before an event is sent. Leave the DSN empty in local development.
