# Research: Storefront Browsing

Every unknown in the plan's Technical Context is settled here. The decisions build on week 2
(`specs/002-store-onboarding/research.md` R7 RLS, R8 address, R10 abuse limits) and week 3
(`specs/003-product-catalog/research.md` R10 money, R13 lists, R14 for sale).

## R1. How a public request reads one store under RLS

**Decision**:

1. The controller takes the slug from the path and validates it with the shared `slugSchema`. A
   malformed slug is answered as an unknown store (404 `store_not_found`), as week 2 does.
2. `StoresService.resolvePublic(slug)` returns `{ id, lowStockThreshold }` for an active store,
   or null. It reads `stores`, whose SELECT policy is open (week 2 R7), and nothing else.
3. Every catalog and stock read then runs inside `withTenant(store.id, tx => ...)`. RLS shows
   that store's rows and nothing else.

No new database function and no `SECURITY DEFINER`.

**Rationale**:

- The slug only picks the store (plan.md §11.3, FR-003). After that, the same
  transaction-local `app.store_id` that guards the admin guards the storefront (FR-025,
  constitution II).
- A query that forgets `store_id` returns nothing from another store, because the RLS policy
  already applies to `orderflow_app`.

**Alternatives considered**:

- A `SECURITY DEFINER` function that returns the catalog by slug. Rejected: it bypasses RLS
  inside the function, which is exactly the defense FR-025 keeps.
- Opening the catalog tables' SELECT policy to everyone, like `stores`. Rejected: inventory
  quantities and archived rows would become readable without a store context.

## R2. Where the storefront code lives

**Decision**:

- **Backend.** The `catalog` module gains `storefront.public.controller.ts` and
  `storefront.service.ts`. Catalog owns products, variants, photos, and categories. It reads
  the variant's stock row through the relation it already includes in its admin mapping
  (`catalog.mapping.ts`). The `catalog` module imports `StoresModule` for `resolvePublic`.
- **Frontend.** A new feature `features/storefront/catalog`, with the home grid and the product
  page. The existing `features/storefront/store` keeps the store's identity and the "store not
  found" page. A new `app/layouts/storefront-layout.tsx` puts the two together. A layout may use
  several features; a feature may not import another.

**Rationale**:

- Admin and public endpoints never share a controller (`apps/backend/AGENTS.md`), so a guard
  cannot be dropped by mistake.
- A `storefront` backend module would read catalog tables directly. AGENTS.md forbids that
  across modules.
- Reading `inventory` as a relation of the variant is week 3's own precedent for the admin
  list. Writes to stock stay in `InventoryService`.

**Alternatives considered**:

- `InventoryService.availableFor(tx, variantIds)` called from catalog. This is a second round
  trip for the same rows, and nothing gains from it while the read is this simple. If week 7's
  reservation adds logic to "available", this read moves to that service in the same commit.

## R3. Building the grid: filter, sort, and page in the API process

**Decision**:

- `StorefrontService.listProducts` loads, in one Prisma query inside `withTenant`, every
  `Published` product of the store that has at least one `Published` variant, with:
  - its for-sale variants and their stock rows,
  - its photos (id, color, url, sort order),
  - its category id and `createdAt`.
- Pure functions in `catalog/storefront-rules.ts` then:
  - filter by category and search,
  - compute each card's price and sold-out flag,
  - sort with stock first, newest first, then sold out, newest first,
  - cut the page of 24.

**Rationale**:

- The pilot store carries fewer than 300 SKUs (week-3 clarification). One store's whole
  for-sale catalog is a few hundred small rows, a single indexed query, and well under the
  SC-002 budget.
- The rules are plain functions with fast unit tests, as AGENTS.md asks for business rules.
  The sold-out-last order needs per-product availability. In SQL that would be a hand-written
  aggregate query with the Arabic normalization repeated in SQL.

**Limit and upgrade path**: if a store passes about 2,000 for-sale variants, move filtering,
ordering, and paging into a SQL view `storefront_products` with a normalized-name column and a
trigram index. The response contract (contracts/http-api.md) does not change. This trigger is
written in the plan's Complexity Tracking.

**Alternatives considered**:

- Prisma `skip/take` with `orderBy createdAt`. Rejected: it cannot put sold-out products last,
  because availability is derived from another table.
- A raw SQL query now. Rejected for now: it is more code and more test surface than the pilot
  needs, and the rules end up in SQL strings instead of unit-tested functions.

## R4. What "for sale" and "listed category" mean

**Decision**:

- A variant is shown when the shared week-3 rule says so:
  `isForSale(product, variant)`, which means the product and the variant are both `Published`.
