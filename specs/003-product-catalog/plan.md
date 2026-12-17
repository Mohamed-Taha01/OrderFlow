# Implementation Plan: Product Catalog, Opening Balance, and Goods Receipt

**Branch**: `003-product-catalog` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-product-catalog/spec.md`

## Summary

Staff with the right permissions:

- Manage flat categories.
- Create products from a size × color grid. Each pair becomes a variant with a SKU unique in the
  store and an optional own price.
- Upload photos per color.
- Archive what they stop selling.

Stock enters through three movements: a one-time `Opening` balance, `Receipt` lines grouped into
one goods receipt, and an authorized `Adjustment` with a reason.

Every week-3 table already exists from week 1 and has RLS and grants from week 2. This week adds
one column, a few constraints, and two triggers:

- One trigger gives each new variant its stock row.
- The other applies every inserted movement to the physical quantity. Stock then always equals
  the sum of its ledger, and an adjustment below reserved fails in the database (research.md
  R3–R5).

Photos go through Nest's first-party `@nestjs/storage`:

- In development, a local disk.
- In e2e tests, an in-memory disk.
- In production, a public Cloudflare R2 bucket.

Uploads are streamed and type-checked from their bytes (R1, R2).

## Technical Context

**Language/Version**: TypeScript 6, Node 24

**Primary Dependencies**:

- Existing: NestJS 12.6 (`@nestjs/platform-express`), Prisma 7.10 (`@prisma/adapter-pg`), Zod 4
  through Standard Schema, `@nestjs/authentication`.
- New in the backend:
  - `@nestjs/storage`, for files (R1).
  - `@types/multer`, a dev dependency for the upload interceptor's types.
- Frontend: React 19, React Router 8, TanStack Query 5, React Hook Form + Zod, shadcn/ui. No new
  dependency. Uploads use `FormData` through `src/lib/api.ts`, which gains a multipart variant.

**Storage**:

- PostgreSQL 17. Additive changes only (data-model.md).
- Photo files on the `photos` disk, chosen by `STORAGE_DRIVER`: `local` (`apps/backend/var/uploads`,
  gitignored) or `s3` (Cloudflare R2).
- Redis is not used by this feature.

**Testing**:

- Jest unit tests: `variant-rules.spec.ts` and the error mapping.
- Vitest: the shared `catalog.ts` and `inventory.ts`, and the product form and receipt form.
- `pnpm test:db` against a real PostgreSQL:
  - New: `stock-ledger.db-spec.ts` and `catalog-integrity.db-spec.ts`.
  - Extended: `scenario-12-tenant-isolation.db-spec.ts`.
- `pnpm test:e2e` (supertest, with `InMemoryDisk` swapped in):
  - New: `catalog.e2e-spec.ts`, `stock.e2e-spec.ts`, `product-images.e2e-spec.ts`.
  - Extended: `scenario-12-tenant-isolation.e2e-spec.ts`.
- Playwright: `e2e/first-product-with-stock.spec.ts`, the admin half of the plan.md §18 first
  milestone.

**Target Platform**: Linux containers behind Nginx and Cloudflare. The admin targets evergreen
browsers on desktop and tablet.

**Project Type**: web application: a pnpm monorepo with `apps/backend`, `apps/frontend`, and
`packages/shared`.

**Performance Goals**: pilot scale, fewer than 300 SKUs and fewer than 10 staff.

- Each list and search is one query inside one store's rows.
- A 5 MB upload streams to the disk without being buffered whole.
- SC-001: a product with 6 variants in under 5 minutes of a person's time.
- SC-002: a 10-line receipt in under 2 minutes.

**Constraints**:

- `physical_quantity` is never written by the API, only through movements (contracts/database.md).
- File keys are built from the member's store id and a fresh UUID, never from client input.
- A client's content type is never trusted.
- Prices travel as strings (R10).
- Photos are public. Nothing private goes into the `photos` bucket.

**Scale/Scope**:

- 7 user stories and 34 functional requirements.
- About 5 admin screens: categories, product list, product form and detail (variants, photos,
  stock panel), new receipt, and the variant stock history with adjustment.
- 22 endpoints, plus one development-only file route.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Prices, the variant price (`override ?? base`), availability, for-sale status, SKU uniqueness, and every stock change are decided in the API and the database. The UI shows what the API returns. SKU suggestions in the form are a convenience, re-checked by the server | Pass |
| I. Transactions + history | Product creation with openings, each receipt, each adjustment, and photo metadata each run in one `withTenant` transaction. No order, line, shipment, or reservation status changes this week, so no status-history row is due. Stock changes are recorded as append-only movements, which is plan.md §9 rule 10 | Pass |
| II. `store_id` + FK + index | No new table. The new column `product_images.storage_key` is tied to the row's store by a CHECK on its prefix | Pass |
| II. Scoped by membership; slug not authorization | Every route takes the store from `@Member()`. No path or body carries a store id. Foreign ids answer 404 (FR-028). The file key prefix comes from the member's store | Pass |
| II. RLS as second defense | Every touched table already has FORCE RLS. Triggers run as the caller, so RLS applies inside them. Scenario 12 tests are extended to catalog and stock tables | Pass |
| II. Disabled member rejected every request | Unchanged week-2 `ActiveMemberGuard` on every new route | Pass |
| III. `physical ≥ reserved ≥ 0` in DB | Week-1 CHECKs, now also hit by adjustments through the movement trigger (R3) | Pass |
| III. Physical decreases only at handover | This week only adds stock (`Opening`, `Receipt`) or corrects it by an authorized, reasoned `Adjustment` (plan.md §9 table). No automatic decrease exists | Pass |
| IV. Append-only | Movements are insert-only (week-1 grants). A receipt and an adjustment cannot be edited, and a correction is a new adjustment. Variants with history cannot be deleted (RESTRICT, R15) | Pass |
| V. Scenarios as contract | No §17 scenario is due this week. Scenario 12 is extended to the new data. The critical path (product → stock) has database, e2e, and Playwright tests. Week-1 pending scenarios stay pending | Pass |
| VI. Narrow scope | No CSV import (under 300 SKUs, clarified). No suppliers table, purchase orders, cost prices, or multi-warehouse screens. Adjustment is plan.md §9 rule 11, pulled into week 3 by the 2026-12-17 clarification | Pass |
| VII. Privacy | No personal data in catalog or stock. Photo uploads strip nothing, and none is needed: product photos only | Pass |
| VII. Locale | Every new screen uses `features/admin/products/messages.ts` (ar/en) and logical Tailwind classes. Product text is entered once, in any language | Pass |
| Stack | `@nestjs/storage` is the first-party package `apps/backend/AGENTS.md` names for files. No stack part is replaced | Pass |
| No empty folders | Backend modules `catalog` and `inventory` and frontend feature `features/admin/products` arrive with their code | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Three design points were tested
against the principles:

- **Triggers on `stock_movements` and `product_variants` (R3, R4)** put a rule in the database,
  which constitution III asks for. They write only rows of the caller's own store, under RLS.
- **Goods receipts have no table (R6).** This keeps scope narrow (VI). The receipt is still one
  auditable event through its shared `reference_id` (IV).
- **The adjustment arrives in week 3, not in a later week.** This is a scheduling change inside
  §5.1 scope, decided in the spec's clarification. No plan.md decision is needed, since nothing
  conflicts with plan.md.

## Project Structure

### Documentation (this feature)

```text
specs/003-product-catalog/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R15: storage, uploads, movement trigger, opening, receipt, SKU, money, modules
├── data-model.md        # one column, constraints, two triggers, invariants
├── quickstart.md        # validation guide
├── contracts/
│   ├── http-api.md      # 22 endpoints, error codes, response types
│   ├── shared.md        # catalog.ts, inventory.ts in @orderflow/shared
│   └── database.md      # stock-through-movements rule for later weeks, constraint → API map
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── catalog.ts (+ .test.ts)      # money, SKU, category/product/variant schemas, variantPairs, suggestSkus, isForSale, IMAGE_RULES, types
└── inventory.ts (+ .test.ts)    # opening, receipt, adjustment schemas; VariantStock, StockMovementRow

