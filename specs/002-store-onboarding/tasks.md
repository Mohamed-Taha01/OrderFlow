---

description: "Task list for week 2: merchant sign-up, store creation, and store access"
---

# Tasks: Merchant Sign-up, Store Creation, and Store Access

**Input**: Design documents from `/specs/002-store-onboarding/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-029 to FR-031 and constitution V make tests part of the feature. Within
each story, write the test first and watch it fail before the code makes it pass.

**Organization**: Tasks are grouped by user story, so each story can be implemented and
tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US6 from spec.md)

## Path and command conventions

- **Paths**:
  - Backend paths start at `apps/backend/`.
  - Frontend paths start at `apps/frontend/`.
  - Shared paths start at `packages/shared/`.
- **Hand-written migrations**:
  - Create each one with `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name <name>`.
  - Write its SQL, then apply it with `pnpm db:migrate`.
  - `<ts>` is the timestamp prefix Prisma generates.
  - A new table gets its `orderflow_app` grants in the same migration, with UPDATE granted as a
    column list (apps/backend/AGENTS.md).
- **Citations**: `data-model.md Entity.field` refers to the canonical rule in
  [data-model.md](./data-model.md). Endpoint rows refer to
  [contracts/http-api.md](./contracts/http-api.md).
- **Constraint names**:
  - a CHECK is `<table>_<rule>_check`
  - a partial unique index is `<table>_<rule>_uq`
- **Text**:
  - Every screen's text goes in its feature's `messages.ts` (ar and en).
  - Use logical Tailwind classes only.
  - Arabic is the default.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Dependencies, environment, and the database login split.

- [X] T001 Add `@nestjs/authentication`, `@nestjs/mail`, `@nestjs/throttler` to apps/backend/package.json with `pnpm --filter @orderflow/api add`, and confirm `pnpm install` and `pnpm typecheck` still pass
- [X] T002 [P] Add the new variables to .env.example: `MIGRATION_DATABASE_URL`, `DATABASE_URL` (now `orderflow_api`), `APP_DATABASE_PASSWORD`, `MAIL_URL`, `MAIL_FROM`, `APP_URL`, `VITE_PLATFORM_DOMAIN`. Values and comments come from quickstart.md § Prerequisites. Update the local .env the same way
- [X] T003 [P] Extend apps/backend/src/infrastructure/config/env.schema.ts with `MIGRATION_DATABASE_URL` (optional at runtime), `APP_DATABASE_PASSWORD` (optional at runtime), `MAIL_URL` (default ''), `MAIL_FROM`, and `APP_URL` (url). Cover the parse in a new apps/backend/src/infrastructure/config/env.schema.spec.ts
- [X] T004 [P] Add `apps/backend/var/` to .gitignore
- [X] T005 Point apps/backend/prisma.config.ts `datasource.url` at `MIGRATION_DATABASE_URL`, so migrate and `db:drift` run as the owner (research.md R7)
- [X] T006 Write apps/backend/scripts/ensure-app-user.ts. It connects with `MIGRATION_DATABASE_URL` and either creates `orderflow_api LOGIN NOBYPASSRLS IN ROLE orderflow_app PASSWORD $APP_DATABASE_PASSWORD` or alters its password if the role exists (contracts/database.md § Roles). It must never print the password. Add `db:app-user` to apps/backend/package.json, and make the backend `db:migrate` run `prisma migrate dev && pnpm db:app-user`
- [X] T007 Prepare the test databases for the owner/app login split:
  - apps/backend/test/db/support/url.ts: `testDatabaseUrl()` derives from `MIGRATION_DATABASE_URL` (the owner, which can drop and create databases), never from `DATABASE_URL`, which is now `orderflow_api`. `TEST_DATABASE_URL` stays the override. Add `testAppDatabaseUrl(database)`, the `orderflow_api` URL for a given test database
  - apps/backend/test/db/support/global-setup.ts: take the database name as a parameter (`orderflow_test` for `test:db`). After `migrate deploy`, create the test login with the same function as T006 and a fixed test password
  - apps/backend/test/jest-e2e.json gets a `globalSetup` (apps/backend/test/support/e2e-global-setup.ts) that runs the same setup for a separate database `orderflow_e2e`, so `test:db` and `test:e2e` never drop each other's database. It also gets a `setupFiles` entry (apps/backend/test/support/e2e-env.ts) that sets `DATABASE_URL` to `testAppDatabaseUrl('orderflow_e2e')` before Nest boots. From this task on, every API e2e test runs as `orderflow_api`
  - confirm the existing apps/backend/test/health.e2e-spec.ts still passes
- [X] T008 [P] Add `server_name app.orderflow.com *.orderflow.com` (one SPA root, the same `/api` and `/socket.io` proxies) to infra/nginx/nginx.conf, and add `MIGRATION_DATABASE_URL`, `APP_DATABASE_PASSWORD`, `MAIL_URL`, `MAIL_FROM`, `APP_URL` to the `api` service in docker-compose.yml
- [X] T009 Run migrations and the login script in CI and in production:
  - CI (.github/workflows/): set `MIGRATION_DATABASE_URL` and `APP_DATABASE_PASSWORD` in the test job. Run `prisma migrate deploy` and `db:app-user` before `db:drift`, `test:db`, and `test:e2e`. `DATABASE_URL` is the `orderflow_api` URL
  - production: the deploy job (or a one-shot `migrate` service in docker-compose.yml under the `prod` profile, run before `api` starts) runs `prisma migrate deploy` and then `db:app-user` with the owner URL. The `api` service only ever gets the `orderflow_api` `DATABASE_URL`. Document the order in README.md

**Checkpoint**: `pnpm db:migrate` creates `orderflow_api`. The existing `pnpm test`, `pnpm test:db`, and `pnpm test:e2e` still pass.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Tables for sign-in, the auth store, the tenant transaction, the member guard,
mail, errors, and the admin shell. Every story needs these.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Schema

- [X] T010 Add the new user columns to `User` in apps/backend/prisma/schema.prisma: data-model.md `users.password_hash` and `users.email_verified_at`. Add the `AuthSession` and `AuthEmailToken` models (`auth_sessions`, `auth_email_tokens`), with the columns the `@nestjs/authentication` `SessionStore` and `EmailTokenStore` contracts need (data-model.md § auth_sessions and auth_email_tokens). Then generate migration `auth_tables`
- [X] T011 Write the hand-written migration `<ts>_auth_grants` in apps/backend/prisma/migrations/. It grants `orderflow_app` SELECT, INSERT, UPDATE, and DELETE on `auth_sessions` and `auth_email_tokens`, and UPDATE (`password_hash`, `email_verified_at`) on `users`. Confirm `pnpm --filter @orderflow/api db:drift` reports no difference

### Shared contract

- [X] T012 [P] Write the tests first, then packages/shared/src/auth.ts: `emailSchema`, `passwordSchema`, `registerSchema`, `signInSchema`, `forgotPasswordSchema`, `resetPasswordSchema`, `acceptInvitationSchema` (contracts/shared.md § Accounts; data-model.md § Validation rules `email`, `password`). Tests go in packages/shared/src/auth.test.ts
- [X] T013 [P] Write the tests first, then packages/shared/src/permissions.ts: `PERMISSION_KEYS`, `PermissionKey`, `permissionKeySchema`, `PERMISSION_PRESETS` (contracts/shared.md § Permissions). The tests in packages/shared/src/permissions.test.ts assert there are 17 keys and that no preset holds `fulfillment.review`, `settings.manage`, or `members.manage`
- [X] T014 Export T012 and T013 from packages/shared/src/index.ts and add the `Me` type (contracts/http-api.md § Auth) to packages/shared/src/members.ts

### Tenant transaction and errors

- [X] T015 Write apps/backend/src/common/tenant/with-tenant.ts: `withTenant(prisma, storeId, fn)` and `withUser(prisma, userId, fn)`. Each opens `prisma.$transaction(async (tx) => …)`, runs `SELECT set_config('app.store_id' | 'app.user_id', $1, true)`, then runs `fn(tx)` (research.md R7, contracts/database.md § Store context). Export it through a `TenantModule`. Its test is a database test, apps/backend/test/db/with-tenant.db-spec.ts (run by `pnpm test:db`, never by `pnpm test`, because it needs the migrated database). It asserts the setting is visible inside and gone in the next transaction on the same pool
- [X] T016 [P] Write apps/backend/src/common/errors/: the `ApiErrorBody` type `{ code, message, fields? }`, a global exception filter that maps Standard Schema validation errors to 400 with field paths, and the helper `uniqueViolationToFields(error, map)` that turns Prisma `P2002` on a named constraint into 409 with `fields` (research.md R11). Register the filter in apps/backend/src/configure-app.ts. Spec: apps/backend/src/common/errors/errors.spec.ts

### Sign-in plumbing

- [X] T017 Write the store contract test first in apps/backend/test/db/prisma-authentication-store.db-spec.ts (a database test under `pnpm test:db`, not `pnpm test`). It runs `authenticationStoreContract()` from `@nestjs/authentication/testing` against `orderflow_test`. Then write apps/backend/src/modules/auth/prisma-authentication.store.ts, which implements `SessionStore` and `EmailTokenStore` on `PrismaService` and registers them with `AuthenticationStorage.registerSource` (research.md R1 Risk). If the contract demands columns T010 lacks, add them through a new migration before going on
- [X] T018 Write apps/backend/src/modules/auth/user-session.provider.ts. It extends `SessionCookieProvider<User>`, `validate()` loads `{ id, email, emailVerified }` from `users`, and it augments `AuthenticationTypes`
- [X] T019 Write apps/backend/src/modules/auth/auth.module.ts with `AuthenticationModule.forRoot`:
  - session `absoluteTtl: '14d'`, `idleTtl: '3d'`
  - `cookie.secure` false only outside production
  - `refreshToken: false`, and no access tokens, MFA, magic links, OIDC, or passkeys
  - `emailVerification.url` and `passwordReset.url` built from `APP_URL`
  - `allowInMemoryStorage` never set

  Import it before any other guard module in apps/backend/src/app.module.ts. Call `app.enableCsrfProtection()` in apps/backend/src/configure-app.ts (research.md R2). Mark `HealthController` `@Public()`

  CSRF: first read the CSRF section of https://docs.nestjs.com/security/authentication.md and note in research.md R2 how the token is issued (cookie or endpoint) and which header carries it. Then write apps/backend/test/support/csrf.ts: a supertest agent helper that fetches the token and sends it on every state-changing request. Every API e2e task below uses this helper, and the Playwright test uses the browser flow as it is. T023 sends the same header from apps/frontend/src/lib/api.ts
- [X] T020 [P] Write apps/backend/src/infrastructure/mail/mail.module.ts:
  - `MailModule.forRootAsync`: `SmtpTransport({ url: MAIL_URL })` when it is set, otherwise `FileMailTransport({ directory: 'var/mail' })`
  - `from` set to `MAIL_FROM`, and a `FileTemplateEngine` with a `layout` html file in ar and en
  - never `LogMailTransport` (research.md R3)

  Add a shared test helper, apps/backend/test/support/mail.ts, that overrides the transport with `InMemoryMailTransport` and returns it

### Request checks

- [X] T021 Write apps/backend/src/common/auth/:
  - `current-member.ts`: the `CurrentMember` type and the `@Member()` param decorator
  - `no-store-required.decorator.ts`
  - `active-member.guard.ts`

  The guard is registered as the second `APP_GUARD` (research.md R6). On non-public routes not marked `@NoStoreRequired`, it loads the membership and store through `withUser`. It refuses 403 `member_disabled` for no membership, a `Disabled` membership, or a `Disabled` store, and attaches `CurrentMember`. Unit spec: apps/backend/src/common/auth/active-member.guard.spec.ts

### Admin shell (frontend)

- [X] T022 [P] Write apps/frontend/src/lib/store-address.ts: `resolveAddress(location, platformDomain)` returns `{ surface: 'admin' }` or `{ surface: 'storefront', slug }`. Make apps/frontend/src/app/router.tsx pick lazy apps/frontend/src/app/admin-routes.tsx or an empty apps/frontend/src/app/storefront-routes.tsx from it (research.md R8). Write the resolver's unit tests first in apps/frontend/src/lib/store-address.test.ts, covering `app.orderflow.com`, `runx.orderflow.com`, `localhost:5173/s/runx`, and `localhost:5173`
- [X] T023 Write apps/frontend/src/features/admin/auth/api.ts with `useMe()` (`GET /auth/me`, query key `['me']`). Write apps/frontend/src/app/layouts/admin-layout.tsx with the locale switch, `dir` from the locale, and sign-out. Add the route guard in apps/frontend/src/app/admin-routes.tsx:
  - not signed in → `/sign-in`
  - unverified → `/verify-email`
  - no membership → `/create-store`
  - otherwise the admin home

  Add loading and error states. Add a CSRF header to apps/frontend/src/lib/api.ts as `app.enableCsrfProtection()` requires

**Checkpoint**: the auth store passes its contract. An anonymous request to any non-public route gets 401. `GET /api/health` still works.

---

## Phase 3: User Story 1 - A merchant registers and creates a store (Priority: P1) 🎯 MVP

**Goal**: register, confirm the email, create a store in one transaction, and land in its
admin as owner (scenario 14).

**Independent Test**: register, follow the confirmation link, create `runx`/`RUNX`, then see
the owner's admin. A second account is refused the same slug and the same code.

### Tests for User Story 1

- [X] T024 [P] [US1] Write packages/shared/src/store.test.ts for `slugSchema`, `storeCodeSchema`, and `createStoreSchema`, covering lowercase and dashes, the reserved words, Arabic letters, a lowercase code being uppercased, and lengths (data-model.md `stores.slug`, `stores.store_code`, § Validation rules `store name`)
- [X] T025 [P] [US1] Extend apps/backend/test/db/record-rules.db-spec.ts: the reserved-slug CHECK on `stores`, `UNIQUE(user_id)` on `store_memberships`, the owner-permissions trigger filling every key, and the permissions-subset CHECK refusing an unknown key (data-model.md `stores.slug`, `store_memberships`)
- [X] T026 [US1] Write apps/backend/test/scenario-14-merchant-creates-store.e2e-spec.ts with supertest, InMemoryMailTransport, and the `orderflow_api` login:
  - register, then read the link with `mail.link()`, then verify, then `POST /admin/stores`
  - `GET /auth/me` shows the owner with 17 keys
  - the store has its defaults (FR-010), and there is one warehouse
  - an unverified account gets 403 `email_unverified`
  - a second account gets 409 with `fields.slug` and then `fields.storeCode`
  - an owner creating a second store gets 409 `already_has_store`
  - 20 concurrent creations with one slug: exactly one store, one warehouse, and one owner (SC-002)
  - a failure injected after the store insert leaves no rows

### Implementation for User Story 1

- [X] T027 [P] [US1] Write packages/shared/src/store.ts: `RESERVED_SLUGS`, `slugSchema`, `storeCodeSchema`, `createStoreSchema`, `PublicStore`. Export them from packages/shared/src/index.ts (contracts/shared.md § Store). The rules are data-model.md `stores.slug`, `stores.store_code`, and `stores.name` (§ Validation rules `slug`, `store code`, `store name`)
- [X] T028 [US1] Write the hand-written migration `<ts>_membership_rules` in apps/backend/prisma/migrations/. It adds:
  - `UNIQUE (user_id)` on `store_memberships` (data-model.md `store_memberships.user_id`)
  - the CHECK `store_memberships_permissions_check` (subset of the 17 keys) (data-model.md `store_memberships.permissions`)
  - the trigger `store_memberships_owner_permissions` (data-model.md `store_memberships.permissions` and `store_memberships.is_owner`)
  - the CHECK `stores_slug_reserved_check` (data-model.md `stores.slug`)

  The rules are data-model.md `store_memberships` and `stores`. Add the unique to schema.prisma as `@unique` so `db:drift` stays clean. Add a backend test in apps/backend/src/infrastructure/prisma/permission-parity.spec.ts that keeps the CHECK's key list equal to `PERMISSION_KEYS`
- [X] T029 [P] [US1] Write the confirmation mail in apps/backend/src/modules/auth/mail/: the `EmailConfirmationMail` mailable, and `email-confirmation.ar.html`, `email-confirmation.en.html` with `.txt` parts. Implement `EmailVerificationHandler` (`send`, `markVerified` setting data-model.md `users.email_verified_at`) in apps/backend/src/modules/auth/email-verification.handler.ts. Mail is sent after commit
- [X] T030 [US1] Write apps/backend/src/modules/auth/auth.service.ts and apps/backend/src/modules/auth/auth.controller.ts for these contracts/http-api.md rows: `POST /auth/register`, `POST /auth/email/verify`, `POST /auth/email/resend`, `GET /auth/me`
  - register: hash with `PasswordHasher` into data-model.md `users.password_hash`, insert the user, sign in, then send the confirmation
  - a duplicate email gets 409 `email_taken`
  - `me` reads the membership through `withUser`
- [X] T031 [US1] Write apps/backend/src/modules/stores/stores.module.ts, stores.service.ts, stores.admin.controller.ts for `POST /admin/stores`:
  - guarded by `@NoStoreRequired()` and `@Authenticate({ verifiedEmail: true })`
  - generate the store uuid, then `withTenant(newId)`: insert the store, so the week-1 trigger adds the warehouse, then insert the owner membership
  - map P2002 on the slug and code constraints to `fields` (T016), and an existing membership to 409 `already_has_store`
  - return `Me`

  Register the module in apps/backend/src/app.module.ts
- [X] T032 [P] [US1] Write apps/frontend/src/features/admin/auth/register-page.tsx and verify-email-page.tsx (the "check your email" notice with resend, plus the `/verify-email?token=` handler), with hooks in apps/frontend/src/features/admin/auth/api.ts and text in apps/frontend/src/features/admin/auth/messages.ts. Use React Hook Form with `registerSchema`
- [X] T033 [P] [US1] Write apps/frontend/src/features/admin/stores/create-store-page.tsx, api.ts, and messages.ts:
  - the form for `createStoreSchema`, with the code input uppercased as typed
  - 409 `fields` shown under the right input
  - on success, invalidate `['me']` and go to the admin home

  Add the routes in apps/frontend/src/app/admin-routes.tsx
- [X] T034 [US1] Write the component tests apps/frontend/src/features/admin/stores/create-store-page.test.tsx and apps/frontend/src/features/admin/auth/register-page.test.tsx: validation messages in Arabic, the taken-slug field error, and rendering under `dir="rtl"` and `dir="ltr"`
- [X] T035 [US1] Write the Playwright test e2e/scenario-14-merchant-creates-store.spec.ts. It registers in the browser, reads the newest `.eml` in apps/backend/var/mail/ for the link, creates the store, and asserts the admin shows the store name. A second account gets the slug-taken message

**Checkpoint**: scenario 14 passes in Jest e2e and Playwright. MVP.

---

## Phase 4: User Story 2 - Staff sign in, sign out, and reset their password (Priority: P1)

**Goal**: sign in, sign out, reset a forgotten password, and keep admin pages closed when
signed out.

**Independent Test**: sign in, open an admin page, sign out, and see it refused. Reset the
password and sign in with the new one only.

### Tests for User Story 2

- [X] T036 [US2] Write apps/backend/test/auth.e2e-spec.ts:
  - sign-in success, and sign-in with the same email in different letter case (`Owner@X.com`) succeeds
  - a wrong password and an unknown email give the identical 401 body (FR-004)
  - after sign-out, `/auth/me` gets 401
  - forgot-password for an unknown email gives the same 202 and sends no mail
  - reset ends the old session, the new password works, and the old one fails
  - a reused reset token gets 400 `link_invalid`
  - the sixth sign-in in a minute gets 429

### Implementation for User Story 2

- [X] T037 [P] [US2] Write the reset mail in apps/backend/src/modules/auth/mail/ (`PasswordResetMail`, ar and en templates). Write apps/backend/src/modules/auth/password-reset.handler.ts implementing `findUser` (only users with data-model.md `users.password_hash` set), `send`, and `updatePassword`
- [X] T038 [US2] Add `POST /auth/sign-in`, `POST /auth/sign-out`, `POST /auth/password/forgot`, `POST /auth/password/reset` to apps/backend/src/modules/auth/auth.controller.ts and auth.service.ts, per contracts/http-api.md
  - sign-in verifies with `PasswordHasher` and rehashes when `needsRehash()`
  - a user without `password_hash` gets the same 401
- [X] T039 [US2] Add `ThrottlerModule` to apps/backend/src/modules/auth/auth.module.ts, and named limits on register, sign-in, forgot, and resend (research.md R10). Keep the two limits of R10 separate: 5 per minute per IP on each of these routes, and on sign-in also 10 per 15 minutes keyed by the lowercased email alone, so one email under attack from many IPs is still limited. Set `trust proxy` to `loopback` in apps/backend/src/main.ts
- [X] T040 [P] [US2] Write apps/frontend/src/features/admin/auth/sign-in-page.tsx, forgot-password-page.tsx, reset-password-page.tsx with their hooks and messages, and the sign-out action in the admin layout. Write the tests in apps/frontend/src/features/admin/auth/sign-in-page.test.tsx: one error message for bad credentials, and the loading state

**Checkpoint**: US1 and US2 work together. A signed-out browser cannot see any admin page.

---

## Phase 5: User Story 3 - One store can never see or change another store's data (Priority: P1)

**Goal**: row-level security under a non-owner login, plus admin scoping by membership
(scenario 12).

**Independent Test**: two stores with one record each. Store A's member reaches B's record
neither through the API nor through the database as `orderflow_app`.

### Tests for User Story 3

- [X] T041 [P] [US3] Write apps/backend/test/db/row-level-security.db-spec.ts:
  - every table with `store_id` has `relrowsecurity` and `relforcerowsecurity`, and a policy for `orderflow_app`
  - `orderflow_api` is NOBYPASSRLS and owns no table
  - `stores` is readable by all and writable only under `app.store_id = id`
- [X] T042 [P] [US3] Write apps/backend/test/db/scenario-12-tenant-isolation.db-spec.ts with factories for stores A and B. As `orderflow_app`:
  - with A set, select, update, and delete on B's category, customer, membership, and denial rows affect 0 rows, and an insert with B's `store_id` fails
  - with no store set, nothing is visible
  - two committed transactions on one connection do not carry the setting over (FR-023)
- [X] T043 [US3] Change `asApp(client, storeId?)` in apps/backend/test/db/support/db.ts to also `set_config('app.store_id', storeId, true)`. Pass the store in every existing week-1 db-spec that calls `asApp`, without changing their expectations

### Implementation for User Story 3

- [X] T044 [US3] Write the hand-written migration `<ts>_rls` in apps/backend/prisma/migrations/ (research.md R7, data-model.md § Row-level security):
  - `app_store_id()` and `app_user_id()`
  - a DO loop over every public table with `store_id`, which ENABLEs and FORCEs row-level security and creates the store policy `TO orderflow_app`
  - the extra member read policy on `store_memberships`
  - the `stores` select-all and insert/update `id = app_store_id()` policies

  Run T041–T043 and see them pass
- [X] T045 [US3] Confirm the dev API runs as the `orderflow_api` login (`DATABASE_URL` in .env; the e2e suite already does since T007). Every admin service method runs through `withTenant(member.storeId)` or `withUser`. Grep apps/backend/src/modules for `prisma.` calls outside those helpers and the auth store, and fix each

**Checkpoint**: the database refuses cross-store access on its own. All week-1 tests are still green. The API half of scenario 12 closes in US4.

---

## Phase 6: User Story 4 - The owner invites employees and ticks their permissions (Priority: P2)

**Goal**: the owner adds an employee by email with presets and boxes. The employee accepts a
single-use, 72 h link, sets a password, and enters with exactly those permissions (E-12).

**Independent Test**: invite with the moderator preset minus one box. Accept the link, then
`GET /auth/me` shows exactly the saved keys.

### Tests for User Story 4

- [X] T046 [P] [US4] Write the unit tests first in apps/backend/src/modules/stores/member-rules.spec.ts: the owner cannot be disabled or changed, the permission set must be a deduplicated subset, and an employee cannot target the owner
- [X] T047 [P] [US4] Extend apps/backend/test/db/record-rules.db-spec.ts for the invitation rules: one open invitation per membership, `used_at` and `revoked_at` never both set, no DELETE for `orderflow_app`, and `find_invitation` returns nothing for an expired, used, or revoked token. The rules are data-model.md `member_invitations.token_hash`, `member_invitations.expires_at`, `member_invitations.used_at`, and `member_invitations.revoked_at`
- [X] T048 [US4] Write apps/backend/test/members.e2e-spec.ts:
  - the owner invites, one invitation mail is sent, and the member is listed as `invited: true`
  - sign-in before acceptance gets 401
  - accept with a password, and `me` shows the saved keys
  - the link a second time gets 400
  - a resent link revokes the first
  - an expired link (clock moved 73 h) gets 400
  - an email that already has an account gets 409 `email_taken`
  - PATCH on the owner gets 409 `owner_locked`
  - an employee disabled before opening the link: accepting it gets 400 `link_invalid`, and no password is set (spec US4 scenario 9)
  - an employee added with `permissions: []` is accepted and signs in with no permissions
- [X] T049 [US4] Write apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts. Owners of stores A and B each invite one member. A's owner sends `PATCH /admin/members/:idOfB` and `POST /admin/members/:idOfB/invitation` and gets 404. A body or query carrying B's slug or store id changes nothing. This is the API half of scenario 12 (spec US3 scenario 1–2). It sits in US4 because it needs the member endpoints; it fails until T055 lands

### Implementation for User Story 4

- [X] T050 [US4] Add the `MemberInvitation` model to apps/backend/prisma/schema.prisma (data-model.md `member_invitations`: `member_invitations.store_id`, `member_invitations.membership_id` with the composite FK, `member_invitations.token_hash`, `member_invitations.expires_at`, `member_invitations.used_at`, `member_invitations.revoked_at`, `member_invitations.created_by`). Generate the migration `member_invitations`
- [X] T051 [US4] Write the hand-written migration `<ts>_invitation_rules`:
  - the used/revoked CHECK, and the partial unique open-invitation index
  - grants: SELECT, INSERT, UPDATE (`used_at`, `revoked_at`)
  - the RLS store policy, FORCE
  - `find_invitation(bytea)` as SECURITY DEFINER with a pinned `search_path` and EXECUTE for `orderflow_app` (contracts/database.md § Function `find_invitation`)

  Confirm `db:drift` is clean
- [X] T052 [P] [US4] Add `addMemberSchema`, `updateMemberSchema`, `MemberSummary` to packages/shared/src/members.ts with tests in packages/shared/src/members.test.ts (contracts/shared.md § Members). An empty `permissions` array is valid
- [X] T053 [P] [US4] Write apps/backend/src/modules/stores/member-rules.ts as pure functions passing T046
- [X] T054 [P] [US4] Write the invitation mail in apps/backend/src/modules/stores/mail/ (`MemberInvitationMail`, ar and en templates). The store name is in the body, the link is `APP_URL/accept-invitation?token=…`, the 72 h expiry is stated, and the locale is the store's `default_language`
- [X] T055 [US4] Write apps/backend/src/modules/stores/members.service.ts and members.admin.controller.ts for `GET /admin/members`, `POST /admin/members`, `PATCH /admin/members/:id`, `POST /admin/members/:id/invitation` (contracts/http-api.md § Admin, research.md R4)
  - add: one transaction inserts the user without a password, the membership, and the invitation with a 32-byte random token whose SHA-256 is stored, plus 72 h. Then send the mail
  - resend: revoke the open invitations and insert a new one
  - every query runs under `withTenant`, and an id of another store gets 404

  Owner-only access is enforced here through `member.isOwner` until US5 adds the denial log
- [X] T056 [US4] Add `POST /auth/invitations/accept` to apps/backend/src/modules/auth/auth.controller.ts. It hashes the token, calls `find_invitation`, then `withTenant(storeId)`: lock the row, check the membership and store are `Active`, set data-model.md `users.password_hash` and `users.email_verified_at`, and set `member_invitations.used_at`. Then `signIn`. The auth module imports `StoresModule`'s exported `MembersService` and does not touch its tables directly
- [X] T057 [P] [US4] Write apps/frontend/src/features/admin/members/:
  - members-page.tsx: the list, with an invited badge and a disabled badge
  - components/member-form.tsx: email, a preset select that fills the boxes, the 17 checkboxes grouped by area with their labels in messages.ts, and editable boxes after the preset is applied
  - the edit and disable actions, and resend
  - api.ts and messages.ts

  Show the page only to the owner
- [X] T058 [P] [US4] Write apps/frontend/src/features/admin/auth/accept-invitation-page.tsx: set the password, then land in the admin. An invalid or expired link shows a message asking the owner for a new link
- [X] T059 [US4] Write the component tests in apps/frontend/src/features/admin/members/member-form.test.tsx: the moderator preset ticks exactly its keys, a box can be unticked after the preset, the review box is never pre-ticked, and the layout works in RTL and LTR

**Checkpoint**: an invited employee works in the store with exactly the ticked permissions.

---

## Phase 7: User Story 5 - Disabled members and missing permissions are refused every time (Priority: P2)

**Goal**: the disabled check on every request, and permission refusals written to the
append-only log.

**Independent Test**: disable a signed-in employee, and their next request gets 403. A missing
permission gets 403 and exactly one denial row.

### Tests for User Story 5

- [X] T060 [US5] Extend apps/backend/test/members.e2e-spec.ts:
  - the employee is signed in, the owner disables them, and the employee's next `GET /auth/me` has `membership: null` while the next admin request gets 403 `member_disabled` (SC-004)
  - a disabled employee who signs in reaches no admin
  - an employee without `settings.manage` calling a guarded probe route gets 403 and exactly one `permission_denials` row with the user, store, key, and time (SC-005)
  - an employee calling `GET /admin/members` gets 403 and a row with `members.manage`
  - the owner passes every check
- [X] T061 [P] [US5] Write apps/backend/src/common/auth/permission.guard.spec.ts: the owner passes, a member without the key is refused and the denial writer is called once, and `members.manage` is decided by `isOwner`

### Implementation for User Story 5

- [X] T062 [US5] Write apps/backend/src/common/auth/require-permission.decorator.ts and permission.guard.ts, registered as the third `APP_GUARD` (research.md R6). On a refusal, insert into `permission_denials` in its own committed `withTenant` transaction, then throw 403 `permission_denied` with the key
- [X] T063 [US5] Put `@RequirePermission('members.manage')` on every route in apps/backend/src/modules/stores/members.admin.controller.ts, replacing the T055 inline owner check. Add the test-only probe route the T060 `settings.manage` case needs in apps/backend/test/support/permission-probe.module.ts, registered only in the e2e test module. Do not add a settings endpoint ahead of week 11
- [X] T064 [P] [US5] Make the frontend handle 403 `member_disabled`: apps/frontend/src/lib/api.ts already throws `ApiError`. apps/frontend/src/app/admin-routes.tsx then clears `['me']` and shows a disabled-account message from apps/frontend/src/features/admin/auth/messages.ts. A plain 403 `permission_denied` shows an inline "not allowed" notice

**Checkpoint**: constitution II's "rejected on every request" is covered by a passing test.

---

## Phase 8: User Story 6 - The store is found from its address (Priority: P3)

**Goal**: `{slug}.orderflow.com`, or `/s/{slug}` locally, resolves the store's public identity
only.

**Independent Test**: `GET /api/public/stores/runx` returns the identity. `nope` and a disabled
store get 404. The frontend resolver picks the storefront for both address forms.

### Tests for User Story 6

- [X] T065 [US6] Write apps/backend/test/public-stores.e2e-spec.ts: `runx` returns exactly the `PublicStore` fields, with no `storeCode`, `shippingFee`, or members. An unknown slug gets 404, a disabled store gets 404, and no session is needed. A signed-in member of A gets nothing extra from B's slug

### Implementation for User Story 6

- [X] T066 [US6] Write apps/backend/src/modules/stores/stores.public.controller.ts for `GET /public/stores/:slug` (`@Public()`, slug checked with `slugSchema`). It reads through `StoresService.findPublicBySlug`, which selects only the `PublicStore` columns from `stores` (readable through the select-all policy)

**Checkpoint**: every user story is independently functional.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T067 [P] Confirm apps/backend/src/infrastructure/sentry/instrument.ts and packages/shared/src/scrub.ts drop the `cookie`, `set-cookie`, and `x-csrf-token` headers and any `password` or `token` body field. Extend packages/shared/src/scrub.test.ts
- [X] T068 [P] Update apps/backend/AGENTS.md § Tenant isolation and § Migrations with the week-2 rule for every new store table (contracts/database.md § Rule for every later table), the two database URLs, and `db:app-user`
- [X] T069 [P] Update README.md local setup with `MIGRATION_DATABASE_URL`, `APP_DATABASE_PASSWORD`, and reading dev mail from apps/backend/var/mail/
- [ ] T070 Run quickstart.md end to end on a fresh `pnpm db:down -v && pnpm db:up`, including the browser steps in Arabic and English (SC-006). Time the two journeys by hand and record the results in quickstart.md: registration to the store's admin under 5 minutes including opening the confirmation email (SC-001), and invitation email to the store's admin under 2 minutes (SC-001a)
- [X] T071 Run the merge gate `pnpm lint && pnpm typecheck && pnpm test && pnpm test:db && pnpm test:e2e` and `pnpm --filter @orderflow/api db:drift`, and fix what fails
- [X] T072 Review the changed code for tenant isolation, transaction boundaries, and the audit trail (constitution § Governance). Record any finding as a task here
- [X] T073 Review finding: with `MAIL_URL` empty, production wrote every link to the container's disk. apps/backend/src/infrastructure/config/env.schema.ts now refuses to start in production without it, with a test in env.schema.spec.ts
- [X] T074 Review finding: the `/auth/me` loaded with the confirmation page could predate the confirmation, so "continue" bounced back to `/verify-email`. apps/frontend/src/features/admin/auth/verify-email-page.tsx refetches it first
- [X] T075 Implementation finding: a disabled member read as "no store" and was sent to create one. `Me.disabled` (contracts/http-api.md) routes them to the disabled notice (T064)
- [X] T076 Implementation finding: quickstart § 5 step 6 needs `/s/{slug}` to show the store or "not found". apps/frontend/src/features/storefront/store/ does that through `GET /public/stores/:slug`, and e2e/members-and-storefront.spec.ts covers it
- [X] T077 Follow-up: the main web bundle is 718 kB (226 kB gzipped) after week 2; the admin is already split out. Split Sentry and zod out of the first load before the storefront catalog (week 4). Done in week 12 (specs/012-release-candidate T040): the entry went from 526.60 kB / 169.76 kB gzip to 434.32 kB / 138.08 kB with Sentry in its own lazy chunk; zod stays, because the storefront forms need it

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup and blocks every story.
- **US1 (Phase 3)**: depends on Foundational. It is the MVP.
- **US2 (Phase 4)**: depends on Foundational. It can run beside US1, but both edit
  `auth.controller.ts` and `auth.service.ts`, so do them one after the other.
- **US3 (Phase 5)**:
  - Depends on Foundational.
  - The API half of scenario 12 (the cross-store e2e test) is in US4, because it needs the member endpoints.
  - T044 must land before any later week adds tables.
- **US4 (Phase 6)**: depends on US1, because an owner must exist.
- **US5 (Phase 7)**: depends on US4 (members and the owner-only routes).
- **US6 (Phase 8)**: depends on US1's T027 (`slugSchema`) and T031 (`StoresService`).
- **Polish (Phase 9)**: after every story wanted for the release.

### Story completion order

```text
Setup → Foundational → US1 ─┬─> US2
                            ├─> US4 ─> US5
                            ├─> US6
                            └─> US3