- The store must also be `Active`, which R1 already checks.
- A product is shown when at least one variant is for sale.
- A category is listed when it is `Active` and at least one shown product belongs to it,
  ordered by `sort_order` and then name.

**Rationale**: one definition for the admin, the storefront, and week 5's checkout
(`specs/003-product-catalog/research.md` R14). A hidden category still never hides products
(spec US3 scenario 3).

## R5. Availability and the stock label

**Decision**:

- `available = max(0, physical − reserved)` per variant, summed over its stock rows. There is
  one default warehouse, so there is one row. A missing row counts as 0.
- The API turns it into `stock`, one of:
  - `{ state: 'in_stock' }` when available is above the store's `low_stock_threshold`,
  - `{ state: 'low', left: n }` when `1 ≤ n ≤ threshold`,
  - `{ state: 'sold_out' }` when available is 0.
- The exact number is sent only in the `low` state (clarification, FR-012, FR-024).
- A product card carries only `soldOut: boolean` (clarification). It is true when every
  for-sale variant is `sold_out`.
- Physical and reserved are never in any public response.

**Rationale**:

- The server decides availability (constitution I, FR-010). The browser only renders a label.
- Reusing `low_stock_threshold`, default 3, gives the merchant one number for both the week-11
  dashboard and the storefront.

**Test note**: reservation arrives in week 7, so reserved is 0 in real use today. Tests set
`reserved_quantity` directly with SQL as the owner, and check that available = physical −
reserved (FR-027).

## R6. Prices

**Decision**:

- The variant's price is `priceOverride ?? product.basePrice`, computed in the API and sent as
  a string with 2 decimals (week 3 R10).
- A card carries `price` (the lowest for-sale variant price) and `priceFrom: boolean` (true when
  for-sale variants have more than one distinct price).
- The browser formats it with `formatMoney` and never does arithmetic on it.

**Rationale**: FR-008 and FR-009. Strings avoid floating-point drift between Prisma's `Decimal`
and JSON.

## R7. Search

**Decision**:

- `q` is trimmed. Empty or only spaces means no search, and anything past 100 characters is cut
  off. This happens in the shared `storefrontQuerySchema`.
- Matching uses `normalizeForSearch(text)` in `storefront-rules.ts`:
  - lower case (`toLocaleLowerCase('en')`),
  - `أ إ آ ٱ` → `ا`, `ة` → `ه`, `ى` → `ي`,
  - Arabic diacritics (U+064B–U+0652) and tatweel (U+0640) removed,
  - runs of spaces collapsed.
- A product matches when its normalized name contains the normalized query.

**Rationale**:

- Egyptian customers type hamza and taa marbuta inconsistently, so `قميص ابيض` must find
  `قميص أبيض` (FR-015).
- Removing diacritics and tatweel costs nothing, and these marks are common in pasted product
  names.

**Alternatives considered**:

- PostgreSQL `unaccent` plus `pg_trgm`. Rejected for now: it needs an extension, and it does not
  fold the Arabic letter variants without a custom dictionary. It joins the SQL upgrade path in
  R3.

## R8. Photos per color

**Decision**:

- The product response carries every photo as `{ id, url, color }`, in this order:
  1. general photos (no color), by `sort_order`,
  2. then each color's photos, by `sort_order`.
- The product page shows the chosen color's photos when that color has any, and otherwise the
  general photos, and otherwise a placeholder (FR-018).
- Matching a photo's color to a variant's color uses week 3's case-insensitive comparison
  (`specs/003-product-catalog/research.md` R9). The API sends each photo's color as the
  variant's spelling, so the browser compares exact strings.
- The card photo is the first general photo, then the first photo of any color, then a
  placeholder (FR-013).

## R9. Store identity and the brand color

**Decision**:

- `PublicStore` is unchanged: name, slug, logo URL, primary color, and default language.
- `lib/brand-color.ts`:
  - accepts only `#rrggbb`, and anything else means the default theme;
  - computes WCAG relative luminance;
  - picks `#ffffff` or `#000000` text, whichever has the higher contrast ratio (FR-005).
- The storefront layout sets `--primary` and `--primary-foreground` on its root element, so
  shadcn components pick up the brand.
- With no logo, the existing first-letter badge stays (FR-004).

**Rationale**:

- No store can set a color before week 11, so most stores have none. The rule still has to
  hold when the settings screen arrives, and it is a 20-line pure function with a unit test.
- Scoping the variables to the storefront root keeps the admin's theme untouched.

## R10. Language per store on the same device

**Decision**:

- `ui-store` gains `storefrontLocale: Record<slug, Locale>`, persisted with the rest.
- When the storefront layout opens, it uses the saved choice for that slug, or the store's
  `defaultLanguage`, and calls `setLocale`.