apps/backend/
├── prisma/
│   ├── schema.prisma                              # product_images.storage_key
│   └── migrations/
│       ├── <ts>_product_image_key/                # Prisma-generated
│       └── <ts>_catalog_stock_rules/              # hand-written: checks, unique indexes, two triggers
├── var/uploads/                                   # dev photos (gitignored)
├── src/
│   ├── infrastructure/
│   │   ├── config/env.schema.ts                   # + STORAGE_DRIVER, PHOTOS_PUBLIC_URL, S3_* (required when s3)
│   │   └── storage/
│   │       ├── storage.module.ts                  # StorageModule.forRootAsync: photos disk by STORAGE_DRIVER
│   │       └── files.controller.ts                # GET /api/files/*key, local driver only
│   ├── common/
│   │   ├── auth/permission-denial.service.ts      # denial write shared by PermissionGuard and services (R11)
│   │   └── errors/api-error.ts                    # + check-violation and FK-restrict helpers
│   └── modules/
│       ├── catalog/
│       │   ├── catalog.module.ts
│       │   ├── categories.admin.controller.ts     # /api/admin/categories
│       │   ├── categories.service.ts
│       │   ├── products.admin.controller.ts       # /api/admin/products, /variants (catalog side)
│       │   ├── products.service.ts
│       │   ├── product-images.admin.controller.ts # uploads, color, order, delete
│       │   ├── product-images.service.ts
│       │   ├── variant-rules.ts (+ .spec.ts)      # pure: frozen size/color, delete allowed, photo color match
│       │   └── catalog.mapping.ts                 # Prisma rows → ProductDetail / ProductRow (money toFixed)
│       └── inventory/
│           ├── inventory.module.ts                # exports InventoryService
│           ├── stock.admin.controller.ts          # opening, receipts, adjustments, stock history
│           └── inventory.service.ts               # recordOpenings(tx, …), receive, adjust, read
└── test/
    ├── catalog.e2e-spec.ts
    ├── stock.e2e-spec.ts
    ├── product-images.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts   # + catalog and stock ids of another store
    ├── support/storage.ts                         # InMemoryDisk override for STORAGE_MODULE_OPTIONS
    └── db/
        ├── stock-ledger.db-spec.ts
        ├── catalog-integrity.db-spec.ts
        ├── scenario-12-tenant-isolation.db-spec.ts # + categories, products, variants, images, inventory, movements
        └── support/factories.ts                   # createVariantWithStock updates the trigger's row

