---

description: "Task list for week 3: product catalog, opening balance, goods receipt, and adjustment"
---

# Tasks: Product Catalog, Opening Balance, and Goods Receipt

**Input**: Design documents from `/specs/003-product-catalog/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-033, FR-034, and constitution V make tests part of the feature. Within
each story, write the test first and watch it fail before the code makes it pass.

**Organization**: Tasks are grouped by user story, so each story can be implemented and
tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US7 from spec.md)

## Path and command conventions

- **Paths**:
  - Backend paths start at `apps/backend/`.
  - Frontend paths start at `apps/frontend/`.
  - Shared paths start at `packages/shared/`.
- **Hand-written migrations**:
  - Create each one with `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name <name>`.
  - Write its SQL, then apply it with `pnpm db:migrate`.
  - `<ts>` is the timestamp prefix Prisma generates.
  - No table is added this week, so no grant or RLS policy is due (data-model.md § Changes).
- **Citations**: `data-model.md Entity.field` refers to the canonical rule in
  [data-model.md](./data-model.md). Endpoint rows refer to
  [contracts/http-api.md](./contracts/http-api.md). Schemas refer to
  [contracts/shared.md](./contracts/shared.md).
- **Admin routes**:
  - Take the store from `@Member()`.
  - Run inside `TenantService.withTenant`.
  - Answer 404 `not_found` for a foreign or non-UUID id (`ParseUUIDPipe` with
    `errorHttpStatusCode: 404`, as in `members.admin.controller.ts`).
- **Money**: a string with two decimals in and out (research.md R10).
- **Text**:
  - Every screen's text goes in `features/admin/products/messages.ts` (ar and en), including every
    new error code in contracts/http-api.md.
  - Use logical Tailwind classes only.
  - Arabic is the default.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Dependencies, environment, and the photo storage plumbing.

- [X] T001 Add the backend dependencies to apps/backend/package.json with `pnpm --filter @orderflow/api add`: `@nestjs/storage`, plus `-D @types/multer`. Confirm `pnpm install` and `pnpm typecheck` still pass
- [X] T002 [P] Add the storage variables to .env.example:
  - `STORAGE_DRIVER`, `PHOTOS_PUBLIC_URL`, and the commented `S3_*` / `AWS_*` lines.
  - Values and comments come from quickstart.md § Prerequisites.
  - Update the local .env with `STORAGE_DRIVER=local` and `PHOTOS_PUBLIC_URL=http://localhost:5173/api/files`.
- [X] T003 [P] Extend apps/backend/src/infrastructure/config/env.schema.ts:
  - `STORAGE_DRIVER`: `local` or `s3`, default `local`.
  - `PHOTOS_PUBLIC_URL`: a URL.
  - `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`: required only when `STORAGE_DRIVER=s3`.
  - Cover both drivers in apps/backend/src/infrastructure/config/env.schema.spec.ts.
- [X] T004 Create apps/backend/src/infrastructure/storage/storage.module.ts (research.md R1):
  - `StorageModule.forRootAsync` with one disk, `photos`.
  - `local`: `LocalDisk({ root: 'var/uploads', publicUrl: PHOTOS_PUBLIC_URL })`.
  - `s3`: `S3Disk({ bucket, endpoint, region, publicUrl })`.
  - Export a `PHOTOS_DISK` name constant. Register the module in apps/backend/src/app.module.ts. `apps/backend/var/` is already gitignored.
- [X] T005 Create apps/backend/src/infrastructure/storage/files.controller.ts, `GET /api/files/*key` (contracts/http-api.md § Files):
  - Mark it `@PublicRoute()`.
  - Stream from the `photos` disk with the stored content type, `X-Content-Type-Options: nosniff`, and the immutable `Cache-Control`.
  - 404 for an unknown or invalid key.
  - Register the controller only when `STORAGE_DRIVER=local`.
- [X] T006 [P] Create apps/backend/test/support/storage.ts. It overrides `STORAGE_MODULE_OPTIONS` with an `InMemoryDisk` `photos` disk, with `publicUrl: 'http://files.test'`, and exposes the disk for assertions. Use it in apps/backend/test/support/app.ts, so no e2e test touches the filesystem
- [X] T007 [P] Add a multipart helper `api.upload(path, formData)` to apps/frontend/src/lib/api.ts:
  - It carries the CSRF header.
  - It does not set `Content-Type`, so the browser adds the boundary.
  - It throws `ApiError` like the JSON calls.
  - Cover it in apps/frontend/src/lib/api.test.ts.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The database rules, shared building blocks, and error mapping every story uses.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T008 Add `storageKey String @map("storage_key")` to `ProductImage` in apps/backend/prisma/schema.prisma (data-model.md `Product photo.storage_key`). Generate the `<ts>_product_image_key` migration with `prisma migrate dev --name product_image_key`
- [X] T009 Write the hand-written migration apps/backend/prisma/migrations/<ts>_catalog_stock_rules/migration.sql. It holds every constraint, index, and trigger in data-model.md § Changes:
  - `product_images_key_in_store_check` and UNIQUE `storage_key` (`Product photo.storage_key`).
  - `categories_name_uq` and `categories_name_not_empty_check` (`Category.name`).
  - `products_name_not_empty_check` (`Product.name`).
  - `product_variants_sku_normalized_check` (`Product variant.sku`).
  - `product_variants_size_color_trimmed_check` and `product_variants_pair_uq` (`Product variant.size`, `Product variant.color`).
  - `stock_movements_one_opening_uq`, `stock_movements_reason_not_empty_check`, and `stock_movements_sign_check` (`Stock movement` table).
  - Triggers `product_variants_inventory_row` (research.md R4) and `stock_movements_apply_to_inventory`, which raises when no inventory row is updated (research.md R3).
  - Head the file with a comment citing research.md R3–R5, R8, and R9. Apply it, then confirm `pnpm --filter @orderflow/api db:drift` reports no difference.
