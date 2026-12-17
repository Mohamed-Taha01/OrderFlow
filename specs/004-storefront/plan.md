# Implementation Plan: Storefront Browsing

**Branch**: `004-storefront` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-storefront/spec.md`

## Summary

A customer opens `{slug}.orderflow.com`, or `/s/{slug}` locally, with no sign-in. They:

- see the store's name, logo, and color;
- browse its for-sale products in a 24-per-page grid, with stock first and sold-out last;
- filter by category, or search names with Arabic-aware matching;
- open a product, choose a size and color, and see that pair's price, photos, and stock label.

The page reads Arabic right to left by default and English left to right, and each store
remembers its language on the device.

This week has no schema change. Three public read endpoints join the week-2 store lookup under
`/api/public/stores/:slug`. Each resolves the active store from the slug, then reads inside
`withTenant(store.id)`, so RLS guards the storefront exactly as it guards the admin (research.md
R1).

The API decides:

- what is for sale,
- each variant's price,
- a stock label: `in_stock`, `low` with `left` at or below the store's low-stock threshold, or
  `sold_out`.

Physical and reserved quantities never leave the server (R5). Filtering, sorting, and paging
run as unit-tested pure functions over one store's catalog. The pilot store carries fewer than
300 SKUs, and the SQL upgrade path is written down (R3).

## Technical Context

**Language/Version**: TypeScript 6, Node 24

**Primary Dependencies**:

- Backend: NestJS 12.6 (`@nestjs/platform-express`), Prisma 7.10, Zod 4 through Standard
  Schema, and `@nestjs/throttler` (already installed in week 2).
- Frontend: React 19, React Router 8, TanStack Query 5, Zustand, Tailwind, shadcn/ui.
- No new dependency anywhere.

**Storage**:

- PostgreSQL 17, read only this week, with no migration (data-model.md).
- Photos stay on week 3's disk.
- Redis is not used.

**Testing**:

- Vitest: the shared `storefront.ts`; the frontend home page, product page, brand color, and
  per-store locale.
- Jest unit: `storefront-rules.spec.ts`.
- API e2e against the real test database as `orderflow_api`:
  - new `storefront.e2e-spec.ts`,
  - extended `scenario-12-tenant-isolation.e2e-spec.ts`.
- `test:db`: unchanged and still green.
- Playwright: `e2e/first-milestone-storefront.spec.ts` (research.md R14).

**Target Platform**: Linux containers behind Nginx and Cloudflare. The storefront targets mobile
browsers first (Android Chrome, iOS Safari), then desktop.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-002: the first page is readable within 3 s on a mid-range phone over "Fast 4G".
- One indexed query per request inside one store's rows, a few hundred rows at pilot scale.
- Admin code is never downloaded by the storefront (the existing lazy split).

**Constraints**:

- No public body carries physical or reserved quantity, SKU, status, or any id beyond those of
  the product, variant, category, and photo (FR-024).
- `left` is sent only at or below the threshold.
- Prices travel as 2-decimal strings.
- `Cache-Control: no-cache` on catalog reads.
- 300 requests per minute per IP on public routes.

**Scale/Scope**:

- 5 user stories and 28 functional requirements.
- 3 new endpoints, plus the existing store lookup.
- 3 storefront screens: the grid with category and search, the product page, and the not-found
  page, plus a storefront layout.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | For sale, variant price, card price, availability, and the stock label are computed in the API (R4–R6). The browser formats and renders. No price or quantity is accepted from the customer; there is no write at all | Pass |
| I. Transactions + history | No write this week, so no status change and no history row is due. Each read runs in one `withTenant` transaction | Pass |
| II. `store_id` + FK + index | No new table or column | Pass |
| II. Scoped by store; slug not authorization | The slug only resolves the active store; every catalog read is filtered by that store's id and runs under its `app.store_id`. Foreign ids answer exactly like missing ones (FR-023) | Pass |
| II. RLS as second defense | Public reads go through `withTenant`, not a definer function or an opened policy (R1). Scenario 12 e2e is extended to storefront routes | Pass |
| II. Disabled member rejected | Not applicable: no member on these routes. A disabled store answers `store_not_found` | Pass |
| III. Inventory integrity | Read only. Available = physical − reserved, as plan.md §9 rule 2 states; the database CHECKs are untouched | Pass |
| IV. Append-only | No write | Pass |
| V. Scenarios as contract | No §17 scenario is due in week 4. Scenario 12 is extended. The first milestone (§18) is covered by Playwright, and every rule by the e2e suite on a real PostgreSQL | Pass |
| VI. Narrow scope | No cart, checkout, banner, contact block, link previews, live updates, or settings screens (spec Out of scope, Clarifications). No new dependency | Pass |
| VII. Privacy | No personal data is read or sent. Stock levels above the threshold are withheld by design | Pass |
| VII. Locale | Arabic RTL by default, English LTR, direction from the locale only (R10). Customer errors are in Arabic in the storefront's `messages.ts` | Pass |
| Stack | Uses the locked stack; throttling through `@nestjs/throttler` already in the app | Pass |
| No empty folders | `features/storefront/catalog` and `storefront-layout.tsx` arrive with their pages. Cart, checkout, and tracking folders wait for their weeks | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Three design points were tested
against the principles:

- **In-process filtering (R3)** keeps business rules as pure functions with unit tests. Every
  rule is still decided on the server. Its scale limit is recorded below with the trigger to
  move it to SQL.
- **Catalog reads the stock row through the variant relation (R2).** This follows week 3's
  admin mapping. Stock writes stay in `InventoryService`, and no module writes another's tables.
- **The per-store locale in `ui-store` (R10)** is client-only state, which Zustand is for
  (`apps/frontend/AGENTS.md`). It holds no server data.

## Project Structure

### Documentation (this feature)

```text
specs/004-storefront/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R14: public reads under RLS, layout of code, grid, stock label, search, brand color, locale, caching, limits, routes, tests
├── data-model.md        # no schema change; what is read and what is exposed
├── quickstart.md        # validation guide
├── contracts/
│   ├── http-api.md      # 3 new public endpoints + the week-2 lookup, error codes
│   └── shared.md        # storefront.ts in @orderflow/shared
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── storefront.ts (+ .test.ts)                     # storefrontQuerySchema, page size, response types
└── index.ts                                       # + export

