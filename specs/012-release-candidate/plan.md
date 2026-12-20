# Implementation Plan: Release Candidate — Store Identity, Isolation, and Acceptance

**Branch**: `012-release-candidate` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/012-release-candidate/spec.md`

## Summary

Week 12 turns the finished order cycle into a release candidate for the week-13 pilot. It has
four parts.

- **Store identity** (`settings.manage`), moved from week 11:
  - Five nullable columns on `stores`: `description`, `contact_phone`, `contact_email`,
    `contact_address`, and `logo_storage_key` (R1). The migration adds CHECKs, grants UPDATE on
    the new columns, and revokes UPDATE on `slug`, `currency`, and `timezone` (R2).
  - The week-11 `PATCH /api/admin/settings` also takes the identity fields, so there is still
    one route and one guard. The page gets a second form card (R3).
  - The logo is its own action, `PUT`/`DELETE /api/admin/settings/logo`. It uses the
    product-photo upload pattern, so a failed save leaves no orphan file (R4).
  - One shared schema validates the form and the API. The phone uses the shared `+20` rule
    (R5, R6).
  - The storefront reads the new fields from the existing public store route. The footer gains
    the description and a contact block with call, WhatsApp, email, and address (R7).
  - The new keys are scrubbed from error reports (R8).
- **Isolation**: three automated checks.
  - A route inventory built from Nest metadata fails on any route that is not classified (R9).
  - A table of cross-store cases covers every route. Each case checks a fingerprint of store B
    before and after, so "writes nothing" means the same thing for every route (R10).
  - One sweep proves that a disabled member is refused on every admin route (R11).
  - Separately, the RLS test also checks the text of each policy and actual cross-store reads
    and writes (R12).
- **Acceptance**:
  - A scenario coverage table for scenarios 1–15, with the gaps listed and closed (R13).
  - A guard test fails on any skipped scenario test.
  - A Playwright flow takes one order through the whole cycle (R14).
- **Fixes**:
  - Carried-over walk-throughs and timings: done, or moved to week 13 in the open (R16).
  - The storefront first-load size is measured and trimmed (R15).
  - Loading and error states are checked on every page of the order cycle (R17).
  - Defects that the new tests reveal are fixed here.

## Technical Context

**Language/Version**: TypeScript 6, Node 24. SQL on PostgreSQL 17.

**Primary Dependencies**:

- Backend: NestJS 12 with `@nestjs/platform-express`, `@nestjs/storage` (photos disk, reused for
  the logo), and Prisma 7.10. Zod 4 through Standard Schema. `DiscoveryService` and
  `MetadataScanner` from `@nestjs/core` are used for the route inventory, in tests only.
- Frontend: React 19, React Router, TanStack Query 5, React Hook Form, Zod, Tailwind, and the
  existing shadcn/ui components.
- **No new dependency.**

**Storage**: PostgreSQL 17 and the existing photos disk.

- One migration, `store_identity`: five columns, seven CHECKs, and a grant and a revoke.
- No new table, index, function, or policy.
- Redis is not used.

**Testing**:

- Vitest:
  - shared: identity fields in `storeSettingsUpdateSchema`, `whatsappLink`, and the new scrub
    keys;
  - frontend: the settings page identity card and logo, the storefront layout footer and contact
    block, and loading or error tests for any page that still lacks them.
- `test:db`:
  - `row-level-security.db-spec.ts`: the policy text, plus cross-store SELECT and UPDATE as
    `orderflow_app` on every store-scoped table;
  - `record-rules.db-spec.ts`: the identity CHECKs and the revoked columns;
  - `scenario-files.db-spec.ts`: no skipped test anywhere.
- API e2e as `orderflow_api`:
  - `route-inventory.e2e-spec.ts`: classification and the disabled-member sweep;
  - `scenario-12-route-isolation.e2e-spec.ts`: the case table and the fingerprint;
  - `settings.e2e-spec.ts`: extended with identity and the logo;
  - `public-stores.e2e-spec.ts`: the new public fields, and nothing private.
- Playwright:
  - `e2e/full-order-cycle.spec.ts`;
  - `e2e/store-identity.spec.ts`: identity saved in the admin and seen on the storefront in
    Arabic and English.

**Target Platform**: Linux containers behind Nginx and Cloudflare. Customers use phones on mobile
data. The owner uses a phone or a desktop.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-001: a complete identity can be set in under 3 minutes.
- The public store read stays one indexed lookup by slug.
- Storefront first load: measured and recorded, with no admin code (R15).

**Constraints**:

- The store comes from the session only.
- Settings answers are `Cache-Control: no-store`.
- Contact details are public on the storefront but never in error reports or logs.
- §5.2 binding: no banner, no social links, no new workflow.

**Scale/Scope**:

- 6 user stories and 27 functional requirements.
- Routes: 2 new (`PUT`/`DELETE …/settings/logo`) and 3 changed (`GET`/`PATCH …/settings`,
  `GET /public/stores/:slug`).
- 1 migration and 0 new pages. The settings page gains a card; the storefront footer gains a
  block.
- Every existing route gains an isolation case and a disabled-member probe.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Identity is validated and stored on the server; the storefront only shows it | Pass |
| I. One transaction + history | Identity save and logo swap each run in one `withTenant` transaction. Neither is a status, stock, or reservation change, so there is no history row (as in week 11) | Pass |
| II. `store_id` + FK + index | No new table. The columns sit on `stores` itself | Pass |
| II. Scoped; slug not authorization | The store comes from `@Member()` on the settings and logo routes; unknown keys are stripped; R10 proves this for every route | Pass |
| II. RLS | `stores_update` limits writes to `app_store_id()`. R12 strengthens the RLS test to the policy text and real cross-store access | Pass |
| II. Disabled member | R11 sweeps every admin route | Pass |
| III. Inventory integrity | No stock change. The full-cycle flow checks reserved at confirmation and physical at handover | Pass |
| IV. Append-only | Denials are written by the existing guard. No append-only table is touched otherwise | Pass |
| V. Scenarios | Coverage table for 1–15; no skipped scenario test (guarded); the cycle flow runs in Playwright; database rules are tested on a real PostgreSQL | Pass |
| VI. Narrow scope | Identity limited to §5.1 and §12.1; no banner, social links, or second color | Pass |
| VII. Privacy | Contact keys scrubbed (R8); the phone stored in E.164 with the shared schema | Pass |
| VII. Locale | Arabic and English text in `messages.ts`; logical classes; the store's default language applies only without a visitor choice | Pass |
| Stack | Locked stack only; no new dependency | Pass |
| No empty folders | `common/uploads/` arrives with the shared upload interceptor (R4), which two controllers use | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Four design points were tested
against the principles and AGENTS.md:

- **Contact details are on `stores`, which has an open read policy.** This is deliberate. The
  storefront resolves a store before any tenant is known, and only public identity columns are
  selected for `PublicStore`. The test in R12 documents the exception.
- **The route inventory lives in tests, not in the app.** No runtime registry is added, and the
  app is unchanged.
- **The fingerprint reads through the owner pool.** It is a test of the API role, not by it.
- **The upload interceptor moves to `common/uploads/`.** Two features need it, so it cannot stay
  in `catalog`.

## Project Structure

### Documentation (this feature)

```text
specs/012-release-candidate/
├── spec.md
├── plan.md                 # this file
├── research.md             # R1–R17
├── data-model.md           # migration store_identity, logo lifecycle
├── quickstart.md           # gate, inventory check, manual walk-throughs, results
├── scenario-coverage.md    # scenarios 1–15 × layer (during implementation, R13)
├── contracts/
│   ├── http-api.md
│   └── shared.md
├── checklists/requirements.md
└── tasks.md                # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── store.ts (+ .test.ts)                     # identity fields, StoreSettings, PublicStore, whatsappLink
└── scrub.ts (+ .test.ts)                     # contact keys

