# Research: Release Candidate — Store Identity, Isolation, and Acceptance

Decisions taken while planning `specs/012-release-candidate`. Each has a decision, its rationale,
and what was rejected.

## R1. Identity columns: four new columns on `stores`, one for the logo's file

**Decision**: One Prisma migration adds five nullable columns to `stores`:

| Column | Type | Rule |
|---|---|---|
| `description` | `text` | at most 500 characters, trimmed, empty stored as `NULL` |
| `contact_phone` | `text` | E.164 `+20` (the shared phone rule) |
| `contact_email` | `text` | at most 254 characters, lowercased |
| `contact_address` | `text` | at most 200 characters |
| `logo_storage_key` | `text` | the logo's key on the photos disk, set with `logo_url` |

A hand-written migration in the same folder adds the CHECKs (lengths, `contact_phone ~
'^\+20(10|11|12|15)[0-9]{8}$'`, `primary_color ~ '^#[0-9a-f]{6}$'`, and `(logo_url IS NULL) =
(logo_storage_key IS NULL)`), and grants `UPDATE` on the five new columns to `orderflow_app`.

**Rationale**: E-01 allows additive columns. The contact details are one value each, read
together with the store, and shown on every storefront page; a separate table would need its own
RLS, grants, and join for no gain. `logo_storage_key` mirrors `product_images.storage_key`, so a
replaced or removed logo's file can be deleted without parsing a URL. The week-1 `app_role`
migration granted `UPDATE` per column when it ran, so new columns get no grant unless the
migration adds one (AGENTS.md § Migrations).

**Alternatives rejected**:
- A `store_contacts` table: one row per store, so a join and an RLS policy for nothing.
- A JSON `contact` column: no CHECK per field, and the phone rule would live only in the API.
- Deriving the file key from `logo_url`: the URL format belongs to the disk driver.

## R2. Slug, store code, currency, and timezone cannot be updated by the API role

**Decision**: The same hand-written migration runs `REVOKE UPDATE (slug, currency, timezone) ON
stores FROM orderflow_app` (`store_code` was never granted, `app_role` migration). The identity
schema strips unknown keys, so a request carrying them changes nothing (FR-005).

**Rationale**: FR-005 says no request may change them. Nothing in the API updates them today, so
the revoke costs nothing and turns the rule into a database fact, which
`record-rules.db-spec.ts` can test as `orderflow_app`.

**Alternatives rejected**: relying on the schema alone. It works, but a later route could pass the
field through by mistake.

## R3. Identity and settings stay one screen, two forms, one route

**Decision**: `PATCH /api/admin/settings` takes the identity fields as well, in the same "any
non-empty subset" shape (`storeSettingsUpdateSchema` grows). `GET /api/admin/settings` returns
identity, read-only facts (slug, store code, currency, timezone, store address), and the three
week-11 settings. The settings page shows two cards, "Store identity" and "Orders and stock", each
a React Hook Form that sends only its own dirty fields.

**Rationale**: §10 puts identity and the three settings under one permission, `settings.manage`.
Sending only the changed fields gives the edge case "two tabs save different fields" for free
(week-11 R7: the last save wins per field). One route keeps one guard, one denial path, and one
isolation case.

**Alternatives rejected**: `PATCH /api/admin/settings/identity`: a second route with the same
permission and the same table, and a second isolation and disabled-member case for nothing.

## R4. The logo is its own action: `PUT` and `DELETE /api/admin/settings/logo`

**Decision**: `PUT /api/admin/settings/logo` (multipart, field `file`) streams the file to the
photos disk under `stores/{storeId}/logo/{uuid}{ext}` with `IMAGE_RULES` (JPEG, PNG, WebP, 5 MB),
then, in one `withTenant` transaction, locks the store row, reads the old key, and writes the new
`logo_url` and `logo_storage_key`. After the commit, the old file is deleted. If the transaction
fails, the new file is deleted. `DELETE` clears both columns, then deletes the file. Both need
`settings.manage`. The 413 and 415 mapping of product photos (`ImageUploadErrors`) is moved to
`common/uploads/` and shared.

**Rationale**: the same pattern as product photos (specs/003 R2), already proven to leave no
orphan row and no file behind a refused request. A separate action matches the edge case "upload a
logo, leave without saving other fields". `PUT` because a store has at most one logo.

**Alternatives rejected**:
- Uploading the logo inside the `PATCH` as multipart: the JSON form and its schema would become
  multipart for every field.
- Resizing or cropping the logo on the server: no image library in the stack; the storefront
  shows it with `object-contain` in a fixed box.