apps/frontend/src/
├── lib/api.ts (+ test)                            # + multipart upload
├── app/admin-routes.tsx                           # + products, categories, receipts routes
├── app/layouts/admin-layout.tsx                   # + navigation entries
└── features/admin/products/
    ├── api.ts                                     # query keys, queries, mutations
    ├── messages.ts                                # ar / en, including every new error code
    ├── categories-page.tsx
    ├── products-page.tsx                          # list, search, filters, pages
    ├── product-form-page.tsx (+ .test.tsx)        # create: size × color grid, SKUs, prices, opening quantities
    ├── product-detail-page.tsx                    # edit, variants, photos, stock panel, archive
    ├── receipt-page.tsx (+ .test.tsx)             # new goods receipt
    └── components/
        ├── variant-grid.tsx
        ├── photo-manager.tsx
        ├── stock-panel.tsx                        # physical/reserved/available, history, opening, adjust
        └── variant-picker.tsx

e2e/first-product-with-stock.spec.ts
.env.example                                       # storage variables (quickstart.md)
.gitignore                                         # apps/backend/var/uploads
```

**Structure Decision**: This uses the modular-monolith layout from `apps/backend/AGENTS.md` and
`apps/frontend/AGENTS.md`.

- **Backend**: two business modules arrive. `catalog` reaches `inventory` only through the
  exported `InventoryService`, passing its transaction client (R12). Storage is technical
  plumbing, so it lives in `infrastructure/storage`.
- **Frontend**: catalog and stock screens are one feature, `products`, because the stock panel
  lives on the product page and features may not import each other.

## Complexity Tracking

No constitution violation needs justification. The record below exists because each point adds
a moving part.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Trigger applying movements to `inventory` (R3) | Physical always equals the ledger, and the CHECK catches an adjustment below reserved in the same statement, for this week and weeks 7–10 | Pairing an inventory update with every movement insert in the service relies on every later operation remembering both writes |
| Trigger creating the stock row of a new variant (R4) | No variant can exist without a balance, so R3 never misses a row | A service insert misses variants created by any other path |
| `@nestjs/storage` with three disks (R1) | Photos need durable public storage outside the database, and tests need no filesystem | Bytes in PostgreSQL bloat backups and route every photo through the API. Pasted URLs depend on hosts the merchant does not have |
| Development-only `/api/files` route | Serves `LocalDisk` photos through the existing Vite proxy | Adding MinIO to docker-compose means one more daily service for the same interface |