- [X] T010 Update `createVariantWithStock` in apps/backend/test/db/support/factories.ts:
  - UPDATE the inventory row the trigger created, instead of inserting one (data-model.md § Test support).
  - Keep the signature and the return value.
  - Run `pnpm --filter @orderflow/api test:db` and confirm every week-1 and week-2 test still passes, with scenarios 2–5 and 8–9 still skipped.
- [X] T011 [P] Write packages/shared/src/catalog.test.ts first, then packages/shared/src/catalog.ts, per contracts/shared.md § Money and § Catalog:
  - `moneySchema`
  - `PRODUCT_STATUSES` and `CATEGORY_STATUSES`
  - `skuSchema`
  - `variantOptionSchema`
  - `variantPairs`
  - `suggestSkus`
  - `isForSale`
  - `IMAGE_RULES`
  - The response types from contracts/http-api.md (`CategorySummary`, `ProductRow`, `ProductDetail`, `VariantDetail`, `VariantPick`, `ProductImageSummary`, `Page<T>`)

  Leave the input schemas for their stories. Export everything from packages/shared/src/index.ts.
- [X] T012 [P] Write packages/shared/src/inventory.test.ts first, then packages/shared/src/inventory.ts, with `STOCK_QUANTITY_MAX` and the `VariantStock` and `StockMovementRow` types (contracts/shared.md § Inventory). Export them from packages/shared/src/index.ts
- [X] T013 [P] Move the denial write out of apps/backend/src/common/auth/permission.guard.ts into apps/backend/src/common/auth/permission-denial.service.ts (research.md R11):
  - The service has `record(member, key)`, which runs in its own transaction and logs a failure without rethrowing.
  - Add `requirePermission(member, key)`, which calls `hasPermission`, records the denial, and throws the same 403 `permission_denied`.
  - Export the service from apps/backend/src/common/auth/access.module.ts, and make the guard use it.
  - Keep apps/backend/src/common/auth/permission.guard.spec.ts green, and add a spec for the service.
- [X] T014 [P] Add helpers to apps/backend/src/common/errors/api-error.ts:
  - `isCheckViolation(error, constraint)`, for a Prisma or raw `23514` with that constraint name.
  - `isForeignKeyRestrict(error)`, for P2003 or `23503`.

  Cover both in apps/backend/src/common/errors/errors.spec.ts, with the pg adapter's error shape as `isUniqueViolation` handles it.
- [X] T015 Start the `features/admin/products` feature:
  - Create apps/frontend/src/features/admin/products/messages.ts (ar/en) with the navigation labels and every error code from contracts/http-api.md.
  - Create apps/frontend/src/features/admin/products/api.ts with the query-key factory only.
  - Routes are added by each story's page task (T026, T027, T045, T058), so no route points to a page that does not exist yet.

**Checkpoint**: Migrations applied with no drift, and every existing test passes. Stories can
start.

---

## Phase 3: User Story 1 - Create a product with sizes, colors, and SKUs (Priority: P1) 🎯 MVP

**Goal**: A product with its variants, each with a store-unique SKU and an optional own price, is
created all at once (FR-004 to FR-008, FR-013, FR-014).

**Independent Test**: Create a T-shirt in S, M, L × black, white, drop white L, and give black L
its own price. Five variants exist, with unique SKUs, the right prices, and a zero stock row each.

### Tests for User Story 1

- [X] T016 [P] [US1] Write apps/backend/test/db/catalog-integrity.db-spec.ts. Insert as `asApp(client, storeId)` and check:
  - A lowercase or padded SKU is refused (`Product variant.sku`).
  - A duplicate SKU in the store is refused, and the same SKU in another store is accepted.
  - The same size and color pair, differing only in case, is refused in one product and accepted across products (`Product variant.size`, `Product variant.color`).
  - Each new variant gets exactly one inventory row, in the default warehouse, at 0/0 (`Inventory`).
- [X] T017 [P] [US1] Write apps/backend/test/catalog.e2e-spec.ts for US1:
  - `POST /api/admin/products` with five variants returns `ProductDetail`, with `price` = override or base.
  - A taken SKU answers 409 with `fields['variants.N.sku'] = 'taken'`, and nothing is created.
  - A duplicate pair in the body answers 400.
  - A member without `catalog.manage` gets 403, and one denial row is written.
  - `GET /api/admin/products?q=` finds the product by name and by SKU, with pagination.
  - `GET /api/admin/products/:id` of another store answers 404.
- [X] T018 [P] [US1] Write apps/frontend/src/features/admin/products/product-form-page.test.tsx. Check that:
  - Sizes and colors propose the pairs, with suggested SKUs.
  - Removing a pair drops it.
  - A 409 SKU error marks that row.
  - The page works in both directions.

### Implementation for User Story 1