## R5. Validation shared by the form and the API

**Decision**: `packages/shared/src/store.ts` gains `storeIdentityFields` reused by
`storeSettingsUpdateSchema`: `name` (`storeNameSchema`), `primaryColor` (`#rrggbb`, lowercased,
or `null` to clear), `defaultLanguage` (`'ar' | 'en'`), `description` (≤ 500, empty → `null`),
`contactPhone` (`egyptianPhoneSchema`; `null` refused, see R6), `contactEmail` (email, ≤ 254,
lowercased, empty → `null`), `contactAddress` (≤ 200, empty → `null`).

**Rationale**: constitution VII and AGENTS.md: phone and form schemas live in `packages/shared`
and are used on both sides. The database CHECKs (R1) repeat the limits as the last line.

## R6. The contact phone is required in the form only, and never cleared once set

**Decision**: `contact_phone` is nullable in the database: stores created before this week have
none, and store creation stays unchanged (§13.1, scenario 14). The identity form marks the phone
required. The API does not require it on a save: a `PATCH` that leaves `contactPhone` out is
valid, so week-11 partial saves keep working. The schema refuses `contactPhone: null` or `''`, so a
saved phone cannot be cleared. The storefront hides the contact block while the phone is `NULL`.

**Rationale**: spec FR-002 and Assumptions (the user's choice during analysis: required in the form
only). A `NOT NULL` column would need a backfill with an invented number for existing stores.
Refusing every identity save without a phone would break the week-11 settings card for stores that
have none yet.

**Alternatives rejected**: a service check that refuses any identity save while the store has no
phone and the request sends none. It is stricter, but it makes the two cards depend on each other.

## R7. The storefront reads identity from the existing public store route

**Decision**: `PublicStore` gains `description`, `contactPhone`, `contactEmail`, and
`contactAddress`. `StoresService.findPublicBySlug` selects them. The storefront layout:

- header: logo (or initial) and name, as today, in the brand color (`brandTheme`, already WCAG
  contrast-aware, FR-010);
- footer: the description in place of the generic `footerAbout` line when set, and a "Contact us"
  column with a call link (`tel:`), a WhatsApp link (`https://wa.me/20…`, digits only), a
  `mailto:` link, and the address line, each hidden when empty (FR-011);
- the language default is already applied by `storefrontLocaleFor` (FR-012, specs/004 R10).

`usePublicStore` keeps a short `staleTime`, so a reload shows new identity (FR-013).

**Rationale**: the route is already public, open-read (`stores_read`), and cached per slug on the
client. Contact details are meant for customers, so exposing them there leaks nothing.

**Alternatives rejected**: a separate `/public/stores/:slug/about` page: one more request and route
for four short fields that belong in the footer.

## R8. Contact details never reach error reports

**Decision**: `scrub.ts` adds `contactphone`, `contactaddress`, and `contactemail` to
`SENSITIVE_KEY` (after `_`/`-` removal), with tests. The phone regex in text already catches a
`+20` number anywhere.

**Rationale**: FR-009 and constitution VII. Keys are scrubbed by name, so the new names must be
listed.

## R9. Route inventory from the running app

**Decision**: A new API e2e, `test/route-inventory.e2e-spec.ts`, boots the app and lists every
HTTP route with Nest's `DiscoveryService` and `MetadataScanner` (controller `PATH_METADATA`, method
`PATH_METADATA` and `METHOD_METADATA`, the `api` prefix), giving keys like
`POST /api/admin/orders/:id/confirm`. It also reads the `NO_STORE_REQUIRED` and `IS_PUBLIC`
metadata of each handler. Three checks:

1. **Every route is classified.** Each key is either in `ISOLATION_CASES` (R10) or in
   `STORELESS_ROUTES`, a short reviewed list with a reason per entry (health, auth, store creation,
   `auth/me`). A key in neither fails the test and is named. A key in a list but not served fails
   too, so the lists cannot go stale.
2. **Admin means guarded.** Every route under `/api/admin/` lacks `NO_STORE_REQUIRED`, except
   store creation (`POST /api/admin/stores`), which is listed.
3. **Public means storefront.** Every `@PublicRoute()` is either under `/api/public/stores/:slug`
   or in `STORELESS_ROUTES`.

**Rationale**: FR-018 and spec Assumptions ("built from the API's actual route table"). Discovery
works on Nest metadata, independent of the Express adapter's internals.

**Alternatives rejected**:
- Reading Express's router stack: internal and changed shape between Express 4 and 5.
- A hand-written route list: it is exactly what could forget a route.

## R10. Cross-store cases as a table, with a fingerprint of store B

