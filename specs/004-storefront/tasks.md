---

description: "Task list for week 4: storefront browsing"
---

# Tasks: Storefront Browsing

**Input**: Design documents from `/specs/004-storefront/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-026 to FR-028 and constitution V make tests part of the feature. Within
each story, write the test first and watch it fail before the code makes it pass.

**Organization**: Tasks are grouped by user story, so each story can be implemented and
tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US5 from spec.md)

## Path and command conventions

- **Paths**:
  - Backend paths start at `apps/backend/`.
  - Frontend paths start at `apps/frontend/`.
  - Shared paths start at `packages/shared/`.
- **No migration** this week (data-model.md). `pnpm --filter @orderflow/api db:drift` must
  keep reporting no difference.
- **Citations**:
  - `data-model.md table.column` refers to the read and exposure rules in
    [data-model.md](./data-model.md).
  - Endpoint rows refer to [contracts/http-api.md](./contracts/http-api.md).
  - Types and schemas refer to [contracts/shared.md](./contracts/shared.md).
- **Public routes**:
  - Mark them `@PublicRoute()`.
  - Resolve the store with `StoresService.resolvePublic(slug)`, then read inside
    `TenantService.withTenant(store.id, …)` (research.md R1).
  - An unknown, malformed, or disabled slug answers 404 `store_not_found`.
  - Set `Cache-Control: no-cache` (R11).
  - Apply the `public` throttler (R12).
- **Exposure**: no public body carries `physical`, `reserved`, `sku`, `status`, `storageKey`,
  a store id, or the threshold (FR-024, data-model.md § Tables read).
- **Money**: a string with two decimals (week 3 research.md R10). The browser only formats it
  with `formatMoney`.
- **Text**:
  - Storefront text goes in `features/storefront/catalog/messages.ts` and
    `features/storefront/store/messages.ts` (ar and en).
  - Use logical Tailwind classes only, and no hard-coded `dir`.
  - Arabic is the default, and customer errors are in Arabic.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: The shared contract and the public-route plumbing every story uses.

- [X] T001 [P] Create packages/shared/src/storefront.ts per contracts/shared.md:
  - `STOREFRONT_PAGE_SIZE = 24` and `STOREFRONT_SEARCH_MAX = 100`.
  - `storefrontQuerySchema`, lenient: each field uses `.catch` so a bad value falls back to its
    default. `page` is an integer ≥ 1 (default 1), `category` a uuid or absent, `q` trimmed, cut
    to 100 characters, absent when empty.
  - The types `StorefrontQuery`, `StorefrontCategory`, `StorefrontStock`,
    `StorefrontProductCard`, `StorefrontVariant`, and `StorefrontProduct`.

  Export it from packages/shared/src/index.ts.
- [X] T002 [P] Write packages/shared/src/storefront.test.ts covering:
  - the default page, page 0 or `-1` or `abc` falling back to 1,
  - a 150-character `q` cut to 100,
  - a `q` of spaces becoming absent,
  - a `category` that is not a uuid being dropped.
- [X] T003 [P] Move apps/backend/src/modules/auth/throttled.decorator.ts to
  apps/backend/src/common/throttle/throttled.decorator.ts, so `catalog` imports nothing from
  `modules/auth` (research.md R12, `apps/backend/AGENTS.md`). Update the imports in
  auth.module.ts and auth.controller.ts. There:
  - Add a named `public` throttler: 300 per minute per IP, with the same `getTracker` as the
    auth routes.
  - Add a `@PublicThrottled()` decorator.
  - Keep the auth routes skipping it (`SkipThrottle({ public: true })` where needed), so their
    limits are unchanged.

  The 429 `too_many_requests` mapping already exists in
  apps/backend/src/common/errors/http-exception.filter.ts. Do not add another.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Store resolution, the rules module, the public controller skeleton, and the
storefront frame on the frontend.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T004 Add `resolvePublic(slug)` to apps/backend/src/modules/stores/stores.service.ts:
  - It returns `{ id, lowStockThreshold }` for an `Active` store, and null otherwise.
  - It reads `stores` only, as `findPublicBySlug` does (data-model.md `stores.status`,
    `stores.low_stock_threshold`).
  - `StoresModule` already exports `StoresService`.
- [X] T005 [P] Add `productNotFound()` (404 `product_not_found`) to
  apps/backend/src/modules/catalog/catalog.errors.ts, and move the week-2 `store_not_found`
  error into a reusable helper if it is only local to `stores.public.controller.ts` (an
  exported `storeNotFound()` in apps/backend/src/modules/stores/).
- [X] T006 Create apps/backend/src/modules/catalog/storefront-rules.ts with the pure functions
  of research.md R3–R7. Bodies are filled in by the story tasks below. This task fixes the
  signatures and the input row type `StorefrontRow`, the product with for-sale variants, stock
  rows, photos, `categoryId`, and `createdAt`, as loaded by T007.
- [X] T007 Create apps/backend/src/modules/catalog/storefront.service.ts with
  `loadCatalog(slug)`:
  1. `resolvePublic`, else throw `store_not_found`.
  2. One `withTenant(store.id)` Prisma query: `products` where `status = 'Published'`
     (data-model.md `products.status`) and some variant has `status = 'Published'`
     (data-model.md `product_variants.status`), including:
     - the published variants with `inventory { physicalQuantity, reservedQuantity }`,
     - `images { id, color, url, sortOrder }`,
     - `categoryId`, `createdAt`.
  3. Use `isForSale` from @orderflow/shared as the single rule (research.md R4).

  Select only the columns in data-model.md § Tables read. Never select data-model.md
  `product_variants.sku` or `product_images.storage_key`, which are not exposed.
  Register the service, and `StoresModule` in `imports`, in
  apps/backend/src/modules/catalog/catalog.module.ts.
- [X] T008 Create apps/backend/src/modules/catalog/storefront.public.controller.ts at
  `public/stores/:slug`:
  - `@PublicRoute()`, `@PublicThrottled()`, and `@Header('Cache-Control', 'no-cache')` on each
    handler.
  - The slug is lowercased and checked with `slugSchema`, and a bad one is `store_not_found`,
    as in `stores.public.controller.ts`.
  - Handlers are added by the stories.

  Register it in catalog.module.ts. Keep it out of every admin controller.
- [X] T009 [P] Add a helper in apps/backend/test/support/ that, as the owner connection, sets a
  variant's `physical_quantity` and `reserved_quantity` directly (data-model.md
  `inventory.physical_quantity`, `inventory.reserved_quantity`). Tests need reserved > 0 before
  week 7 exists (research.md R5). Reuse an existing factory or owner-pool helper if there is one.
- [X] T010 [P] Create apps/frontend/src/lib/brand-color.ts and brand-color.test.ts (research.md
  R9):
  - `brandTheme(primaryColor)` returns `null` unless the input matches `#rrggbb`.
  - Otherwise it returns `{ primary, primaryForeground }`, where the foreground is `#ffffff` or
    `#000000`, whichever has the higher WCAG contrast ratio.
  - Test a light yellow (→ black), a dark navy (→ white), `null`, `red`, and `#fff`.
