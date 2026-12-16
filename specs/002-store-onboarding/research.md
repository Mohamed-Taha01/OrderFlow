# Research: Merchant Sign-up, Store Creation, and Store Access

Phase 0 for [plan.md](./plan.md). Each entry is a decision with its reason and the
alternatives that were rejected. Library facts come from the NestJS documentation
(`docs.nestjs.com`, read 16 Dec 2026). The installed `@nestjs/common` is 12.6.3.

## R1. Sign-in: our own accounts on `@nestjs/authentication`, not a managed provider

**Decision**: Accounts, passwords, sessions, email confirmation, and password reset run inside
the API through Nest's first-party `@nestjs/authentication`. The `users` table stays ours, and
the package's session and email-token stores are implemented on Prisma in our database.

**Rationale**:

- **The package already does most of the work.** It provides scrypt password hashing with OWASP
  parameters and `needsRehash()`. It provides cookie sessions where only a SHA-256 of the token is
  stored. Email verification (`EmailVerificationService`, single-use, 24 h) and password reset
  (`PasswordResetService`, single-use, 1 h, ends every session) are built in, along with
  `@Authenticate({ verifiedEmail: true })` and `@CurrentUser()`. A managed provider would save
  little extra time.
- **Isolation stays in one place.** The constitution puts isolation in PostgreSQL row-level
  security under our own application role. A managed provider such as Supabase Auth or Clerk
  brings its own user table and its own token format, which we would have to map onto
  memberships and keep in sync. With our own users and memberships, one transaction creates the
  store, the warehouse, and the owner (FR-009). Disabling a member takes effect on the next
  request (FR-020), because every request already reads the membership from our database.
- **The invitation flow (E-12) is ours either way.** No provider's invitation matches "single-use,
  72 h, confirms the email, sets the password, one store". With our own accounts, the
  invitation is one small table and one endpoint (R4).
- **No new service in local development or CI.** Tests run against Docker PostgreSQL and an
  in-memory mail transport. A provider would need its emulator, or network access and secrets,
  in CI.
- **Cost and data.** It is free, and staff emails stay in the store's own database. That
  matches plan.md §22 rule 4: use a managed service only where it saves time without weakening
  store isolation.
- **What plan.md §10 means here.** "Password reset goes through the auth provider" is satisfied:
  the provider is this module, and the app writes no reset logic of its own.

**Alternatives considered**:

- *Supabase Auth*: has hosted email confirmation, reset, and invites. Rejected because its
  users live in its own `auth` schema. Bringing our RLS under its JWT roles, or syncing its
  users into ours, is more work than the module. It also adds a second stack to local
  development.
- *Clerk / Auth0*: polished screens, but they cost money once past free tiers, their Arabic
  right-to-left emails and pages are limited, the data sits outside the store's database, and
  e2e tests need their test mode.
- *`@nestjs/passport` + JWT in the browser*: a token in browser storage is open to XSS and
  cannot be revoked before it expires. We still need a database check on every request, so a
  JWT gives no benefit here.
- *Hand-written hashing, sessions, and tokens*: more security-sensitive code with no gain over a
  maintained first-party module.

**Risk**: the documentation shows Drizzle and TypeORM stores, not a Prisma one. Mitigation: the
first implementation task builds the Prisma store and runs the package's
`authenticationStoreContract()` from `@nestjs/authentication/testing` against it before any
endpoint is built on top. Refresh tokens, access tokens, magic links, MFA, OIDC, and passkeys are
turned off, so only the session and email-token stores are needed.

## R2. Session cookie and CSRF

**Decision**: Cookie sessions with absolute lifetime 14 days and idle lifetime 3 days. The
cookie is `__Host-sid` (HttpOnly, Secure, SameSite=Lax). In production the admin is served at
`app.orderflow.com`, the same origin as its `/api` (Nginx proxies it). Local development keeps
the same origin through the Vite proxy, and sets `cookie.secure: false` on plain HTTP. CSRF
protection is on: `app.enableCsrfProtection()` (Nest ≥ 12.1).