apps/backend/
├── src/
│   └── modules/
│       ├── stores/
│       │   └── stores.service.ts                  # + resolvePublic(slug): { id, lowStockThreshold } | null
│       └── catalog/
│           ├── catalog.module.ts                  # + StoresModule import, public controller, service
│           ├── storefront.public.controller.ts    # /api/public/stores/:slug/{categories,products,products/:id}
│           ├── storefront.service.ts              # resolve store, one withTenant read, map with the rules
│           ├── storefront-rules.ts (+ .spec.ts)   # stock label, prices, sort, search normalization, page cut
│           └── catalog.errors.ts                  # + productNotFound
├── src/common/throttle/                           # throttler options and decorators moved from modules/auth, + named `public` throttler (300/min/IP)
├── src/modules/auth/                              # imports the decorators from common/throttle
└── test/
    ├── storefront.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts   # + foreign product/variant/category under store A's address
    └── support/                                   # + helper to set reserved_quantity as owner

apps/frontend/src/
├── app/
│   ├── storefront-routes.tsx                      # /, /p/:productId, * under the base path
│   └── layouts/storefront-layout.tsx              # identity header, search, locale, brand variables, store-not-found
├── lib/
│   └── brand-color.ts (+ .test.ts)                # #rrggbb check, readable foreground
├── stores/ui-store.ts (+ test)                    # + storefrontLocale per slug
├── components/locale-switch.tsx                   # + optional onChange for the per-store choice
└── features/storefront/
    ├── store/                                     # existing: usePublicStore, messages; store-page becomes the not-found view
    └── catalog/
        ├── api.ts                                 # query keys, useStorefrontCategories, useStorefrontProducts, useStorefrontProduct
        ├── messages.ts                            # ar / en, labels and error codes
        ├── home-page.tsx (+ .test.tsx)            # grid, category navigation, search, pages, empty states
        ├── product-page.tsx (+ .test.tsx)         # photos, size and color, price, stock label
        └── components/
            ├── product-card.tsx
            ├── category-nav.tsx
            ├── search-box.tsx
            ├── pager.tsx
            ├── photo-gallery.tsx
            └── option-picker.tsx                  # sizes and colors, out-of-stock pairs disabled

e2e/first-milestone-storefront.spec.ts
```

**Structure Decision**: This uses the modular-monolith layout from `apps/backend/AGENTS.md` and
`apps/frontend/AGENTS.md`.

- **Backend**: catalog owns what the storefront shows, so the public controller sits in
  `catalog`, separate from the admin controllers. It reaches `stores` only through the exported
  `StoresService` (R2).
- **Frontend**: the storefront is the `catalog` feature, plus the existing `store` feature for
  identity, put together by an app-level layout, since features may not import each other.

## Complexity Tracking

No constitution violation needs justification. The record below exists because each point is a
choice that will need revisiting.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Filter, sort, and page in the API process (R3) | Sold-out-last ordering needs availability from `inventory`, and Arabic search folding is easier to test as a function. **Revisit when a store passes about 2,000 for-sale variants**: move to a SQL view with a normalized-name column and a trigram index, with no contract change | Prisma `skip/take` cannot order by derived availability. A raw SQL aggregate now is more code and test surface than 300 SKUs need |
| Named `public` throttler (R12) | The only anonymous data API should not be scrapeable at full speed | No limit leaves it open. A per-slug limit lets one client starve a store |
| Per-store locale map in `ui-store` (R10) | Locally the storefront shares the admin's origin, and each store has its own default language | One global locale lets the admin's English override a customer's Arabic store |