- [X] T011 Create apps/frontend/src/app/layouts/storefront-layout.tsx:
  - It uses `usePublicStore(slug)` from `features/storefront/store/api.ts`.
  - It shows the loading and error-with-retry states, and the existing "store not found" view
    when the store answers 404.
  - The header shows the logo, or the first-letter badge with no logo, the store name linking to
    the base path, and the `LocaleSwitch`.
  - It sets `--primary` and `--primary-foreground` on its root from `brandTheme` (FR-004,
    FR-005).
  - It sets `document.title` to the store name.
  - It renders an `<Outlet/>` for the pages.

  Turn apps/frontend/src/features/storefront/store/store-page.tsx into the not-found view (drop
  the "coming soon" placeholder), and keep its messages.
- [X] T012 Rewrite apps/frontend/src/app/storefront-routes.tsx: under the base path, the
  `StorefrontLayout` wraps `index` (home), `p/:productId` (product), and `*` (page not found
  with a link to the store) (research.md R13). Pages are lazy only if it matters for size. The
  admin bundle stays separate as today.
- [X] T013 [P] Create apps/frontend/src/features/storefront/catalog/messages.ts with `ar` and
  `en`:
  - grid, empty store, "يبدأ من", "نفدت الكمية", "متوفر", "آخر N قطع", out of stock, search
    placeholder, no match, clear, pages, categories, all products, product not found, page not
    found, back to store, retry;
  - the error codes `product_not_found` and `too_many_requests` with the texts in
    contracts/http-api.md.