**Finding during implementation**: `enableCsrfProtection({ trustedOrigins })` issues no token.
It rejects a state-changing request whose `Origin` is not trusted or whose `Sec-Fetch-Site` is
`cross-site`, and lets through requests that carry neither header (server-to-server clients).
So the frontend sends no CSRF header, the API e2e tests need no token helper, and the browser
must use `APP_URL`'s origin: Playwright opens `http://localhost:5173`, not `127.0.0.1`.

**Rationale**: `__Host-` binds the cookie to the admin host. A storefront subdomain such as
`runx.orderflow.com` never receives it, and the slug cannot carry a session (FR-026). Sessions
are rows in the database, so sign-out and password reset end them immediately.

**Alternatives considered**: a cookie shared across `*.orderflow.com` was rejected, because it
leaks the admin session to every store subdomain. Sessions in Redis were rejected: Redis would
be faster, but it adds a second store with a different backup story. At 30–50 orders a day the
database read is not a cost.

## R3. Email: `@nestjs/mail`

**Decision**: `MailModule` in `infrastructure/mail`. The transport comes from `MAIL_URL`:

- An `smtp://` URL uses `SmtpTransport` in production. The provider is picked at deploy time.
- An empty value uses `FileMailTransport` writing `.eml` files to `apps/backend/var/mail`
  (gitignored) in development.
- Tests override it with `InMemoryMailTransport`.

Three mailables: email confirmation, employee invitation, and password reset. Each has an `ar`
and an `en` template, chosen by locale. Mail is sent after the transaction commits. A failed
send is reported to Sentry, and the person can ask for a new link, since every flow has a
resend action.

**Rationale**: it is first-party, needs no SDK, and has `assertSent()` and `link()` test helpers
that make the e2e tests simple. `LogMailTransport` is not used, because it writes links into
logs.

**Alternatives considered**: a transactional outbox (`@nestjs/outbox`) was rejected for this
week. With resend available, a lost email costs one click. The outbox is the upgrade if
delivery becomes a problem, and it is recorded in the complexity table only if it is added.

## R4. Employee invitation (E-12)

**Decision**: a new store-scoped table `member_invitations` belonging to the membership. It
holds the SHA-256 of a 32-byte random token, `expires_at` (+72 h), `used_at`, and `revoked_at`.

- Adding an employee creates the user (email only, no password), the membership, and the
  invitation in one transaction, then sends the email.
- Resending revokes every open invitation of that membership and creates a new one.
- Accepting, in one transaction: lock the invitation row, check that it is unused, unrevoked,
  and unexpired, and that the membership and store are active. Hash the password with the
  module's `PasswordHasher`, set `password_hash` and `email_verified_at`, and mark the
  invitation used. Then `SignInService.signIn()`.

"Invited" is derived: the user has no `password_hash`. The sign-in lookup only accepts a user
with a password, so FR-018b needs no extra state.

**Rationale**: the module's email tokens cover verification and reset with fixed lifetimes. A
separate table keeps the 72 h rule, the revoke-on-resend rule, and the store link explicit and
testable.

**Alternatives considered**: reusing the password-reset link was rejected. Its 1 h lifetime
does not match the 72 h decision, and a reset is not tied to a membership. A
`membership_status = Invited` value was rejected: it would reshape the week-1 enum, and the
missing password already says it.

## R5. One account, one store (FR-012, FR-018)

**Decision**: add `UNIQUE (user_id)` on `store_memberships`. The API's current store is the
caller's single membership. Admin URLs carry no store identifier.

**Rationale**: the database closes the race where two store creations by one account run at
the same moment. With no store in the URL, nothing a caller sends can point a request at
another store (FR-019). Lifting the rule after the pilot means dropping one index and adding a
store picker.

**Alternatives considered**: a store id in every admin path, checked against the memberships,
was rejected. It is more surface to get wrong for a rule the pilot does not need.

## R6. Request checks: three global guards in order

**Decision**: registered as `APP_GUARD` in this order:

1. `@nestjs/authentication`'s guard: the person is signed in. Routes opt out with `@Public()`.
2. `ActiveMemberGuard` (`common/auth`): loads the caller's membership with its store through
   `withUser`. It refuses 403 when there is no membership, the membership is `Disabled`, or the
   store is `Disabled`. It puts `{ userId, storeId, membershipId, isOwner, permissions }` on the
   request. Routes before a store exists use `@NoStoreRequired()`.