- [X] T019 [US1] Add `newVariantSchema` and `createProductSchema`, with the `sku_duplicate` and `pair_duplicate` refinements, to packages/shared/src/catalog.ts (contracts/shared.md § Catalog, data-model.md `Product.name`, `Product.description`, `Product.category_id`, `Product.base_price`, `Product variant.price_override`). Leave `openingQuantity` out until US2. Extend packages/shared/src/catalog.test.ts
- [X] T020 [P] [US1] Create apps/backend/src/modules/catalog/catalog.mapping.ts. It maps Prisma rows to `ProductDetail`, `VariantDetail`, and `ProductRow`:
  - Money uses `toFixed(2)`.
  - `available` is physical − reserved.
  - `forSale` comes from `isForSale`.
  - `colors[].hasImage` comes from the product's photos.
  - `hasHistory` and `hasOpening` come from counts.
- [X] T021 [US1] Create apps/backend/src/modules/catalog/products.service.ts with `create`, `list` (research.md R13: `ILIKE` on name or SKU with `%` and `_` escaped, filters, 20 per page, newest first), `get`, and `addVariants`, all in `withTenant`:
  - Map `product_variants_store_id_sku_key` to `variants.N.sku = taken`. Find N with one `SELECT` of the submitted SKUs (research.md R8).
  - Map `product_variants_pair_uq` to `variants.N.size = taken`.
- [X] T022 [US1] Implement `GET /api/admin/variants?q` (`VariantPick[]`, up to 20, matching SKU or product name) in apps/backend/src/modules/catalog/products.service.ts. US3's picker uses it
- [X] T023 [US1] Create apps/backend/src/modules/catalog/products.admin.controller.ts, routing to the service:
  - `GET` and `POST /api/admin/products`, `GET /api/admin/products/:id`, and `POST /api/admin/products/:id/variants`.
  - Writes use `@RequirePermission('catalog.manage')`. Reads need an active member only.
  - Also `GET /api/admin/variants`, member access.

  Create apps/backend/src/modules/catalog/catalog.module.ts, and register it in apps/backend/src/app.module.ts.
- [X] T024 [P] [US1] Add the `useProducts`, `useProduct`, `useCreateProduct`, and `useAddVariants` hooks to apps/frontend/src/features/admin/products/api.ts
- [X] T025 [P] [US1] Create apps/frontend/src/features/admin/products/components/variant-grid.tsx. It has editable rows (size, color, SKU, own price), a remove action, and per-row field errors
- [X] T026 [US1] Create apps/frontend/src/features/admin/products/product-form-page.tsx, using React Hook Form with `createProductSchema`:
  - Name, description, and base price.
  - Size and color inputs that fill the grid through `variantPairs` and `suggestSkus`.
  - Loading and error states.
  - On success, go to the detail page.