**Checkpoint**: Foundation ready. `GET /api/public/stores/:slug` still passes its week-2 tests,
and the storefront frame renders a store's identity with an empty outlet.

---

## Phase 3: User Story 1 - A customer opens the store and sees its products (Priority: P1) 🎯 MVP

**Goal**: The store's address shows its identity and a paged grid of for-sale products, with
price and a sold-out mark, stock first and sold-out last.

**Independent Test**: In a store with three products for sale, one archived product, and one
product whose only variant is archived, opening the address shows only the three, with the
store's name, logo, and color (spec US1).

### Tests for User Story 1

- [X] T014 [P] [US1] In apps/backend/src/modules/catalog/storefront-rules.spec.ts, add the card
  rules:
  - variant price `override ?? base` (data-model.md `product_variants.price_override`,
    `products.base_price`);
  - the card price is the minimum, and `priceFrom` is true only when the prices differ;
  - available is `max(0, physical − reserved)`, and 0 with no stock row;
  - `soldOut` when every for-sale variant has 0;
  - card photo: first general, then first of any color, then null;
  - ordering: stock first by `createdAt` desc, then sold out by `createdAt` desc;
  - a page cut of 24, and a page past the end giving `items: []` with the real `total`.
- [X] T015 [P] [US1] Create apps/backend/test/storefront.e2e-spec.ts, products-list part, against
  the real test database. Build a store with these products and check `GET
  /api/public/stores/:slug/products`:
  - for sale with stock,
  - for sale with every pair at 0,
  - archived,
  - published with only archived variants,
  - two variants with different prices,
  - one variant with physical 5 and reserved 5, set with T009.

  It must:
  - return only the for-sale ones, sold out last;
  - give the right `price` and `priceFrom`;
  - mark the reserved-out variant's product sold out (FR-027);
  - page at 24 (create 25 products in one test);
  - include no `physical`, `reserved`, `sku`, or `status` key anywhere in the body (FR-024);
  - send `Cache-Control: no-cache`.

### Implementation for User Story 1

- [X] T016 [US1] Implement in apps/backend/src/modules/catalog/storefront-rules.ts:
  - `variantPrice`, `available`, `toCard` (price, priceFrom, soldOut, imageUrl);
  - `sortCards`;
  - `pageOf(items, page)` returning `Page<StorefrontProductCard>` with `pageSize: 24`.

  Money uses Prisma `Decimal` comparisons and `toFixed(2)`, never floats. T014 must pass.
- [X] T017 [US1] Add `listProducts(slug, query)` to
  apps/backend/src/modules/catalog/storefront.service.ts: `loadCatalog`, then map with
  `toCard`, sort, and page. Category and search filters come in US3. Add the handler `GET
  products` to storefront.public.controller.ts. It parses the query with `storefrontQuerySchema`
  through the Standard Schema pipe (`@Query({ schema })`), or with a manual `.parse`, since the
  schema never rejects. T015 must pass.
- [X] T018 [P] [US1] Create apps/frontend/src/features/storefront/catalog/api.ts:
  - query keys scoped by slug;
  - `useStorefrontProducts(slug, query)` with `staleTime: 0` (research.md R11);
  - paths relative to `/api/public/stores/:slug` through `src/lib/api.ts`.
- [X] T019 [P] [US1] Create
  apps/frontend/src/features/storefront/catalog/components/product-card.tsx:
  - The photo, or a placeholder, has `alt` set to the product name and a fixed aspect ratio.
  - The name wraps without breaking the grid.
  - `formatMoney(price)` is prefixed by "يبدأ من" when `priceFrom`.
  - A sold-out badge appears only when `soldOut`, and no stock label otherwise (clarification).
  - It links to `p/:id`.
- [X] T020 [P] [US1] Create apps/frontend/src/features/storefront/catalog/components/pager.tsx.
  It shows previous and next plus "page N of M" from `total` and `pageSize`, and writes `page`
  to the search params. Arrows mirror correctly in RTL, through logical classes or rotate by
  direction.
- [X] T021 [US1] Create apps/frontend/src/features/storefront/catalog/home-page.tsx:
  - It reads `page` from `useSearchParams` with `storefrontQuerySchema`.
  - The grid is 2 columns on phones and 3–4 wider.
  - It has a loading skeleton, and an error with retry.
  - An empty store shows "products coming soon" (US1 scenario 8).
  - A page past the end shows the empty state with a link to page 1.