3. `PermissionGuard`: `@RequirePermission('settings.manage')`. The owner always passes. A miss
   inserts a `permission_denials` row in its own `withTenant` transaction, which commits even
   though the request fails, then returns 403. `members.manage` is checked as `isOwner` (plan.md
   §10). A denial of it is still logged under that key.

**Rationale**: the guards match the `common/auth` layout in AGENTS.md, and the disabled check
runs on every request (constitution II). The guard is written by hand because the decision
needs the store membership and must write the denial row inside the tenant transaction.

**Alternatives considered**: `@nestjs/authorization` policies were rejected. They would work,
but a `can()` that returns false emits no event, so a denial log needs the same custom code. A
policy class per permission key adds a layer for a flat list of keys. They can be reconsidered
when a rule depends on the record itself (the different-reviewer rule, week 9).

## R7. Row Level Security and the per-request store (E-02)

**Decision**: one hand-written migration `rls`:

- Helper functions `app_store_id()` and `app_user_id()` read
  `nullif(current_setting('app.store_id', true), '')::uuid`, and the same for `app.user_id`.
  They are `STABLE`.
- Every table with a `store_id` column, found by a loop over `information_schema`, gets
  `ENABLE` and `FORCE ROW LEVEL SECURITY` and one policy for `orderflow_app`:
  `USING (store_id = app_store_id()) WITH CHECK (store_id = app_store_id())`.
- `store_memberships` also lets a member read their own row:
  `USING (store_id = app_store_id() OR user_id = app_user_id())`. Writes still need the store.
- `stores`: SELECT is open, because the public slug lookup reads identity only. INSERT and
  UPDATE need `id = app_store_id()`.
- Global tables (`users`, session and email-token tables) have no RLS. `member_invitations` has `store_id` and the store policy; the accept path finds it through `find_invitation` (data-model.md).
  They hold no store data except through a membership, and they are read only through the auth
  service.
- `common/tenant/with-tenant.ts`: `withTenant(storeId, fn)` and `withUser(userId, fn)` open a
  Prisma interactive transaction and run `SELECT set_config('app.store_id', $1, true)`
  (transaction-local), then `fn(tx)`.
- Store creation generates the store id in the API, so it sets `app.store_id` before inserting
  the store. The week-1 warehouse trigger and the owner membership then pass the policies in
  the same transaction.

**Login role**: `orderflow_api`, `LOGIN`, member of `orderflow_app`, `NOBYPASSRLS`, not the
table owner. It is not created in a migration, because migrations would then carry its
password. `apps/backend/scripts/ensure-app-user.ts` creates the role, or updates its password,
from `APP_DATABASE_PASSWORD` over `MIGRATION_DATABASE_URL`. It runs after
`prisma migrate deploy` in development, in the database test setup, and in the production
deploy step.

- `DATABASE_URL` becomes the `orderflow_api` connection.
- `prisma.config.ts` reads `MIGRATION_DATABASE_URL` (owner) for migrate and drift.

**Rationale**: FORCE plus a non-owner login means a forgotten `where store_id` returns nothing
instead of another store's rows (constitution II). Transaction-local settings cannot leak
through Prisma's pool (AGENTS.md). A test asserts that every table with `store_id` has forced
RLS, so next week's tables cannot skip it.

**Test impact**: the local owner `orderflow` is a superuser, which bypasses RLS, so factories
keep working unchanged. `asApp(client, storeId?)` in `test/db/support/db.ts` also sets
`app.store_id`. The week-1 tests that call `asApp` pass the store they work on.

**Alternatives considered**: a policy that reads a session-level setting was rejected because
the setting leaks through the pool. One policy per table written by hand was rejected: it is
easy to forget, which the loop plus the test prevents. RLS on `users` was rejected, because
sign-in must find the user before any store is known.

## R8. Store address and the two surfaces

**Decision**:

- The admin lives on `app.orderflow.com`, plus `localhost:5173` in development.
- A store is `{slug}.orderflow.com`, or `/s/{slug}` in development.
- `GET /api/public/stores/:slug` returns `{ name, slug, logoUrl, primaryColor,
  defaultLanguage }`. An unknown or disabled store gets 404 (FR-024, FR-025).