**Decision**: `test/scenario-12-route-isolation.e2e-spec.ts` seeds two stores once, each with a
record in every area: category, product, variant, image, stock, a storefront order, a manual draft,
an order through confirmation with a deposit, picking, a held line and its discrepancy, review,
packing, a shipment handed over and one delivered, a member, and settings. `ISOLATION_CASES`
(in `test/support/isolation-cases.ts`) maps each route key to a request store A's owner sends with
store B's ids, and what is expected:

- **id routes**: `404` with the same body as for a random UUID;
- **list and counter routes**: `200`, none of B's ids, numbers, or SKUs in the body, and A's counts
  unchanged after B gains records;
- **singleton routes** (`settings`, `settings/logo`, `dashboard`): `200` or `204` acting on A only;
  a B id or slug in the query or body is ignored;
- **public routes** under A's slug naming B's product, variant, order number, or tracking
  reference: `404`, like an unknown record.

Around every case, `fingerprint(db, storeIdB)` hashes every row of every table with a `store_id`
column (`md5(string_agg(row_to_json(t)::text, '' ORDER BY id))`, through the owner pool) and the
test expects the hash unchanged. The existing `scenario-12-tenant-isolation.e2e-spec.ts` stays
as-is; cases it already proves are listed in the table and point at it by name, so no route is
tested twice for the same thing.

**Rationale**: FR-015 to FR-017. "Writes nothing" is checked the same way for every route, without
a per-route count query. Listing the table of tables comes from `information_schema`, so a new
table is fingerprinted automatically.

**Alternatives rejected**: extending the existing file week by week, as weeks 3–8 did: it cannot
tell which routes are missing, which is the gap FR-018 closes.

## R11. Disabled member: one generic sweep

**Decision**: `test/route-inventory.e2e-spec.ts` also signs in a member of store A, disables them
from the owner's session, then sends every admin route from the inventory (with random UUIDs for
path params and an empty body) and expects `403 member_disabled` on each. Store creation is
excluded (it is `NO_STORE_REQUIRED` and refused as `already_has_store` regardless).

**Rationale**: FR-019. `ActiveMemberGuard` is an `APP_GUARD`, so it runs before any pipe, body
parser for JSON, or handler; one sweep proves it for every route without per-route fixtures.
Upload routes get no body, so the multipart interceptor (which runs after guards) is never reached.

## R12. RLS check

**Decision**: `row-level-security.db-spec.ts` already asserts, from `pg_class` and `pg_policies`,
that every table with `store_id` forces RLS and has an `orderflow_app` policy, and that `stores`
does too. It gains: (a) the policy text of every store-scoped table matches `store_id =
app_store_id()` in both `USING` and `WITH CHECK`; (b) as `orderflow_app` with `app.store_id` set to
A, a `SELECT` of every store-scoped table returns no row of B, and an `UPDATE` touching B's rows
updates zero rows. The tables come from `information_schema`, so new ones are covered.

**Rationale**: FR-020. "Has a policy" alone would pass a policy of `USING (true)`.

**Stores is the deliberate exception**: `stores_read` is `USING (true)`, because a storefront
resolves a slug before any store is known. It exposes only identity columns, all public; the test
documents this, and `stores_update` is still store-scoped.

## R13. Scenario coverage table

**Decision**: `specs/012-release-candidate/scenario-coverage.md` lists scenarios 1–15 with the
test file(s) and `it` names per layer (database, API, browser). Building it from the current suites:

| # | Database | API | Browser | Gap |
|---|---|---|---|---|
| 1 | — | `scenario-01-storefront-order` | `scenario-01-storefront-order` | — |
| 2 | `scenario-02-…` | `order-confirmation` | `order-confirmation` | — |
| 3 | `scenario-03-deposit` | `order-confirmation`, `storefront` | `order-confirmation` | — |
| 4 | `scenario-04-last-unit-race` | — | — | — (database owns the race) |
| 5 | `scenario-05-…` | `order-confirmation` | `order-confirmation` | — |
| 6 | `scenario-06-ready-list` | `fulfillment` | `ready-list-picking` | API: takeover refusal named for scenario 6 to check |
| 7 | `scenario-07-stock-discrepancy` | `fulfillment` | `fulfillment-close` | — |
| 8 | `scenario-08-partial-shipment` | `shipments` | `shipping-and-tracking` | — |
| 9 | `scenario-09-handover-then-cancel` | `shipments` | — | browser: cancel after handover, no restock shown |
| 10 | `scenario-10-review` | `fulfillment`, `settings` | `daily-dashboard` | — |
| 11 | `scenario-11-edit-around-confirmation` | `admin-orders` | `manual-order-draft` | check API edit-after-Ready refusal is named |
| 12 | `scenario-12-tenant-isolation` | `scenario-12-*` | — | weeks 9–11 routes (R10), inventory (R9) |
| 13 | `scenario-13-order-number` | `scenario-13-…` | — | — |
| 14 | — | `scenario-14-…` | `scenario-14-…` | — |
| 15 | `scenario-15-contact-attempts` | `order-confirmation` | `order-confirmation` | — |