- [X] T022 [US1] Write apps/frontend/src/features/storefront/catalog/home-page.test.tsx with a
  mocked `api`:
  - cards render name and price;
  - "يبدأ من" shows only with `priceFrom`;
  - the sold-out badge shows only on `soldOut`;
  - an empty store shows the coming-soon state;
  - the next page updates the address.

**Checkpoint**: `/s/{slug}` shows the store's products in Arabic, with only for-sale items and
sold out last.

---

## Phase 4: User Story 2 - A customer chooses a size and a color on the product page (Priority: P1)

**Goal**: The product page shows photos that follow the chosen color, the sizes and colors
offered, each pair's price, and the stock label.

**Independent Test**: For a product with sizes S and M and colors black and white, where black M
has 2 available, white S has 0, and the others have stock, each pair's price, label, and photos
are right (spec US2).

### Tests for User Story 2

- [X] T023 [P] [US2] In storefront-rules.spec.ts, add:
  - `stockLabel(available, threshold)` at 0 (`sold_out`), 1 and the threshold (`low` with
    `left`), and threshold + 1 (`in_stock` with no `left`), using threshold 3 and threshold 5
    (data-model.md `stores.low_stock_threshold`);
  - `toProduct`: `sizes` and `colors` hold the distinct values in variant creation order and
    are empty when absent; `images` hold general first, then by color, each by sort order
    (data-model.md `product_images.color`, `product_images.sort_order`); each photo's color is
    re-spelled to the matching variant's spelling, case-insensitively (research.md R8);
    `soldOut` is set.
- [X] T024 [P] [US2] Add a product-detail part to apps/backend/test/storefront.e2e-spec.ts:
  - `GET /api/public/stores/:slug/products/:id` for the US2 product returns only for-sale
    variants;
  - an override price appears on its pair;
  - black M is `{ state: 'low', left: 2 }`;
  - white S is `sold_out`;
  - a pair with 10 has no `left` key;
  - a pair with physical 4 and reserved 2 gives `left: 2` (FR-027);
  - an archived variant's pair is absent;
  - no `sku`, `physical`, `reserved`, `status`, or `storageKey` appears.

### Implementation for User Story 2

- [X] T025 [US2] Implement `stockLabel` and `toProduct` in
  apps/backend/src/modules/catalog/storefront-rules.ts. T023 must pass.
- [X] T026 [US2] Add `getProduct(slug, id)` to storefront.service.ts (from `loadCatalog`, or a
  narrower single-product query with the same `where`), and the handler `GET products/:productId`
  to the controller with `ParseUUIDPipe({ errorHttpStatusCode: 404 })`. A product that is not
  found or not for sale throws `productNotFound()`. T024 must pass.
- [X] T027 [P] [US2] Add `useStorefrontProduct(slug, id)` to
  apps/frontend/src/features/storefront/catalog/api.ts, with `staleTime: 0`.
- [X] T028 [P] [US2] Create
  apps/frontend/src/features/storefront/catalog/components/photo-gallery.tsx:
  - It takes the photos and the chosen color.
  - It shows that color's photos when there are any, then the general ones, then a placeholder
    (FR-018).
  - It has a main image and thumbnails, and swipes on touch with no new dependency.
- [X] T029 [P] [US2] Create
  apps/frontend/src/features/storefront/catalog/components/option-picker.tsx with size and color
  buttons:
  - a combination with no for-sale variant is not offered;
  - a `sold_out` pair is shown disabled and cannot become the selection (FR-012);
  - it renders nothing for an option the product lacks (US2 scenario 7);
  - it auto-selects when the product has a single variant.
- [X] T030 [US2] Create apps/frontend/src/features/storefront/catalog/product-page.tsx:
  - The `color` and `size` choice lives in the search params (US2 scenario 9).
  - The price is the chosen pair's, or the lowest with "يبدأ من" before a choice.
  - The stock label is "متوفر", or "آخر N قطع" from `left`, or out of stock.
  - It shows the name and the description, keeping line breaks.
  - It has a back link to the grid.
  - A 404 shows "product not found" with a link to the store.
  - There is no add-to-cart or quantity control (week 5).
  - It sets `document.title` to the product and store name.
