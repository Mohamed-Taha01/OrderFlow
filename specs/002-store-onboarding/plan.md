# Implementation Plan: Merchant Sign-up, Store Creation, and Store Access

**Branch**: `002-store-onboarding` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-store-onboarding/spec.md`

## Summary

A merchant registers with email and password, confirms the email, and creates a store. One
transaction writes the store, its default warehouse, and the owner membership. The owner
invites employees by a single-use emailed link and ticks their permissions from plan.md §10,
with four presets. Every admin request runs three checks: signed in, active member of an
active store, and holds the permission. A missing permission is written to the append-only
denial log.

Isolation has two layers. The API scopes every query by the caller's one membership. Under
that, PostgreSQL row-level security, forced on every table that has `store_id`, checks the
same thing for a non-owner login role, through a store setting that lasts one transaction. A
store is found from `{slug}.orderflow.com`, or from `/s/{slug}` locally, for its public
identity only.

Sign-in is our own, built on Nest's first-party `@nestjs/authentication` (cookie sessions,
email verification, password reset). Mail goes through `@nestjs/mail` (research.md R1–R3).

## Technical Context

**Language/Version**: TypeScript 6, Node 24

**Primary Dependencies**:

- Existing: NestJS 12.6, Prisma 7.10 (`@prisma/adapter-pg`), Zod 4 through Standard Schema.
- New in the backend: `@nestjs/authentication`, `@nestjs/mail`, `@nestjs/throttler`.
- Frontend: React 19, React Router 8, TanStack Query 5, React Hook Form + Zod, Zustand,
  shadcn/ui. No new frontend dependency.

**Storage**: PostgreSQL 17. New: tables for sign-in, a membership constraint, row-level
security on every store table, and the `orderflow_api` login role. Redis is not used by this
feature.

**Testing**:

- Jest: unit tests, the auth store contract, and e2e with supertest and `InMemoryMailTransport`.
- `pnpm test:db` against a real PostgreSQL.
- Vitest + React Testing Library for shared and frontend code.
- Playwright for scenario 14.

**Target Platform**: Linux containers behind Nginx and Cloudflare. Evergreen browsers, mobile
first for storefront visitors.

**Project Type**: web application: a pnpm monorepo with `apps/backend`, `apps/frontend`, and
`packages/shared`.

**Performance Goals**: pilot scale, one store at 30–50 orders a day and fewer than 10 staff.
Each admin request adds one membership read and one `set_config`. No other goal.

**Constraints**:

- Settings last one transaction only (they could otherwise leak through the pool).
- The session cookie is host-only on the admin origin.
- No secrets in migrations or in the browser.
- Mail never in logs, and phones and addresses never sent to Sentry (constitution VII).

**Scale/Scope**:

- 6 user stories and 34 functional requirements.
- About 8 admin screens: register, verify notice, sign-in, forgot, reset, accept invitation,
  create store, members.
- 15 endpoints.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Permissions, ownership, the slug and code checks, and token checks are all decided in the API and the database. The UI only shows what `GET /auth/me` returns | Pass |
| I. Transactions + history | Store creation, invitation, acceptance, and denial each run in one transaction. No order, line, shipment, or reservation status changes this week, so no status-history row is due | Pass |
| II. `store_id` + FK + index | The new store table `member_invitations` has them, with a composite FK to the membership (E-03). The auth tables are global and hold no store data | Pass |
| II. Scoped by membership; slug not authorization | The current store is the caller's single membership. Admin routes take no store id or slug. The slug is only used by `/api/public/stores/:slug` | Pass |
| II. RLS as second defense | FORCE RLS on every `store_id` table for `orderflow_app`. The API logs in as `orderflow_api`, NOBYPASSRLS. A test fails on any unprotected table | Pass |
| II. Disabled member rejected on every request | `ActiveMemberGuard` reads the membership on each request. The e2e test covers it | Pass |
| III. Inventory | Not touched. The default warehouse comes from the week-1 trigger | Pass |
| IV. Append-only | `permission_denials` gets insert-only rows, with week-1 grants. Invitations are never deleted (no DELETE grant) | Pass |
| V. Scenarios as contract | Scenario 14 passes this week (e2e and Playwright). Scenario 12 gets database and API tests now, with full verification in week 12. Week-1 pending scenarios stay pending | Pass |
| VI. Narrow scope | The invitation is the narrow form of E-12: no invitation list, no second store, no custom message. No billing, approval, or platform admin | Pass (plan.md E-12, E-13 appended) |
| VII. Privacy | The scrub list in `packages/shared` already covers auth headers and cookies. Mail uses the file and in-memory transports, never `LogMailTransport`. Passwords and tokens are stored hashed only | Pass |
| VII. Locale | Every new screen uses `messages.ts` (ar/en) and logical classes. Mail templates exist in ar and en | Pass |
| Stack | NestJS first-party packages only. No stack part replaced | Pass |
| Spec Kit / no empty folders | Modules `auth` and `stores`; `common/tenant`, `common/auth`, `common/errors`; frontend `features/admin/auth`, `features/admin/stores`, `features/admin/members`. Storefront routes stay empty until week 4 | Pass |

**Post-design re-check (after Phase 1)**: still passes. Two design points were checked against
the principles:

- `find_invitation` is a `SECURITY DEFINER` function that reads one table without the store
  context. It returns only `(id, store_id)` for a valid token hash, and every following read
  and write runs under `withTenant`. Constitution II holds.
- `UNIQUE(user_id)` on memberships is additive (E-01) and matches the pilot rule in §13.1.

## Project Structure

### Documentation (this feature)

```text
specs/002-store-onboarding/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R12: auth choice, sessions, mail, invitations, RLS, address
├── data-model.md        # additive changes, new tables, policies, roles
├── quickstart.md        # validation guide
├── contracts/
│   ├── http-api.md      # 15 endpoints, error shape, Me / MemberSummary / PublicStore
│   ├── shared.md        # permissions, presets, schemas in @orderflow/shared
│   └── database.md      # roles, store context, rule for every later table
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── permissions.ts (+ .test.ts)   # keys, presets
├── auth.ts (+ .test.ts)          # email, password, sign-in schemas
├── store.ts (+ .test.ts)         # slug, store code, reserved slugs, PublicStore
└── members.ts                    # add/update member schemas, Me, MemberSummary