The table is verified during implementation by opening each named test; any row whose test does
not assert the scenario's sentences gets a test. A guard test in `test:db`,
`scenario-files.db-spec.ts`, fails if any `*.db-spec.ts` or `*.e2e-spec.ts` under
`apps/backend/test/`, or any Playwright `*.spec.ts` under `e2e/`, contains `describe.skip`,
`it.skip`, `test.skip`, `xit(`, `xdescribe(`, or `test.fixme`. It reads files only, but it lives in
`test:db` on purpose: it guards the scenario contract tests, runs in CI beside them (E-11), and a
change that skips a database scenario fails in the same run that would have hidden it.

**Rationale**: FR-021, SC-003. The guard keeps "zero skipped" true after this week.

## R14. One browser flow for the whole cycle

**Decision**: `e2e/full-order-cycle.spec.ts`, one Playwright test on a fresh store made through the
screens' API helpers in `e2e/support/accounts.ts` (owner, product with three variants and stock).
Steps, each through the screens:

1. The customer opens `/s/{slug}` in Arabic, adds two variants, and checks out with `01012345678`.
2. The moderator opens the order, records a call, requests a deposit, marks it received: the order
   is `Ready`, and the variant's stock page shows reserved +1 per line, physical unchanged.
3. The tracking page shows the customer label for `Ready` (§6.6).
4. The preparer picks both lines; the owner reviews and packs. The different-reviewer setting
   stays off here, because scenario 10 has its own flow (`e2e/daily-dashboard.spec.ts`).
5. Agreement is recorded; one line ships: handover drops physical and reserved for that line only.
6. Tracking shows the shipped part and the remaining part.
7. The second line ships and is handed over; both shipments are marked delivered.
8. The order is `Delivered`; tracking shows delivered; the cancel action is gone (scenario 9's
   last sentence).

It runs three times in a row with `--repeat-each=3` for SC-004 in the quickstart, not in CI.

**Rationale**: FR-022. The cycle crosses six features; only a flow through them catches a broken
hand-off between screens.

## R15. Storefront first-load size

**Decision**: Measure `pnpm --filter @orderflow/web build` output for the storefront entry. The
admin is already lazy (`admin-routes.tsx`). If the storefront's first load still carries Sentry or
admin-only code, move Sentry's init behind a dynamic `import()` after first paint and check that
the storefront's chunk graph has no `features/admin` module (a Vitest test over the Vite manifest
is not needed; the build's `--mode` report is recorded in the quickstart). Record before and after
in `quickstart.md`; close week-2 T077 with the numbers.

**Rationale**: FR-026. The pilot's customers open the storefront on phones over mobile data.

## R16. Carried-over items

**Decision**: tasks.md carries one task per open item with what "done" means. Automated parts are
done by the developer agent; the hand-run walk-throughs and timings need the user to run `pnpm dev`
and are recorded in each earlier feature's `tasks.md` or `quickstart.md`, where the task says. An
item the user cannot run this week is moved to week 13 in this feature's tasks.md with the reason
(constitution § Development Workflow).

| Item | From | Kind |
|---|---|---|
| T070 walk-through, SC-001 and SC-001a timings | specs/002 | manual |
| T077 first-load size | specs/002 | automated (R15) |
| T079 walk-through, SC-001 and SC-002 timings | specs/003 | manual |
| T059 walk-through at phone and desktop width, SC-001 timing | specs/005 | manual |
| T052 walk-through | specs/007 | manual |
| T049 RTL/LTR at phone and desktop width | specs/011 | manual |
| T051 walk-through | specs/011 | manual |

## R17. Loading and error states across the order cycle

**Decision**: An automated check: every page component under `features/admin` and
`features/storefront` that calls a `useQuery`-based hook renders `PageLoading` / `PageError` (from
`components/page-state`) or an inline equivalent. Done as a review task with a grep over the
pages, plus one Vitest test per page that does not yet have a loading or error test (FR-025). Pages
already tested this way are listed and left alone.

**Rationale**: §21 items 6. Most pages have them since week 4; a list makes the remainder visible.