- [X] T031 [US2] Write apps/frontend/src/features/storefront/catalog/product-page.test.tsx:
  - choosing black shows the black photos;
  - a color with no photo shows the general ones;
  - white S is disabled;
  - black M shows "آخر 2 قطع";
  - a pair with an override shows its price;
  - a shared address with `?color=&size=` opens with that pair chosen;
  - a 404 shows the not-found view.

**Checkpoint**: Clicking a card opens a product page whose stock and photos match the admin's
data.

---

## Phase 5: User Story 4 - A customer reads the store in Arabic or in English (Priority: P1)

**Goal**: The storefront opens in the store's default language, switches between RTL Arabic and
LTR English, and remembers the choice per store on the device.

**Independent Test**: The home page, a category, a no-match search, the product page, and the
not-found page all render correctly in both languages (spec US4).

### Tests for User Story 4

- [X] T032 [P] [US4] In apps/frontend/src/stores/ui-store.test.ts (create it if absent), check:
  - `storefrontLocale` per slug is saved and read back;
  - a slug with no entry falls back to the given default;
  - setting a storefront's locale does not change another slug's entry.

### Implementation for User Story 4

- [X] T033 [US4] Extend apps/frontend/src/stores/ui-store.ts with
  `storefrontLocale: Record<string, Locale>` and `setStorefrontLocale(slug, locale)`, persisted
  in the same store (research.md R10). T032 must pass.
- [X] T034 [US4] In apps/frontend/src/app/layouts/storefront-layout.tsx, once the store loads,
  set the locale to `storefrontLocale[slug] ?? store.defaultLanguage`. Pass an `onChange` to
  `LocaleSwitch` (extend apps/frontend/src/components/locale-switch.tsx with that optional prop)
  that also writes `setStorefrontLocale(slug, …)`. `AppProviders` already sets `lang`, `dir`,
  and the Radix direction.
- [X] T035 [US4] Review every storefront component from T011–T030 for:
  - logical classes only (`ms/me/ps/pe/start/end/text-start`);
  - mirrored arrows;
  - prices through `formatMoney(…, locale)`;
  - numbers in "آخر N قطع" through `formatNumber`;
  - every string from `messages.ts`;
  - product text never translated.

  Add an English-rendering case to home-page.test.tsx and product-page.test.tsx that checks
  English text and `dir="ltr"` on `<html>`.

**Checkpoint**: Switching language flips direction and text everywhere, and the admin's language
on the same browser stays as it was.

---

## Phase 6: User Story 5 - A wrong address, a closed store, or another store's product is not found (Priority: P1)

**Goal**: Unknown and disabled stores, archived or foreign products, and bad paths all show
"not found" in the customer's language, and nothing leaks across stores.

**Independent Test**: An unknown slug, a disabled store, an archived product, and store B's
product id under store A's address each show not found, revealing nothing about store B (spec
US5).

### Tests for User Story 5

- [X] T036 [P] [US5] Add a not-found part to apps/backend/test/storefront.e2e-spec.ts:
  - the products and categories routes on an unknown slug, a malformed slug, and a `Disabled`
    store (set by SQL) answer 404 `store_not_found` alike;
  - a product id that is not a uuid, does not exist, is archived, or has only archived variants
    answers 404 `product_not_found` with identical bodies;
  - a request carrying a signed-in staff member's session cookie of the same store gets exactly
    the same body as an anonymous one (FR-003).
- [X] T037 [P] [US5] Extend apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts
  (FR-026):
  - under store A's slug, store B's published, in-stock product id answers 404
    `product_not_found`;
  - store B's category id as `?category=` answers `items: []`;
  - store A's category list and grid contain no store B id;
  - store B's variant id appears nowhere in store A's responses.

### Implementation for User Story 5