```

### Within each story

- Tests first, and they must fail before the code.
- Shared schemas, then migrations, then services, then controllers, then screens.

## Parallel Examples

**Setup**: T002, T003, T004, T008 together.

**Foundational**: T012, T013, T016, T020, T022 together. After them, T014, then T015, then
T017 → T018 → T019 → T021 → T023.

**US1**:

```text
T024 shared store tests   T025 db record rules   (parallel)
T027 shared store schemas T029 confirmation mail (parallel)
T032 register pages       T033 create-store page (parallel, after T030/T031 contracts are fixed)
```

**US3**: T041 and T042 together, then T043 and T044.

**US4**: T046, T047, T052, T053, T054 together. Then T055 → T056. Then T057 and T058 together.

## Implementation Strategy

### MVP first (User Story 1)

1. Phases 1–2. Settle the R1 risk first: T017 must pass before anything else depends on the
   auth store.
2. Phase 3. Stop and validate scenario 14 in Jest e2e and Playwright. A merchant can create a
   store, which is the week's output.

### Incremental delivery

1. US1 is the week's output.
2. Then US2 (staff can come back) and US3 (isolation, plan.md decision E-02).
3. Then US4 → US5 (employees, refusals).
4. Then US6 (address), then Polish.

If the week runs short, US6 moves to week 3 in the open (constitution workflow). US3 does not
move, because row-level security was promised for week 2.