- [X] T027 [US1] Create apps/frontend/src/features/admin/products/products-page.tsx (search, status filter, pages, and rows as in `ProductRow`, with empty, loading, and error states) and a first apps/frontend/src/features/admin/products/product-detail-page.tsx:
  - Product fields and a variants table with price, status, and physical/reserved/available.
  - An "add sizes/colors" action that uses `useAddVariants` (US1 scenario 6, FR-009).
  - Add the lazy routes `/products`, `/products/new` (T026's page), and `/products/:id`, with their navigation entry, to apps/frontend/src/app/admin-routes.tsx and apps/frontend/src/app/layouts/admin-layout.tsx.

**Checkpoint**: US1 works alone. A product with variants exists, and each variant has a zero stock
row.

---

## Phase 4: User Story 2 - Set the opening stock of each variant (Priority: P1)

**Goal**: One `Opening` movement per variant raises physical quantity. It can be entered alone or
in the product form, and the balance and history are shown (FR-020, FR-021, FR-023 to FR-026).

**Independent Test**: An opening of 10 on one variant and 0 on another. The first shows 10/0/10
with one `Opening` movement. The second shows zero, with no movement.

### Tests for User Story 2

- [X] T028 [P] [US2] Write apps/backend/test/db/stock-ledger.db-spec.ts for the opening balance and the ledger, as `orderflow_app`:
  - An `Opening` insert raises physical, and reserved is unchanged.
  - A second `Opening` on the same variant is refused.
  - 20 concurrent openings leave exactly one row (SC-005).
  - A zero or negative `Opening` is refused (`stock_movements_sign_check`).
  - A movement on a variant with no inventory row raises.
  - After the test's movements, `physical_quantity = Σ quantity` for each variant not set up by the factory (SC-003).
- [X] T029 [P] [US2] Write apps/backend/test/stock.e2e-spec.ts for US2:
  - `POST /api/admin/variants/:id/opening` returns `VariantStock`, and a second call answers 409 `opening_exists`.
  - An opening after a receipt answers 409 `opening_exists`.
  - Quantity 0 writes no movement.
  - `GET /api/admin/variants/:id/stock` lists movements newest first, with person and reason.
  - Product creation with `openingQuantity` by a member without `inventory.receive` answers 403, writes one denial row, and creates nothing.
  - With the permission, the product and its openings are created together.

### Implementation for User Story 2

- [X] T030 [US2] Add `openingBalanceSchema` to packages/shared/src/inventory.ts and `openingQuantity` to `newVariantSchema` in packages/shared/src/catalog.ts (contracts/shared.md, data-model.md `Stock movement` § Opening). Extend both test files
- [X] T031 [US2] Create apps/backend/src/modules/inventory/inventory.service.ts (research.md R5):
  - `recordOpenings(tx, member, lines)`, for each line with quantity > 0:
    1. Lock the inventory row with `SELECT ... FOR UPDATE` through `$queryRaw`.
    2. Refuse with 409 `opening_exists` when any movement exists.
    3. Insert an `Opening` movement with reason `Opening balance`.
  - Map `stock_movements_one_opening_uq` to `opening_exists`.
  - `openingBalance(member, variantId, quantity)` wraps `recordOpenings` in `withTenant`.
  - `stock(member, variantId, page)` returns `VariantStock`.
  - It never writes `physical_quantity` (contracts/database.md).
- [X] T032 [US2] Create apps/backend/src/modules/inventory/stock.admin.controller.ts with `POST /api/admin/variants/:id/opening` (`@RequirePermission('inventory.receive')`) and `GET /api/admin/variants/:id/stock` (member access). Create apps/backend/src/modules/inventory/inventory.module.ts, exporting `InventoryService`, and register it in apps/backend/src/app.module.ts
- [X] T033 [US2] In apps/backend/src/modules/catalog/products.service.ts `create`:
  - When any `openingQuantity` > 0, call `PermissionDenialService.requirePermission(member, 'inventory.receive')` before the transaction.
  - Inside the same transaction, call `InventoryService.recordOpenings(tx, …)` after the variants are inserted (research.md R11, R12).
  - Import `InventoryModule` in apps/backend/src/modules/catalog/catalog.module.ts.
- [X] T034 [P] [US2] Add the `useVariantStock` and `useOpeningBalance` hooks to apps/frontend/src/features/admin/products/api.ts
- [X] T035 [US2] Create apps/frontend/src/features/admin/products/components/stock-panel.tsx. It shows:
  - Physical, reserved, and available.
  - The movement history, with type, signed quantity, reason, reference, person, and time, page by page.
  - An "opening balance" action only when `!hasOpening && !hasHistory` and the member holds `inventory.receive`, from `GET /auth/me` permissions.

  Show it per variant on apps/frontend/src/features/admin/products/product-detail-page.tsx.
- [X] T036 [US2] Add an opening quantity column to apps/frontend/src/features/admin/products/components/variant-grid.tsx, shown only when the member holds `inventory.receive` (FR-021). Extend apps/frontend/src/features/admin/products/product-form-page.test.tsx for both cases

**Checkpoint**: US1 and US2 give the plan.md §18 first milestone's admin half: a product with
variants and stock.

---

## Phase 5: User Story 3 - Record goods received from a supplier (Priority: P1)

**Goal**: One receipt with several lines raises physical quantities all at once. Its `Receipt`
movements share one reference (FR-022, FR-023).

**Independent Test**: A receipt of 5 black M and 3 white S, with the note "Supplier A #118". Both
balances rise, and both movements share one `reference_id`.

### Tests for User Story 3

- [X] T037 [P] [US3] Extend apps/backend/test/db/stock-ledger.db-spec.ts:
  - 20 concurrent `Receipt` inserts of 1 on one variant raise physical by exactly 20 (SC-004).
  - A `Receipt` leaves reserved unchanged.
  - A transaction with one valid and one failing `Receipt` leaves neither.
- [X] T038 [P] [US3] Extend apps/backend/test/stock.e2e-spec.ts:
  - `POST /api/admin/stock/receipts` returns `{ receiptId, movements: 2 }`.
  - Both movements carry `reference_type = 'GoodsReceipt'`, the same `reference_id`, and the note as reason. An empty note gives `Goods receipt`.
  - A duplicate variant answers 400 `duplicate_variant`.
  - A line with another store's variant answers 404, and nothing is saved.
  - An archived variant is accepted.
  - A member without `inventory.receive` gets 403 and a denial row.
- [X] T039 [P] [US3] Write apps/frontend/src/features/admin/products/receipt-page.test.tsx. Check that:
  - Lines are added through the picker.
  - A duplicate is refused on screen.
  - Submit sends the lines and the note.
  - A server error is shown.

### Implementation for User Story 3

- [X] T040 [US3] Add `goodsReceiptSchema` (with the `duplicate_variant` refinement) to packages/shared/src/inventory.ts (contracts/shared.md, data-model.md `Goods receipt`). Extend packages/shared/src/inventory.test.ts
- [X] T041 [US3] Add `receive(member, input)` to apps/backend/src/modules/inventory/inventory.service.ts (research.md R6):
  - One `withTenant` transaction.
  - Check that every variant exists in the store, otherwise 404.
  - Generate one UUID, and insert one `Receipt` movement per line.
  - Return `{ receiptId, movements }`.
- [X] T042 [US3] Add `POST /api/admin/stock/receipts` (`@RequirePermission('inventory.receive')`) to apps/backend/src/modules/inventory/stock.admin.controller.ts
- [X] T043 [P] [US3] Add the `useVariantSearch` and `useGoodsReceipt` hooks to apps/frontend/src/features/admin/products/api.ts
- [X] T044 [P] [US3] Create apps/frontend/src/features/admin/products/components/variant-picker.tsx. It searches `GET /api/admin/variants?q`, debounced, and shows SKU, product, size, color, and physical
- [X] T045 [US3] Create apps/frontend/src/features/admin/products/receipt-page.tsx:
  - React Hook Form with `goodsReceiptSchema`, a note, and lines from the picker with quantities.
  - Loading and error states.
  - A success message that names the line count.

  Add the lazy route `/stock/receipts/new` and its navigation entry to apps/frontend/src/app/admin-routes.tsx and apps/frontend/src/app/layouts/admin-layout.tsx.

**Checkpoint**: Every P1 story works. Stock enters by opening and by receipt.

---

## Phase 6: User Story 4 - Add photos per color (Priority: P2)

**Goal**: Upload, tag by color, reorder, and remove photos. Each color missing a photo is flagged,
and publishing is never blocked (FR-015 to FR-019).

**Independent Test**: Two black photos, one white, and one general. Reorder the black ones and
remove the general one. Each color shows its photos in order.

### Tests for User Story 4

- [X] T046 [P] [US4] Extend apps/backend/test/db/catalog-integrity.db-spec.ts. A `product_images` row whose `storage_key` is outside `stores/{its store_id}/` is refused (data-model.md `Product photo.storage_key`)
- [X] T047 [P] [US4] Write apps/backend/test/product-images.e2e-spec.ts, using the `InMemoryDisk` from T006:
  - An upload aborted mid-stream (the request is destroyed before the file ends) leaves no `product_images` row and no file on the disk (spec Edge Cases).
  - A PNG tagged black returns 201, the file is under `stores/{storeId}/photos/`, and `url` starts with the public URL.
  - A text file renamed `.jpg` answers 415 `image_type_invalid`, and no file is stored.
  - A file over 5 MB answers 413 `image_too_large`.
  - An unknown color answers 400 `color_unknown`, and the stored file is deleted.
  - A 21st photo answers 409 `too_many_images`.
  - `PUT .../images/order` reorders the photos.
  - `DELETE` removes the row and the file.
  - A member of another store gets 404 on every photo route.
  - `ProductDetail.colors[].hasImage` is false for a color without a photo, and the product stays `Published`.

### Implementation for User Story 4

- [X] T048 [US4] Create apps/backend/src/modules/catalog/product-images.service.ts (research.md R2, data-model.md `Product photo.color`, `Product photo.sort_order`, `Product photo.url`, `Product photo.storage_key`):
  - `attach(member, productId, stored, color)`:
    - Lock the product and check it is in the store.
    - Check that it has fewer than `IMAGE_RULES.maxPerProduct` photos.
    - Check that the color matches a variant color, ignoring case, and store the variant's spelling.
    - Insert the row, placed last.
    - On any failure, delete the stored file before rethrowing.
  - `updateColor`.
  - `reorder`: the ids must be exactly the product's photos.
  - `remove`: delete the row in the transaction, then the file. A failed file delete is logged, not rethrown.
- [X] T049 [US4] Create apps/backend/src/modules/catalog/product-images.admin.controller.ts, all under `@RequirePermission('catalog.manage')`:
  - `POST /api/admin/products/:id/images` with `FileInterceptor('file', { storage: uploadToDisk({ disk: photos, contentTypes: IMAGE_RULES.contentTypes, key }), limits: { fileSize: IMAGE_RULES.maxBytes, files: 1 } })`.
  - The key is `stores/${member.storeId}/photos/${randomUUID()}.${ext}`.
  - Map the 413 and 415 to `image_too_large` and `image_type_invalid`.
  - `PATCH /api/admin/images/:id`, `PUT /api/admin/products/:id/images/order`, and `DELETE /api/admin/images/:id`.
  - Register the controller in apps/backend/src/modules/catalog/catalog.module.ts.
- [X] T050 [P] [US4] Add the `useUploadImage` (via `api.upload`), `useUpdateImageColor`, `useReorderImages`, and `useDeleteImage` hooks to apps/frontend/src/features/admin/products/api.ts
- [X] T051 [US4] Create apps/frontend/src/features/admin/products/components/photo-manager.tsx:
  - An upload with a color select (the product's colors or general).
  - A client-side check of type and size from `IMAGE_RULES`, as a hint only.
  - Photos grouped by color, with move earlier/later and remove.
  - A "missing photo" flag per color from `colors[].hasImage`.

  Show it on apps/frontend/src/features/admin/products/product-detail-page.tsx, and use the first photo in the list rows.

**Checkpoint**: Products have photos per color.

---

## Phase 7: User Story 5 - Organize categories (Priority: P2)

**Goal**: Flat categories that can be ordered and hidden, with a name unique in the store. A
category with products cannot be deleted (FR-001 to FR-003).

**Independent Test**: Create "Shirts" and "Pants", reorder them, assign a product to Shirts, and
hide Pants. Try to delete Shirts: it is refused.

### Tests for User Story 5

- [X] T052 [P] [US5] Extend apps/backend/test/db/catalog-integrity.db-spec.ts. A second category named ` shirts ` beside `Shirts` is refused, and an empty name is refused (data-model.md `Category.name`)
- [X] T053 [P] [US5] Extend apps/backend/test/catalog.e2e-spec.ts with categories:
  - Create places the new category last.
  - A duplicate name answers 409 `fields.name = taken`.
  - `PUT /order` with a missing or foreign id answers 400 or 404, and a full list reorders.
  - Hiding keeps `productCount` and the products' status.
  - Deleting a category with products answers 409 `category_in_use`, and deleting an empty one answers 204.
  - A product created with another store's `categoryId` answers 404.

### Implementation for User Story 5

- [X] T054 [US5] Add `categoryInputSchema` and `orderedIdsSchema` to packages/shared/src/catalog.ts (data-model.md `Category.name`, `Category.description`, `Category.status`, `Category.sort_order`). Extend packages/shared/src/catalog.test.ts
- [X] T055 [US5] Create apps/backend/src/modules/catalog/categories.service.ts:
  - `list` (with `productCount`), `create` (placed last), `update`, and `reorder` (ids must be exactly the store's categories; renumber 0..n−1).
  - `remove` maps the FK restrict to `category_in_use`, and `categories_name_uq` to `fields.name = taken`.
  - Make products.service.ts check that `categoryId` belongs to the store, otherwise 404 (data-model.md `Product.category_id`).
- [X] T056 [US5] Create apps/backend/src/modules/catalog/categories.admin.controller.ts, with the routes from contracts/http-api.md § Categories. Writes need `catalog.manage`. Register it in apps/backend/src/modules/catalog/catalog.module.ts
- [X] T057 [P] [US5] Add the category hooks to apps/frontend/src/features/admin/products/api.ts
- [X] T058 [US5] Create apps/frontend/src/features/admin/products/categories-page.tsx, with the list, create and rename, move up/down, hide/show, and delete with the `category_in_use` message. Add a category select to the product form, and a category filter to apps/frontend/src/features/admin/products/products-page.tsx. Add the lazy route `/categories` and its navigation entry to apps/frontend/src/app/admin-routes.tsx and apps/frontend/src/app/layouts/admin-layout.tsx

**Checkpoint**: The catalog can be grouped and ordered.

---

## Phase 8: User Story 6 - Edit, archive, and restore products and variants (Priority: P2)

**Goal**: Edit prices, SKUs, and text. Archive or restore without touching stock. Delete only
without history. Size and color are frozen after use (FR-009 to FR-012).

**Independent Test**: Change a variant's price and SKU, archive and restore it, then try to delete
a variant that has a movement.

### Tests for User Story 6

- [X] T059 [P] [US6] Write apps/backend/src/modules/catalog/variant-rules.spec.ts for the pure rules:
  - `checkVariantChange`: size or color with history gives `variant_frozen`. A price or SKU change is allowed.
  - `canDeleteVariant`: refused with any movement, reservation, or order line.
- [X] T060 [P] [US6] Extend apps/backend/test/db/catalog-integrity.db-spec.ts. Deleting a variant with a stock movement is refused by the database, as `orderflow_app`
- [X] T061 [P] [US6] Extend apps/backend/test/catalog.e2e-spec.ts:
  - A base price change moves the variants without their own price.
  - `PATCH` variant `status: Archived` gives `forSale: false` with the stock unchanged.
  - Archiving the product gives `forSale: false` on every variant, and restoring returns each variant's own status.
  - A size change on a variant with a movement answers 409 `variant_frozen`.
  - `DELETE` of a variant with history answers 409 `variant_has_history`, and one without history answers 204, with its inventory row gone.
  - `DELETE` of a product with history answers 409.

### Implementation for User Story 6

- [X] T062 [US6] Add `updateProductSchema` and `updateVariantSchema` to packages/shared/src/catalog.ts (contracts/shared.md; data-model.md `Product.status`, `Product.category_id`, `Product variant.status`). Extend the test file
- [X] T063 [US6] Create apps/backend/src/modules/catalog/variant-rules.ts, with `checkVariantChange` and `canDeleteVariant` (research.md R9, R15; data-model.md `Product variant.size`, `Product variant.color`, `Product variant.status`)
- [X] T064 [US6] Add `update` (product), `updateVariant`, `removeVariant`, and `removeProduct` to apps/backend/src/modules/catalog/products.service.ts (data-model.md `Product.status` transitions, `Product variant.status`):
  - Lock the variant row, count its history, then apply the rules.
  - Delete the inventory row with the variant.
  - A product delete also deletes its photo rows, then their files after commit.
  - Map a SKU clash to `fields.sku = taken`, and a pair clash to `fields.size = taken`.
- [X] T065 [US6] Add `PATCH` and `DELETE /api/admin/products/:id`, and `PATCH` and `DELETE /api/admin/variants/:id`, to apps/backend/src/modules/catalog/products.admin.controller.ts, under `catalog.manage`
- [X] T066 [P] [US6] Add the update, archive, and delete hooks to apps/frontend/src/features/admin/products/api.ts
- [X] T067 [US6] On apps/frontend/src/features/admin/products/product-detail-page.tsx:
  - Make the product fields editable, with archive and restore for the product and each variant.
  - Disable size and color inputs when `hasHistory`.
  - Offer delete only when no variant `hasHistory`, and offer archive instead otherwise.

**Checkpoint**: The catalog can change during the pilot without losing history.

---

## Phase 9: User Story 7 - Correct stock with an authorized adjustment (Priority: P2)

**Goal**: A signed adjustment with a reason corrects physical quantity, and it is refused below
reserved (FR-027).

**Independent Test**: Opening 12, then an adjustment of −10 with a reason. Physical is 2, and both
movements are in the history.

### Tests for User Story 7

- [X] T068 [P] [US7] Extend apps/backend/test/db/stock-ledger.db-spec.ts. Use the factory with physical 5 and reserved 4, then insert an `Adjustment` of −2. It fails on `inventory_physical_gte_reserved_check`, and no movement row remains
- [X] T069 [P] [US7] Extend apps/backend/test/stock.e2e-spec.ts:
  - An adjustment of −10 with a reason returns `VariantStock` with physical 2.
  - A zero quantity, or a missing or short reason, answers 400.
  - Going below reserved answers 409 `below_reserved`.
  - A member with `inventory.receive` but not `inventory.adjust` gets 403 and a denial row.

### Implementation for User Story 7

- [X] T070 [US7] Add `adjustmentSchema` to packages/shared/src/inventory.ts (data-model.md `Stock movement` § Adjustment). Extend the test file
- [X] T071 [US7] Add `adjust(member, variantId, input)` to apps/backend/src/modules/inventory/inventory.service.ts:
  - Insert an `Adjustment` movement with the reason.
  - Map `inventory_physical_gte_reserved_check` to 409 `below_reserved`, with `isCheckViolation`.
  - Return `VariantStock`.
- [X] T072 [US7] Add `POST /api/admin/variants/:id/adjustments` (`@RequirePermission('inventory.adjust')`) to apps/backend/src/modules/inventory/stock.admin.controller.ts
- [X] T073 [US7] Add an adjust action to apps/frontend/src/features/admin/products/components/stock-panel.tsx:
  - A signed quantity and a reason, with `adjustmentSchema`.
  - Shown only with `inventory.adjust`.
  - Shows `below_reserved` in the screen's language.

  Add a `useAdjustStock` hook to apps/frontend/src/features/admin/products/api.ts.

**Checkpoint**: Every story is done.

---

## Phase 10: Polish & Cross-Cutting Concerns

- [X] T074 [P] Extend apps/backend/test/db/scenario-12-tenant-isolation.db-spec.ts to `categories`, `products`, `product_variants`, `product_images`, `inventory`, and `stock_movements`. As `orderflow_app` with store A set:
  - B's rows are invisible.
  - Inserting or updating a B row is refused.
  - A movement on B's variant is refused (FR-033, SC-006).
- [X] T075 [P] Extend apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts. Every week-3 route given a store-B id answers 404 to store A's owner, and B's balances, photos, and rows are unchanged afterward (FR-028, SC-006)
- [X] T076 [P] Write e2e/first-product-with-stock.spec.ts (Playwright). A merchant signs up and creates a store (reuse the scenario-14 helpers), creates a product with two variants and opening quantities, and sees available = physical on the detail page (SC-008). Run it in Arabic, then check the product page in English
- [X] T077 [P] **Deployment: photos on Cloudflare R2.** Nothing is needed in development (`STORAGE_DRIVER=local`). This task makes production ready and documents the one-time setup, so it is not forgotten on go-live day.

  Code side, done this week:
  - Add the storage variables to the `api` service in docker-compose.yml, each with `:?` for required values:
    - `STORAGE_DRIVER: s3`
    - `PHOTOS_PUBLIC_URL`
    - `S3_BUCKET`
    - `S3_ENDPOINT`
    - `S3_REGION: auto`
    - `AWS_ACCESS_KEY_ID`
    - `AWS_SECRET_ACCESS_KEY`
  - Add a README.md section, "Photos in production", with the steps below.

  Account side, done once by the owner before the pilot goes live, and listed in the README:
  1. In the Cloudflare dashboard, go to **R2 → Create bucket** and name it, for example `orderflow-photos`.
  2. In the bucket **Settings → Custom Domains**, connect a public domain such as `photos.<your-domain>`. That address is `PHOTOS_PUBLIC_URL`.
  3. Under **R2 → Manage API tokens**, create a token with *Object Read & Write* on this bucket only. Keep the Access Key ID and the Secret Access Key.
  4. Copy the account's S3 endpoint, `https://<account-id>.r2.cloudflarestorage.com`. That is `S3_ENDPOINT`.
  5. Put the values in the production server's environment, never in git, then deploy.
  6. Check that it works: upload one photo in the admin, and open its `url` in a private window.

  infra/nginx/nginx.conf needs no change: production photos come from R2, and the `/api/files` route exists only with `STORAGE_DRIVER=local`.
- [x] T078 Update the plan.md header "Delivery status" line to name weeks 0–3 as done and week 4 as next, and §23's progress sentence, once T079 passes
- [ ] T079 Run quickstart.md end to end:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @orderflow/api test:db`, `pnpm --filter @orderflow/api test:e2e`, `pnpm test:e2e`, and `db:drift`.
  - The manual walk-through in Arabic and English.
  - Time two steps against the success criteria: entering a product with 3 sizes, 2 colors, opening stock, and one photo per color must take under 5 minutes (SC-001), and a 10-line goods receipt under 2 minutes (SC-002).

  Record any deviation in this file before closing the week.

---

## Implementation Notes and Deviations

Recorded during `/speckit-implement` (2026-12-17).

**T079 status.** Every automated check passes: `pnpm lint`, `pnpm typecheck`, `pnpm test`
(shared 238, API 69 with 1 skipped, web 53), `test:db` (207 passed, 7 skipped in the six
future-week scenario suites), the API `test:e2e` (86), Playwright `pnpm test:e2e` (5), and
`db:drift` ("No difference detected"). Still open: the manual walk-through in Arabic and English,
and the hand timing of SC-001 and SC-002. T079 stays unchecked until the owner does them.

**Deviations from the task text:**

- T078: done on 2026-12-17 before T079's manual walk-through, at the owner's request, so week 4 can start. plan.md §23 says the walk-through and the SC-001/SC-002 timings are still open.

- T008: the helper is named `isForeignKeyViolation`, not `isForeignKeyRestrict`.
- T033: the service method is `PermissionDenialService.require(member, key)`, not
  `requirePermission`. Adding variants to an existing product (`POST .../variants`) takes
  `openingQuantity` the same way as creation, under the same `inventory.receive` check, so the
  opening column in "add sizes or colors" is never ignored silently.
- T040 and T070: `goodsReceiptSchema` and `adjustmentSchema` landed with T030, in one change to
  `inventory.ts`. The receipt, adjustment, and their tests (T037, T038, T041, T042, T068, T069,
  T071 to T073) were built with US2, because they share `InventoryService` and its controller.
- T049: the files route `GET /api/files/*key` is always registered, and answers 404 unless
  `STORAGE_DRIVER=local`.
- T077: the R2 variables in docker-compose.yml use `${VAR:-}`, not `${VAR:?}`. Compose
  interpolates the prod-only `api` service for `docker compose up -d` in development too, so `:?`
  broke the dev stack. The API's env schema refuses to start under `STORAGE_DRIVER=s3` with any
  of them empty, which keeps the go-live guard.
- Added `apps/frontend/src/lib/format.ts` (EGP money, numbers, Africa/Cairo dates), which several
  screens need. `renderPage` in `src/test/render.tsx` takes an optional `route` pattern for pages
  that read params.
- Added `product-detail-page.test.tsx` (the US6 screen rules and the stock panel's permission
  rules), which no task named.
- **Photos in the new-product form** (owner's request after implementation; spec Clarifications
  and FR-015 updated): `components/photo-picker.tsx` stages photos with a preview, a color, and
  an order; `staged-photos.ts` holds the pure checks. After `POST /admin/products` succeeds, the
  form uploads them one by one in that order; a failed one is named on the product page
  (`CreatedProductState.photoFailures`). No API change: a temporary upload before the product
  exists would leave orphan files, which research.md R2 rejects. Tests: `staged-photos.test.ts`,
  four cases in `product-form-page.test.tsx`, one in `product-detail-page.test.tsx`, and the
  Playwright first-product flow now picks its photo in the form.
- Queries inside one transaction run one after the other, never under `Promise.all`: a
  transaction is one connection, and `pg` deprecates overlapping queries on a client.
- The Prisma generator enables the `relationJoins` preview feature. Without it, Prisma loads the
  relations of one `include` with parallel queries, which inside `withTenant` overlap on the
  transaction's single connection and raise the same `pg` deprecation (seen in
  `catalog.e2e-spec.ts`). With it, a relation load is one query with joins.
- **T079 walk-through run (2026-12-17)**, scripted in Playwright against the dev stack, steps 1–7
  and 9 of quickstart.md in Arabic then English: all pass. Step 8 is covered by
  `stock.e2e-spec.ts` (denial rows for `inventory.receive`) and `product-form-page.test.tsx` (no
  quantity fields). Machine times: SC-001 product 2.3 s, SC-002 10-line receipt 6.6 s; the
  owner's hand timing is still to do before T078.
- The run found three SKU-suggestion faults, now fixed:
  - Every Arabic product name became `ITEM`, so a second Arabic-named product collided with the
    first on save. `suggestSkus` now writes Arabic letters and digits in Latin
    (`تيشيرت قطن` → `TYSHYRTQ`, `أسود` → `ASW`); positions (`C1`, `S1`) remain only for parts
    with no letters or digits at all.
  - "Add sizes or colors" numbered Arabic colors over the new rows only, so a color got a
    different code than at creation, and it could suggest a SKU the product already had.
    `suggestSkus` takes the SKUs already used and skips them.
  - The same card re-proposed pairs removed when the product was made (`L / أبيض`). It now
    proposes only pairs with a newly typed size or color.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: has no dependencies.
- **Foundational (Phase 2)**: depends on Setup. The migrations (T008, T009) block every story's
  db tests. T011 to T014 block the services.
- **US1 (Phase 3)**: depends on Foundational. Every other story needs a product with variants.
- **US2 (Phase 4)**: depends on US1, which provides the product create path that T033 extends.
- **US3 (Phase 5)**: depends on US1 (`GET /admin/variants`, T022) and on US2's `InventoryModule`
  (T032).
- **US4, US5, US6 (Phases 6–8)**: each depends on US1 only. They can run in any order, or in
  parallel.
- **US7 (Phase 9)**: depends on US2's inventory service and stock panel.
- **Polish (Phase 10)**: depends on every story.

### Within Each Story

The order is: tests first (and failing), then shared schema, pure rules, service, controller,
frontend hooks, components, and page.

### Parallel Opportunities

- Setup: T002, T003, T006, and T007 run together after T001.
- Foundational: T011 to T014 run together. T015 runs beside them.
- In each story, the [P] test tasks run together. The frontend hooks and components ([P]) run
  beside the backend service.
- After US1: US4, US5, and US6 are independent. After US2: US3 and US7 are independent.
- Polish: T074 to T077 run together.

## Parallel Example: User Story 1

```text
# Tests first, together:
T016 catalog-integrity.db-spec.ts   T017 catalog.e2e-spec.ts   T018 product-form-page.test.tsx
# Then, beside the backend service T021:
T020 catalog.mapping.ts   T024 api.ts hooks   T025 variant-grid.tsx
```

## Parallel Example: After US2

```text
US3 (receipt): T037–T045      US7 (adjustment): T068–T073
US4 (photos):  T046–T051      US5 (categories): T052–T058      US6 (edit/archive): T059–T067
```

## Implementation Strategy

### MVP first (US1 + US2)

Phases 1–2, then US1 and US2. Stop and validate: a product with variants and opening stock,
available = physical − reserved. That is the admin half of the plan.md §18 first milestone, and
it unblocks week 4.

### Incremental delivery

1. **Days 1–2**: Setup, Foundational, then US1. Products exist.
2. **Day 3**: US2 and US3. Stock enters by opening and receipt.
3. **Day 4**: US7, US4, and US5. Corrections, photos, categories.
4. **Day 5**: US6 and Polish. The week's integration day (plan.md §18 daily routine).

If the week runs short, US6's delete paths and the photo reorder move to week 4 in the open. The
following stay in the week: opening balance, receipt, adjustment, and isolation (US2, US3, US7,
T074 and T075).