- The storefront's `LocaleSwitch` writes both the current locale and that slug's entry.
- The existing `AppProviders` sets `lang`, `dir`, and the Radix `DirectionProvider` from the
  locale, as it does today.

**Rationale**:

- On a subdomain, storage is already per store. Locally, `/s/{slug}` shares the admin's origin,
  and the admin's English must not flip a customer's Arabic store (FR-020).
- Direction comes from the locale and is never hard-coded (FR-021).

## R11. Freshness and caching

**Decision**: the three catalog responses send `Cache-Control: no-cache`. Photos keep their own
long caching. The frontend uses TanStack Query with `staleTime: 0` for these queries, so they
refetch on mount, which means each page load refreshes them.

**Rationale**: SC-004 asks for new stock to show at the next page load. Live updates are out of
scope this week.

## R12. Abuse limits on public reads

**Decision**:

- The throttler options and the `@Throttled()` decorator move from `modules/auth/` to
  `common/throttle/`, so `catalog` does not import from another module (`apps/backend/AGENTS.md`).
- The public storefront routes get `@nestjs/throttler`, through a second named throttler
  `public`: 300 requests per minute per IP. This is about five pages a second, far above a
  person browsing, but it slows a scraper.
- The IP comes from the existing `trust proxy` setting (`configure-app.ts`), as on the auth
  routes.

**Rationale**:

- The catalog is public by design, but unlimited anonymous reads invite scraping and load.
- The week-2 throttler and its in-memory storage are already in the app (week 2 R10).

**Alternatives considered**: no limit, which leaves the only public data API unguarded. A
per-slug limit was also rejected: it would let one scraper starve a store for everyone.

## R13. Frontend routes and the address

**Decision**: under the storefront base path (`/` on a subdomain, `/s/{slug}` locally):

| Path | Page |
|---|---|
| `/` with `?page=&category=&q=` | the grid, with category navigation and search |
| `/p/:productId` | the product page; `?color=&size=` keeps the choice when the link is shared |
| anything else | "page not found", with a link to the store |

- The search and filters are read from and written to `useSearchParams`, and parsed with the
  shared `storefrontQuerySchema`. A value that fails to parse is ignored.
- A page number past the last page answers an empty page with `total`. The UI shows the empty
  state with a link to page 1.

**Rationale**: FR-016 and FR-019 ask for shareable links. The query schema is shared, so the
API and the address agree on what a valid page, category, or search is.

## R14. Tests this week

**Decision**:

- **Shared (Vitest)**: `storefront.test.ts` checks `storefrontQuerySchema` (page bounds, the
  100-character cut, empty `q`, a category id that is not a uuid).
- **Backend unit (Jest)**: `storefront-rules.spec.ts` checks:
  - the stock label at threshold − 1, threshold, threshold + 1, 0, and with reserved stock,
  - the starting price and `priceFrom`,
  - the sort order,
  - search normalization (hamza, taa marbuta, alef maqsura, diacritics, case),
  - the page cut and a page past the end.
- **API e2e (supertest, against the real test database)**: new `storefront.e2e-spec.ts`:
  - for-sale filtering: an archived product, an archived variant, and a product whose only
    variant is archived;
  - a hidden category's products still listed, and the category list;
  - available = physical − reserved, with reserved set by SQL;
  - no physical or reserved quantity in any body, and no number above the threshold;
  - 404 for an unknown store, a disabled store, an archived product, and a foreign product id;
  - a staff session changes nothing;
  - the `Cache-Control` header.
- **Scenario 12**: `scenario-12-tenant-isolation.e2e-spec.ts` gains store B's product,
  variant, and category ids requested under store A's address. All are answered as not found.
- **Frontend (Vitest + RTL)**:
  - `home-page.test.tsx`: the sold-out mark, the empty store, and no search match;
  - `product-page.test.tsx`: the color switches the photos, an out-of-stock pair cannot be
    chosen, the "only N left" label, and the price of the chosen pair;
  - `brand-color.test.ts`;
  - the `ui-store` per-store locale.
- **Playwright**: `e2e/first-milestone-storefront.spec.ts`:
  1. A merchant creates a product with two colors, sizes, and stock in the admin.
  2. The storefront at `/s/{slug}` shows it in Arabic, right to left.
  3. The product page shows each pair's availability.
  4. Switching to English turns the page left to right.

**Rationale**: FR-026 to FR-028 and constitution V. The rules are database-backed through the
e2e suite, which runs against a real PostgreSQL with the `orderflow_api` role. No mock stands in
for the database.