apps/backend/
├── prisma/schema.prisma                      # Store: five columns
├── prisma/migrations/…_store_identity/       # columns, CHECKs, grant, revoke
├── src/common/uploads/image-upload-errors.ts # moved from catalog (413/415 mapping)
├── src/modules/catalog/product-images.admin.controller.ts   # imports it
├── src/modules/stores/
│   ├── settings.admin.controller.ts          # GET/PATCH widened; PUT/DELETE logo
│   ├── stores.service.ts                     # settings view, identity update, logo swap, public fields
│   └── stores.module.ts                      # photos disk
└── test/
    ├── route-inventory.e2e-spec.ts           # R9, R11
    ├── scenario-12-route-isolation.e2e-spec.ts   # R10
    ├── settings.e2e-spec.ts                  # identity, logo
    ├── public-stores.e2e-spec.ts             # new public fields
    ├── support/
    │   ├── routes.ts                         # discovery → keys + metadata
    │   ├── isolation-cases.ts                # ISOLATION_CASES, STORELESS_ROUTES
    │   ├── two-stores.ts                     # seed every area in A and B
    │   └── fingerprint.ts                    # store B hash
    └── db/
        ├── row-level-security.db-spec.ts     # policy text, cross-store access
        ├── record-rules.db-spec.ts           # identity CHECKs, revoked columns
        └── scenario-files.db-spec.ts         # no skipped tests

apps/frontend/src/
├── app/layouts/storefront-layout.tsx (+ .test.tsx)   # description, contact block
├── features/admin/settings/
│   ├── api.ts                                # useUploadLogo, useRemoveLogo
│   ├── messages.ts                           # identity text
│   ├── settings-page.tsx (+ .test.tsx)       # two cards
│   └── components/
│       ├── identity-form.tsx
│       └── logo-field.tsx
├── features/storefront/catalog/messages.ts   # contact block text
└── main.tsx                                  # Sentry init after first paint (R15, if needed)

e2e/
├── full-order-cycle.spec.ts
└── store-identity.spec.ts
```

**Structure Decision**: identity stays in the `stores` module, which owns the table. On the
frontend it stays in `features/admin/settings`, which owns the page. The logo uses the photos disk
and the upload rules from catalog. Its interceptor moves to `common/uploads` so that `stores`
does not import `catalog`. All the isolation work is test code under `apps/backend/test/`, and
the app gains no runtime registry. The storefront change is confined to the layout that already
renders identity.

## Complexity Tracking

No constitution violation needs justification. The points below are choices to revisit.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Route inventory from Nest metadata (R9) | FR-018: a route without an isolation case must fail the build | A hand-written list is the thing that forgets a route |
| Store fingerprint over every store-scoped table (R10) | FR-015: "writes nothing" checked identically for about 80 routes | A count query per route is long and misses updates |
| `logo_storage_key` column (R1) | Deleting the replaced file needs its key | Parsing the URL ties the code to the disk driver's URL format |