- The frontend's `lib/store-address.ts` reads `location` and returns
  `{ surface: 'admin' } | { surface: 'storefront', slug }`. `VITE_PLATFORM_DOMAIN` gives the
  base domain. `router.tsx` picks the admin or storefront routes from it.
- This week the storefront routes hold no pages. Week 4 adds them. The resolver and the public
  endpoint are tested now.
- Nginx gets `server_name app.orderflow.com *.orderflow.com`. Cloudflare's wildcard DNS is a
  deploy step.

**Reserved slugs**: `www`, `api`, `admin`, `app`, `s`, `static`, `assets`, `mail`, kept in
`packages/shared` and checked by the shared store schema.

**Alternatives considered**: putting the admin under `/admin` on each store subdomain was
rejected. Registration happens before a store exists, and the `__Host-` cookie would then be
per store.

## R9. Shared contract (`packages/shared`)

**Decision**: new files.

- `permissions.ts`: `PERMISSION_KEYS` (the 17 keys of plan.md §10), the `PermissionKey` type,
  and `PERMISSION_PRESETS`, as in the spec's assumptions.
- `auth.ts`: `emailSchema` (trimmed, lowercased) and `passwordSchema` (10–128 characters, per
  OWASP length guidance, with no composition rules).
- `store.ts`: `slugSchema`, `storeCodeSchema` (uppercased before the check), `RESERVED_SLUGS`,
  and `createStoreSchema`.
- `members.ts`: `addMemberSchema`, `updateMemberSchema`.

Response types `Me`, `MemberSummary`, and `PublicStore` live beside them.

**Rationale**: the frontend and backend must agree on these (AGENTS.md "Shared contract",
FR-014, FR-028).

## R10. Abuse limits

**Decision**: `@nestjs/throttler` with in-memory storage on the public auth routes:

- register, sign-in, forgot-password, resend: 5 per minute per IP
- sign-in: also 10 per 15 minutes per email key

**Rationale**: the pilot runs one API instance. If a second instance comes, a Redis storage is
a configuration change. The module's own documentation leaves password-guessing limits to the
app.

## R11. Errors the forms can show

**Decision**: `common/errors` defines one response shape, `{ code, message, fields? }`.

- A unique violation on `stores.slug` or `stores.store_code` (Prisma `P2002`, constraint name)
  maps to 409 with `fields: { slug: 'taken' }` or `{ storeCode: 'taken' }`.
- Zod failures map to 400 with field paths.
- The frontend shows the field messages from `messages.ts` (Arabic by default).

**Rationale**: FR-011 asks for field-by-field reporting. The database constraint, not a
pre-check, decides who wins the race (SC-002).

## R12. Tests this week

| What | Where | Kind |
|---|---|---|
| Prisma auth store contract, `withTenant` setting scope | `test/db/prisma-authentication-store.db-spec.ts`, `test/db/with-tenant.db-spec.ts` | `pnpm test:db` (they need the migrated database, so not `pnpm test`) |
| RLS on every store table, cross-store reads and writes as `orderflow_app`, no context = no rows, owner-only memberships | `test/db/scenario-12-tenant-isolation.db-spec.ts`, `test/db/row-level-security.db-spec.ts` | `pnpm test:db` |
| `UNIQUE(user_id)`, invitation token rules | `test/db/record-rules.db-spec.ts` (extended) | `pnpm test:db` |
| Register → verify → create store → admin; same slug/code refused; concurrent slug | `test/scenario-14-merchant-creates-store.e2e-spec.ts` | Jest e2e, InMemoryMailTransport |
| Disabled member's next request refused; denial row written; invite → accept → permissions | `test/members.e2e-spec.ts` | Jest e2e |
| Cross-store request with a known id | `test/scenario-12-tenant-isolation.e2e-spec.ts` | Jest e2e |
| Shared schemas, presets | `packages/shared/src/*.test.ts` | Vitest |
| Forms, RTL/LTR, store-address resolver | `apps/frontend/src/**/*.test.tsx` | Vitest + RTL |
| Scenario 14 in the browser | `e2e/scenario-14-merchant-creates-store.spec.ts` | Playwright, reads the `.eml` link |