apps/backend/
├── prisma/
│   ├── schema.prisma                         # users columns, member_invitations, auth_* tables
│   └── migrations/
│       ├── <ts>_auth_tables/                 # Prisma-generated
│       ├── <ts>_auth_rules/                  # hand-written: membership CHECK/trigger/unique, invitation rules, grants
│       └── <ts>_rls/                         # hand-written: app_store_id(), policies, find_invitation
├── prisma.config.ts                          # MIGRATION_DATABASE_URL
├── scripts/ensure-app-user.ts                # creates/updates orderflow_api
├── var/mail/                                 # dev mail output (gitignored)
├── src/
│   ├── infrastructure/
│   │   ├── config/env.schema.ts              # + MIGRATION_DATABASE_URL, APP_DATABASE_PASSWORD, MAIL_URL, MAIL_FROM, APP_URL
│   │   └── mail/mail.module.ts               # transport from MAIL_URL
│   ├── common/
│   │   ├── tenant/with-tenant.ts             # withTenant, withUser (db test in test/db/)
│   │   ├── auth/                             # active-member.guard, permission.guard, decorators, current-member
│   │   └── errors/                           # error shape, Prisma P2002 → 409 fields
│   └── modules/
│       ├── auth/
│       │   ├── auth.module.ts
│       │   ├── auth.controller.ts            # /api/auth/*
│       │   ├── auth.service.ts               # register, sign-in, me
│       │   ├── prisma-authentication.store.ts # contract test in test/db/
│       │   ├── user-session.provider.ts      # SessionCookieProvider → user
│       │   ├── mail/                         # confirmation, reset mailables + ar/en templates
│       │   └── auth.schemas.ts
│       └── stores/
│           ├── stores.module.ts
│           ├── stores.admin.controller.ts    # POST /api/admin/stores
│           ├── stores.public.controller.ts   # GET /api/public/stores/:slug
│           ├── stores.service.ts
│           ├── members.admin.controller.ts   # /api/admin/members
│           ├── members.service.ts            # add, update, invite, accept
│           ├── member-rules.ts (+ spec)      # pure: owner locked, permission subset
│           └── mail/                         # invitation mailable + ar/en templates
└── test/
    ├── scenario-14-merchant-creates-store.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts
    ├── members.e2e-spec.ts
    ├── support/                              # e2e global setup (orderflow_e2e), env, csrf, mail helpers
    └── db/
        ├── row-level-security.db-spec.ts
        ├── with-tenant.db-spec.ts
        ├── prisma-authentication-store.db-spec.ts
        ├── scenario-12-tenant-isolation.db-spec.ts
        └── support/db.ts                     # asApp(client, storeId?)

apps/frontend/src/
├── app/
│   ├── router.tsx                            # admin or storefront by store-address
│   ├── admin-routes.tsx                      # lazy; protected routes by GET /auth/me
│   └── layouts/admin-layout.tsx
├── lib/store-address.ts (+ test)
└── features/admin/
    ├── auth/      register, verify-email, sign-in, forgot, reset, accept-invitation pages; api.ts; messages.ts
    ├── stores/    create-store page; api.ts; messages.ts
    └── members/   members page, member form with presets; api.ts; messages.ts

e2e/scenario-14-merchant-creates-store.spec.ts
infra/nginx/nginx.conf                         # server_name app + wildcard
.env.example                                   # new variables (quickstart.md)
```

**Structure Decision**: This uses the existing modular-monolith layout from
`apps/backend/AGENTS.md` and `apps/frontend/AGENTS.md`.

- **Backend**: two business modules arrive, `auth` and `stores`. Members live inside `stores`,
  because a membership is part of a store and is managed only by its owner. The `common/`
  pieces arrive with their first user, as planned for week 2.
- **Frontend**: admin features are split by area, and storefront routes stay empty until
  week 4.

## Complexity Tracking

No constitution violation needs justification. The record below exists because each point
adds a moving part.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Second database login (`orderflow_api`) and `MIGRATION_DATABASE_URL` | RLS is bypassed by the table owner, so the API must not be the owner (E-02, E-05) | Running the API as owner would make RLS decorative |
| `find_invitation` SECURITY DEFINER function | The invitation link arrives before any store is known | Dropping RLS on `member_invitations` would leave a store table outside the second defense |
| Prisma implementation of the auth stores | `@nestjs/authentication` ships Drizzle and TypeORM examples only | Adding Drizzle or TypeORM beside Prisma would put two data layers in one app |