- [X] T038 [US5] Make T036–T037 pass in storefront.service.ts and the controller. The foreign
  product is already invisible under `withTenant`, so check that the not-found path does not
  branch on why it was not found (one `productNotFound()` throw). Map
  `store_not_found`, `product_not_found`, and `too_many_requests` to their Arabic and English
  texts through the frontend error-message helper (apps/frontend/src/lib/error-messages.ts or
  the feature's `messages.ts`, following the week-3 pattern).
- [X] T039 [US5] Make the frontend not-found views consistent:
  - the store-not-found view (in the layout, T011);
  - product not found (T030);
  - the `*` route (T012).

  Each has an icon, an Arabic or English message, and a link back to the store, or none for a
  missing store. Add a test case for each to the relevant page test.

**Checkpoint**: Every not-found path looks the same to the customer, and scenario 12 covers the
storefront.

---

## Phase 7: User Story 3 - A customer narrows the grid by category or by search (Priority: P2)

**Goal**: Category navigation (active and non-empty only) and Arabic-aware name search, both in
the address and both working with pages.

**Independent Test**: With categories "قمصان" and "بناطيل" and a hidden "تخفيضات", filter by
each visible category, search part of a name in Arabic and English, and clear both (spec US3).

### Tests for User Story 3

- [X] T040 [P] [US3] In storefront-rules.spec.ts, add:
  - `normalizeForSearch`: `أبيض`/`ابيض`/`إبيض`/`آبيض` all equal; `قميصة` vs `قميصه`; `مستشفى` vs
    `مستشفي`; diacritics (`قَمِيص`) and tatweel (`قمـــيص`) removed; case folded (`Shirt` vs
    `SHIRT`); spaces collapsed;
  - `filterCards` by category id and by search on the product name only (research.md R7);
  - `listedCategories`: only `Active` categories with a shown product, by `sort_order` then name
    (data-model.md `categories.status`, `categories.sort_order`).
- [X] T041 [P] [US3] Add a category and search part to apps/backend/test/storefront.e2e-spec.ts:
  - `GET categories` lists the active non-empty ones in order, leaves out a hidden category and
    an empty one, and has no `status` key;
  - `?category=` filters with its own `total`;
  - a product in a hidden category is still in the unfiltered grid and in search (US3
    scenario 3);
  - `?q=ابيض` finds `قميص أبيض`;
  - `?q=` with 150 characters does not fail;
  - a malformed `page` or `category` is ignored, not 400.

### Implementation for User Story 3

- [X] T042 [US3] Implement `normalizeForSearch`, `filterCards`, and `listedCategories` in
  apps/backend/src/modules/catalog/storefront-rules.ts. Wire `category` and `q` into
  `listProducts`. Add `listCategories(slug)` to storefront.service.ts: the categories are read
  in the same `withTenant`, with only the columns in data-model.md `categories.*`. Add the
  handler `GET categories`. T040 and T041 must pass.
- [X] T043 [P] [US3] Add `useStorefrontCategories(slug)` to
  apps/frontend/src/features/storefront/catalog/api.ts.
- [X] T044 [P] [US3] Create
  apps/frontend/src/features/storefront/catalog/components/category-nav.tsx: "all products" plus
  the listed categories, as a horizontally scrollable row on phones. The active one is marked.
  Choosing one sets `category` and resets `page`.
- [X] T045 [P] [US3] Create
  apps/frontend/src/features/storefront/catalog/components/search-box.tsx:
  - It submits on enter and writes `q`, resetting `page`.
  - A clear button removes `q`.
  - `maxLength` is 100.
  - It sits in the storefront header (T011) or at the top of the home page, both reachable on
    phones.
- [X] T046 [US3] Wire both into home-page.tsx:
  - read `category` and `q` from the address;
  - a no-match state says so and offers to clear (US3 scenario 5);
  - a shared filtered address opens the same list (US3 scenario 6).

  Extend home-page.test.tsx with a category click, a search submit, no match, and clear.

**Checkpoint**: All five stories work. The first milestone's customer half is complete.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: The milestone test, documentation, and the week's quality gates.

- [X] T047 Create e2e/first-milestone-storefront.spec.ts (Playwright, FR-028, SC-001), reusing
  the helpers of e2e/first-product-with-stock.spec.ts:
  1. A merchant creates a product with 2 colors and 2 sizes, opening stock (one pair 0, one pair
     2), and a photo per color.
  2. Open `/s/{slug}`. The page is `dir="rtl"`, with the store name and the product card.
  3. Open the product. The pair with 0 is disabled, and the pair with 2 shows "آخر 2 قطع".
  4. Pick the other color, and its photo shows.
  5. Switch to English. The page is `dir="ltr"`, and reload keeps it.
- [X] T048 [P] Update the storefront tests that existed before this week (e2e/members-and-storefront.spec.ts,
  apps/backend/test/public-stores.e2e-spec.ts, and any frontend test of the old "coming soon"
  page) so they match the new pages without weakening their checks.
- [X] T049 [P] Measure the storefront's built bundle (`pnpm --filter @orderflow/web build`) and
  confirm that no admin chunk loads on `/s/{slug}` (network tab, or a check of the route's
  chunks). Record the storefront's initial JS size in this file's notes, for SC-002.
- [X] T050 Update the plan.md header "Delivery status" line to name weeks 0–4 as done and week 5
  as next, and §23's progress sentence (step 5 done), once T051 passes.
- [X] T051 Run quickstart.md end to end:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @orderflow/api test:db`,
    `pnpm --filter @orderflow/api test:e2e`, `pnpm test:e2e`, and `db:drift`;
  - the manual walk-through in Arabic and English at phone and desktop width;
  - the SC-002 and SC-003 timings.

  Record any deviation in this file before closing the week.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependency. T001–T003 can run together.
- **Foundational (Phase 2)**: needs T001. T004 → T007 → T008 in order. T005, T009, T010, and T013
  are parallel. T011 needs T010. T012 needs T011.
- **US1 (Phase 3)**: needs Phase 2. It is the MVP.
- **US2 (Phase 4)**: needs Phase 2. It uses US1's `loadCatalog` and card link, but can be built
  beside US1 by a second pair of hands.
- **US4 (Phase 5)**: needs Phase 2. Its T035 review runs after the US1 and US2 pages exist.
- **US5 (Phase 6)**: needs Phase 2. T038–T039 run after US1 and US2 handlers exist.
- **US3 (Phase 7)**: needs US1's grid (`listProducts`, home page).
- **Polish (Phase 8)**: needs every story. T050 needs T051.

### Within Each User Story

- Write the tests first, and watch them fail.
- Rules, then service, then controller, then frontend api, then components, then page.
- The story is complete at its checkpoint before moving on.

### Parallel Opportunities

- T001, T002, T003.
- T005, T009, T010, T013, once T004 is underway.
- In US1: T014 and T015, then T018, T019, and T020 beside T016–T017.
- In US2: T023 and T024, then T027, T028, and T029 beside T025–T026.
- US4's T032–T034 beside US2.
- In US5: T036 and T037.
- In US3: T040 and T041, then T043, T044, and T045 beside T042.
- In Polish: T048 and T049.

---

## Parallel Example: User Story 1

```bash
# Tests first, together:
Task: "T014 card rules in apps/backend/src/modules/catalog/storefront-rules.spec.ts"
Task: "T015 products list in apps/backend/test/storefront.e2e-spec.ts"

# Frontend pieces beside the backend implementation (T016–T017):
Task: "T018 useStorefrontProducts in apps/frontend/src/features/storefront/catalog/api.ts"
Task: "T019 product-card.tsx"
Task: "T020 pager.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2.
2. Phase 3 (US1): the store's grid, with for-sale filtering, prices, and sold out last.
3. **Stop and validate**: open `/s/{slug}` and run quickstart step 2.

### Incremental Delivery

1. US1: the grid. The customer can see what the store sells.
2. US2: the product page. Per-pair availability, which is the week's point.
3. US4: the language and direction pass over US1 and US2 (Definition of Done item 8).
4. US5: every not-found path and scenario 12 on the storefront.
5. US3: category and search.
6. Polish: the first-milestone Playwright test, then quickstart, then the plan.md status.

If the week slips, US3's search (T040 normalization, T045) is the first part to move to week 5,
in the open. The category navigation stays.

---

## Notes

- [P] tasks touch different files and have no dependency on an unfinished task.
- No migration, no new dependency, and no admin change this week.
- Reserved quantity is 0 in real use until week 7. Tests set it with SQL (T009), so
  available = physical − reserved is proven now.
- Leave every change uncommitted for the owner to review.

---

## Implementation Notes and Deviations

Recorded during `/speckit-implement` (2026-12-17).

**T051 status.** Every automated check passes:

- `pnpm lint` and `pnpm typecheck`.
- `pnpm test`: shared 252, API 98 with 1 skipped, web 94.
- `test:db`: 207 passed, 7 skipped in the future-week scenario suites, unchanged.
- The API `test:e2e`: 97, of which 11 are new.
- Playwright `pnpm test:e2e`: 6, including `first-milestone-storefront.spec.ts`.
- `db:drift`: "No difference detected".

Manual walk-through, 2026-12-17:

- **Claude, read-only on the owner's dev store**: Arabic at 375 px and English at 1366 px; search
  with no match; a category filter; the sold-out and in-stock product pages; product, page, and
  store not found; the language kept after a reload and the admin's own language untouched.
- **SC-002**: 2.2 s in three runs, on the production build (`vite preview`), with Fast 4G-like
  throttling (150 ms latency, 9 Mbps) and a 4× slower CPU, with an empty cache. The dev server
  is not a fair measure (about 21 s, unbundled modules).
- **The owner** then tested and closed the week. T050 and T051 were checked at the owner's
  request.
- **Change from the review**: a sold-out size or color button is no longer filled when it is the
  chosen one. It shows dashed and struck through, with a ring
  (`components/option-picker.tsx`).

**T049, bundle.** The storefront route chunk is 30.2 kB (8.4 kB gzip). It imports only the shared
`index` chunk and `locale-switch`. `admin-routes` (252.7 kB, 63.0 kB gzip) is reached only
through the lazy import in `index`, so `/s/{slug}` never loads it. The shared `index` chunk is
734 kB (231 kB gzip). It was already that large in week 3, and is the first thing to split if
SC-002 fails on a throttled phone.

**Deviations from the task text:**

- T003: `Throttled()` now also skips the `public` limit, and `PublicThrottled()` skips `ip` and
  `email`, because every `ThrottlerGuard` runs every named limit. `ThrottlerModule.forRoot` stays
  in `AuthModule`; the module is global.
- T005: the week-3 admin already exports `productNotFound()` with code `not_found`, so the
  storefront's 404 is `storefrontProductNotFound()` (`product_not_found`).
  `storeNotFound()` moved to `modules/stores/stores.errors.ts`, and the week-2 public controller
  uses it.
- T006, T016, T025, T042: the rules were written in one pass, with their spec first.
  `orderedImages` is exported too. A photo whose color matches no for-sale variant is left out
  of the product page and the card, because it could never be chosen.
- T011 and T012: the layout wraps the `Routes` as `children` rather than rendering an `<Outlet/>`,
  and the routes are absolute under the base path. Each page takes `slug` (and `home`) as props,
  so page tests need no router context. The search box sits at the top of the home page, not in
  the header.
- T029 and T030: the pure helpers (`Choice`, `effectiveChoice`, `chosenVariant`, `photosFor`)
  live in `features/storefront/catalog/choice.ts`. The `react-refresh` lint rule allows only
  components in a component file. The gallery and the search box reset through a React `key`
  instead of an effect (`react-hooks/set-state-in-effect`).
- T033 and T034: `ui-store` now persists `adminLocale` and `storefrontLocale`, not `locale`.
  `setLocale` is the admin's switch, `setStorefrontLocale(slug, …)` is the customer's, and
  `showLocale` opens a storefront in its default without remembering it. Locally the admin and
  every store share one origin, so a store's language must not change the admin's (quickstart
  step 6). A stored pre-week-4 `locale` is read as the admin's.
- T038: the storefront's error texts (`product_not_found`, `too_many_requests`) live in
  `features/storefront/catalog/messages.ts`, and `LoadError` shows the 429 text.
  `lib/error-messages.ts` is unchanged.
- US3: a search keeps the chosen category, and both reset the page to 1. The category stays
  marked, so the narrowing is visible.
- T048: `public-stores.e2e-spec.ts` needed no change. `e2e/members-and-storefront.spec.ts` now
  expects the store name in the header link, the Arabic "coming soon" page, and `dir="rtl"`
  even after the admin switched to English.
- Tests also gained `test/support/storefront.ts` (SQL set-up as the owner) and
  `features/storefront/catalog/test-api.ts` (fetch answered by path).
- Design pass after the walk-through: a brand-colored top strip, a 64px header, and a footer
  with the store name, the Cairo year (`formatYear`), and "powered by OrderFlow". The home page
  has a title row (all products, the category, or the search) with a product count, rounded
  search beside it, and borderless 3:4 cards. The product page has a breadcrumb (home, listed
  category, product), a skeleton while loading, a stock pill with a colored dot, a sticky info
  column on desktop, thumbnails beside the photo, and a "Description" section. A store with
  nothing for sale still shows only "coming soon". Notices inside a titled page use `h2`.
