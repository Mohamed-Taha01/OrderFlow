---

description: "Task list for week 12: release candidate"
---

# Tasks: Release Candidate — Store Identity, Isolation, and Acceptance

**Input**: Design documents from `/specs/012-release-candidate/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. Constitution V and plan.md §21 require them, and US4 and US5 consist of
tests. Within each story, write the test first and watch it fail before the code makes it pass.
Scenarios 1–15 stay green.

**Organization**: Tasks are grouped by user story.

- Phase 2 lays the migration, the shared schemas, the scrub keys, and the shared upload
  interceptor. US1–US3 use them.
- US4 and US5 are test work over the whole API and app. They can start once Phase 2 is done.
  Their identity cases wait for US1.
- US6 is closing work.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US6 from spec.md)

## Path and command conventions

- **Paths**: backend paths start at `apps/backend/`, frontend at `apps/frontend/`, shared at
  `packages/shared/`, and browser tests at `e2e/` in the repository root.
- **One migration** this week, `store_identity`. Create it with
  `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name store_identity`,
  append the hand-written SQL to the same `migration.sql`, and apply it with
  `pnpm --filter @orderflow/api db:migrate`. While unmerged, correct it in place and reset the dev
  database. `pnpm --filter @orderflow/api db:drift` must report no difference.
- **Citations**:
  - `data-model.md Store.field` refers to [data-model.md](./data-model.md) § Migration
    `store_identity` and § Store (after week 12).
  - `API §route` refers to [contracts/http-api.md](./contracts/http-api.md), and `Shared §file`
    to [contracts/shared.md](./contracts/shared.md).
  - `R<n>` refers to [research.md](./research.md).
- **Admin routes**: the store comes from `@Member()` only. Every query runs inside
  `TenantService.withTenant(member.storeId, …)`. Answers carry `Cache-Control: no-store`.
- **Text**: in each feature's `messages.ts` (ar and en). Use logical Tailwind classes only.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup

**Purpose**: confirm the starting point.

- [X] T001 Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @orderflow/api test:db`, and `pnpm --filter @orderflow/api test:e2e` on `012-release-candidate` before any change and note any failure that predates this week in § Implementation Notes below
- [X] T002 Measure the storefront first load before any change (R15): run `pnpm --filter @orderflow/web build`, record the storefront entry chunk's raw and gzip size and whether it includes Sentry, zod, or any `features/admin` module, in `specs/012-release-candidate/quickstart.md` § Results

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: the identity columns, rules, and grants in the database; the shared schemas and
types; the scrub keys; and the upload interceptor that two modules use.

**⚠️ CRITICAL**: US1–US3 cannot start until this phase is complete.

- [X] T003 Add `description`, `contactPhone`, `contactEmail`, `contactAddress`, and `logoStorageKey` to `model Store` in `apps/backend/prisma/schema.prisma` (data-model.md Store.description, Store.contact_phone, Store.contact_email, Store.contact_address, Store.logo_storage_key), then create the migration with `--create-only --name store_identity`
- [X] T004 Append the hand-written SQL to `apps/backend/prisma/migrations/…_store_identity/migration.sql`: the seven CHECKs of data-model.md § Migration `store_identity`, which are Store.description, Store.contact_phone, Store.contact_email, Store.contact_address, Store.primary_color, Store.logo_url and Store.logo_storage_key (`stores_logo_pair_check`), and Store.name. Before them, lowercase the existing `primary_color` values. Then add `GRANT UPDATE (description, contact_phone, contact_email, contact_address, logo_storage_key) ON stores TO orderflow_app` and `REVOKE UPDATE (slug, currency, timezone) ON stores FROM orderflow_app` (data-model.md Store.slug, Store.currency, Store.timezone; § Grants; R1, R2). Apply with `db:migrate` and confirm `db:drift` reports no difference
- [X] T005 [P] Write the database tests first in `apps/backend/test/db/record-rules.db-spec.ts`. Each new CHECK refuses a bad value and accepts a good one: a 501-character description, `+447700900000` and `01012345678` as the contact phone, `HELLO@X.COM` as the email, `#ABCDEF` and `teal` as the color, a logo URL without a key, and an 81-character name. As `orderflow_app` with `app.store_id` set, `UPDATE stores SET slug|currency|timezone` fails with permission denied, and an `UPDATE` of the new columns succeeds (data-model.md § Grants)
- [X] T006 [P] Write the shared tests first in `packages/shared/src/store.test.ts`. Cover each identity field's accepted and refused values with the codes in API §`PATCH /`. Also cover `01012345678` and `+20 10 1234 5678` both giving `+201012345678`, `contactPhone: null` and `''` refused as `required`, empty text giving `null` for description, email, and address, a color lowercased, `slug`/`storeCode`/`currency`/`timezone`/`logoUrl` stripped, an empty body refused as `no_change`, and `whatsappLink('+201012345678')` giving `https://wa.me/201012345678` (Shared §store.ts)
- [X] T007 Implement `brandColorSchema`, the `optionalText` helper, `storeIdentityUpdateFields`, and the widened `storeSettingsUpdateSchema`, `StoreSettings`, `PublicStore`, and `whatsappLink` in `packages/shared/src/store.ts` (Shared §store.ts; R5, R6), export them from `packages/shared/src/index.ts`, and make T006 pass
- [X] T008 [P] Add `contactphone`, `contactemail`, and `contactaddress` to `SENSITIVE_KEY` in `packages/shared/src/scrub.ts` with a test in `packages/shared/src/scrub.test.ts`: an event carrying `contactPhone`, `contact_address`, and `contactEmail` comes out `[redacted]` (R8)
- [X] T009 [P] Move `ImageUploadErrors` from `apps/backend/src/modules/catalog/product-images.admin.controller.ts` to `apps/backend/src/common/uploads/image-upload-errors.ts`, and import it back in the catalog controller. The `product-images.e2e-spec.ts` 413 and 415 cases stay green (R4)

**Checkpoint**: the schema, its rules, and the shared contract are in place; nothing reads them yet.

---

## Phase 3: User Story 1 — The owner sets the store's identity (Priority: P1) 🎯 MVP

**Goal**: the settings screen edits name, color, default language, description, contact details,
and the logo. Slug, store code, currency, and timezone are shown read-only.

**Independent Test**: as the owner, change every identity field and the logo, reload, and see the
saved values (spec US1).

### Tests for User Story 1

- [X] T010 [P] [US1] Extend `apps/backend/test/settings.e2e-spec.ts` (write first):
  - `GET` answers the whole view of API §`GET /`, with `null` for unset fields;
  - `PATCH` with identity fields saves them and answers the view, with `01012345678` stored as `+201012345678`;
  - an identity-only `PATCH` leaves the fee, threshold, and reviewer setting unchanged, and the reverse;
  - on a store with no contact phone, a `PATCH` of the name alone succeeds (the phone is required in the form only, spec FR-002); once a phone is saved, `contactPhone: null` or `''` answers `400` with `fields.contactPhone` `required` and the phone stays;
  - each invalid field answers `400 invalid_input` with its field code and changes nothing;
  - `slug`, `storeCode`, `currency`, and `timezone` in the body are ignored;
  - `PUT /logo` with a PNG answers `{ logoUrl }`, and a second `PUT` replaces it and deletes the first file from the photos disk (use `test/support/storage.ts`);
  - `PUT /logo` without a file answers `400`, a 6 MB file `413 image_too_large`, and a PDF `415 image_type_invalid`, and no file is left on the disk;
  - `DELETE /logo` answers 204, clears `logoUrl`, and deletes the file. A second `DELETE` also answers 204
- [X] T011 [P] [US1] Write `apps/frontend/src/features/admin/settings/settings-page.test.tsx` cases first:
  - the identity card shows the current values, with slug, store code, currency, and timezone read-only;
  - saving sends only the changed identity fields;
  - a server field error shows on its field;
  - the phone is required;
  - choosing a logo uploads it and shows the new image;
  - removing the logo asks for confirmation and clears it;
  - both cards render in Arabic and English

### Implementation for User Story 1

- [X] T012 [US1] In `apps/backend/src/modules/stores/stores.service.ts`, widen `SETTINGS_SELECT` and `settings()` to the view of API §`GET /`. Make `updateSettings()` write only the identity and week-11 fields sent (data-model.md Store.name, Store.primary_color, Store.default_language, Store.description, Store.contact_phone, Store.contact_email, Store.contact_address). Map every new CHECK of T004 in `SETTINGS_CHECKS` to its field
- [X] T013 [US1] Add `setLogo(member, stored)` and `removeLogo(member)` to `apps/backend/src/modules/stores/stores.service.ts` (R4; data-model.md § Logo lifecycle; Store.logo_url, Store.logo_storage_key):
  - inside `withTenant`, lock the store row `FOR UPDATE`, read the old key, and write the new URL and key;
  - after the commit, delete the old file;
  - if the transaction fails, delete the new file;
  - log and report a file that cannot be deleted, as `ProductImagesService.discard` does.

  Inject the photos disk through `apps/backend/src/modules/stores/stores.module.ts`
- [X] T014 [US1] Add `@Put('logo')` with `ImageUploadErrors` and a `FileInterceptor` to `apps/backend/src/modules/stores/settings.admin.controller.ts`. It uses the photos disk, `IMAGE_RULES`, and the key `stores/{storeId}/logo/{uuid}{ext}`. Also add `@Delete('logo')` with `@HttpCode(204)`. Both answer `no-store` under the controller's `settings.manage` (API §`PUT /logo`, §`DELETE /logo`). Make T010 pass
- [X] T015 [P] [US1] Add `useUploadLogo` and `useRemoveLogo` to `apps/frontend/src/features/admin/settings/api.ts`. The upload is multipart through `api` in `src/lib/api.ts`. Each updates the cached settings query on success
- [X] T016 [P] [US1] Add the identity text (card titles, field labels and hints, read-only labels, logo actions, every field error code of API §`PATCH /`) in Arabic and English to `apps/frontend/src/features/admin/settings/messages.ts`
- [X] T017 [US1] Create `apps/frontend/src/features/admin/settings/components/identity-form.tsx`, a React Hook Form with `zodResolver` over `storeIdentityUpdateFields`. It holds name, a color input with a hex text field, a default-language select, a description textarea with a counter, and phone, email, and address fields. It sends only dirty fields and maps server field codes to fields. Show slug, store code, currency, and timezone as read-only text
- [X] T018 [US1] Create `apps/frontend/src/features/admin/settings/components/logo-field.tsx`. It shows the current logo or the store's initial, offers upload (accepting `IMAGE_RULES.contentTypes`, with size and type checked before sending), and removes the logo after confirmation. It has loading and error states
- [X] T019 [US1] Put the identity card (T017, T018) above the week-11 card in `apps/frontend/src/features/admin/settings/settings-page.tsx` (R3), and make T011 pass

**Checkpoint**: an owner can set a complete identity from the admin.

---

## Phase 4: User Story 2 — Customers see the store's identity (Priority: P1)

**Goal**: every storefront page shows the logo, name, and color. The footer carries the
description and the contact details. A first visit opens in the store's default language.

**Independent Test**: set an identity, then open the storefront in a fresh browser in Arabic and
English at phone and desktop width (spec US2).

### Tests for User Story 2

- [X] T020 [P] [US2] Extend `apps/backend/test/public-stores.e2e-spec.ts` (write first). `GET /api/public/stores/:slug` answers exactly the keys of API §`StoresPublicController`, including the four new ones, and no id, store code, fee, threshold, or setting
- [X] T021 [P] [US2] Extend `apps/frontend/src/app/layouts/storefront-layout.test.tsx` (write first):
  - with a description, the footer shows it in place of the generic line;
  - with a phone, the contact block has a `tel:` link and a WhatsApp link from `whatsappLink`;
  - email and address show only when set, and a store with no contact phone shows no contact block;
  - a first visit to a store whose default language is English renders `dir="ltr"`, and a visitor's own choice wins;
  - the header falls back to the initial when there is no logo

### Implementation for User Story 2

- [X] T022 [US2] Select `description`, `contactPhone`, `contactEmail`, and `contactAddress` in `StoresService.findPublicBySlug` in `apps/backend/src/modules/stores/stores.service.ts` (R7) and make T020 pass
- [X] T023 [P] [US2] Add the contact block text in Arabic and English to `apps/frontend/src/features/storefront/catalog/messages.ts`: "Contact us", "Call", "WhatsApp", "Email", and accessible labels
- [X] T024 [US2] In `apps/frontend/src/app/layouts/storefront-layout.tsx`, show `store.description` in `StoreFooter` when set. Add a contact column with call, WhatsApp (opened in a new tab with `rel="noopener"`), mailto, and the address line, each hidden when empty. Phone numbers render `dir="ltr"` inside RTL text. Make T021 pass
- [X] T025 [US2] Make sure a full page reload fetches identity again (FR-013). `usePublicStore` in `apps/frontend/src/features/storefront/store/api.ts` has `staleTime: 5 * 60_000`. That is fine only while the query cache lives in memory. Check that `src/lib/query-client.ts` and `app/providers.tsx` persist no query to storage. Add a test in `apps/frontend/src/features/storefront/store/api.test.ts`: a fresh `QueryClient` (a reload) requests `/public/stores/:slug` again even when the previous client held the store. If a persister is found, exclude the public store query from it. Done when that test passes and an e2e reload in T042 shows the new name

**Checkpoint**: the storefront shows the identity set in US1.

---

## Phase 5: User Story 3 — A member without the permission cannot change identity (Priority: P1)

**Goal**: identity reads and writes, including the logo, are refused without `settings.manage`
and for a disabled member, and each refusal writes one denial row.

**Independent Test**: an employee without the box tries all four routes; each answers 403 with one
denial row (spec US3).

- [X] T026 [US3] Extend `apps/backend/test/settings.e2e-spec.ts`. An employee without `settings.manage` gets `403 permission_denied` on `GET`, `PATCH` with identity, `PUT /logo`, and `DELETE /logo`, with one `permission_denials` row each, nothing changed, and no file left on the disk after the refused upload. A disabled member gets `403 member_disabled` on all four. A `PATCH` carrying store B's `storeId` and `slug` changes only store A
- [X] T027 [US3] Extend `apps/frontend/src/features/admin/settings/settings-page.test.tsx`: a member without `settings.manage` does not see the settings nav item, and opening the URL shows the existing "no permission" state

**Checkpoint**: identity is guarded like the week-11 settings.

---

## Phase 6: User Story 4 — No route leaks between stores (Priority: P1)

**Goal**: every route the API serves is classified, has a cross-store case or a reviewed reason
not to, and refuses a disabled member. RLS is checked by policy text and by real access.

**Independent Test**: run the isolation suites. A throwaway admin route with no case fails the
inventory, which names it (spec US4; quickstart § Checking the route inventory).

- [X] T028 [P] [US4] Create `apps/backend/test/support/routes.ts` (R9). `listRoutes(app)` uses `DiscoveryService` and `MetadataScanner` to return `{ key: 'METHOD /api/path', method, path, isPublic, noStoreRequired }` for every handler, reading `PATH_METADATA`, `METHOD_METADATA`, the `IS_PUBLIC` key of `@nestjs/authentication`, and `NO_STORE_REQUIRED`
- [X] T029 [P] [US4] Create `apps/backend/test/support/fingerprint.ts` (R10). `fingerprint(db, storeId)` lists every table with a `store_id` column from `information_schema.columns`, and returns one `md5` per table over `row_to_json` of its rows for that store, ordered by `id`. It reads through the owner pool
- [X] T030 [P] [US4] Create `apps/backend/test/support/two-stores.ts`. `seedTwoStores(t)` gives stores A and B the same set of records, each with its own owner agent:
  - a category, a product with variants and an image, and stock;
  - a storefront order and a manual draft;
  - an order taken through confirmation with a received deposit;
  - picking, a held line with a discrepancy, review, and packing;
  - a shipment handed over and one delivered;
  - an employee member.

  It reuses the helpers in `test/support/` (admin-orders, checkout, shipping, accounts) and returns every id, order number, SKU, and tracking reference per store
- [X] T031 [US4] Create `apps/backend/test/support/isolation-cases.ts` (R10):
  - **`ISOLATION_CASES`**: a record keyed by route key. Each value has `kind` (`id`, `list`, `singleton`, or `public`), `send(agentA, b, a)`, and, for lists, the B markers that must not appear;
  - **`STORELESS_ROUTES`**: a record of key → reason covering health, the auth routes, `GET /api/auth/me`, and `POST /api/admin/stores`;
  - every route key of `listRoutes` must be in one of the two, including weeks 9–11 (fulfillment close, shipments, tracking, dashboard, low stock, settings) and this week's logo routes;
  - a case the existing `scenario-12-tenant-isolation.e2e-spec.ts` already proves is still listed, with a `seeAlso` naming that test
- [X] T032 [US4] Create `apps/backend/test/route-inventory.e2e-spec.ts` (R9, R11). It runs these checks:
  - every served key is in `ISOLATION_CASES` or `STORELESS_ROUTES`, and the failure message lists the unclassified keys;
  - every listed key is served, so the lists hold no stale entries;
  - every `/api/admin/*` route lacks `NO_STORE_REQUIRED` except the listed ones;
  - every public route is under `/api/public/stores/:slug` or listed;
  - a member of store A, disabled by the owner, gets `403 member_disabled` from every admin route, sent with random UUIDs for path parameters and no body.

  Verify the classification check by hand once, as quickstart § Checking the route inventory describes
- [X] T033 [US4] Create `apps/backend/test/scenario-12-route-isolation.e2e-spec.ts` (R10). It seeds two stores once with `seedTwoStores`, then runs one `it` per `ISOLATION_CASES` entry:
  - it takes store B's fingerprint, sends the case as store A's owner, and checks the answer by kind;
  - an `id` case must answer 404 with the same body as for a random UUID;
  - a `list` case must answer 200 with none of B's markers, and A's counts must not change after B gains a record;
  - a `singleton` case acts on A only;
  - a `public` case must answer 404 under A's slug;
  - store B's fingerprint must be the same after the request.

  A failing case is a defect: fix the route in its module and record the fix in § Implementation Notes
- [X] T034 [P] [US4] Extend `apps/backend/test/db/row-level-security.db-spec.ts` (R12):
  - every table with `store_id` has an `orderflow_app` policy whose `qual` and `with_check` (from `pg_policies`) both reduce to `store_id = app_store_id()`;
  - as `orderflow_app` with `app.store_id` = A, a `SELECT` of every such table returns no row of B, and an `UPDATE … WHERE store_id = B` updates zero rows;
  - `stores_read` is the one documented `USING (true)` exception, and `stores_update` is store-scoped

**Checkpoint**: SC-002. Every route is classified, no cross-store read or write succeeds, and a
new unclassified route fails the build.

---

## Phase 7: User Story 5 — Every acceptance scenario is checked by a machine (Priority: P1)

**Goal**: scenarios 1–15 each name a passing test at the layer that owns them. No scenario test is
skipped. One browser flow covers the whole cycle.

**Independent Test**: read `scenario-coverage.md`; every row names a passing test. Run
`full-order-cycle` three times without retry (spec US5; SC-003, SC-004).

- [X] T035 [P] [US5] Create `apps/backend/test/db/scenario-files.db-spec.ts` (R13). It reads every `*.db-spec.ts` and `*.e2e-spec.ts` under `apps/backend/test/` and every `*.spec.ts` under `e2e/`, and fails, naming the file and line, on `describe.skip`, `it.skip`, `test.skip`, `xit(`, `xdescribe(`, or `test.fixme`
- [X] T036 [US5] Write `specs/012-release-candidate/scenario-coverage.md`. Start from the R13 table, open each named test, and record, per scenario and layer, the file and `it`/`test` name that asserts each sentence of the plan.md §17 scenario. Mark every sentence that has no assertion as a gap
- [X] T037 [US5] Close the gaps that T036 found, one test per gap, in the file that owns the layer. The list below comes from the provisional R13 table and is a starting point, not the scope. T036 decides: add every gap it finds, and drop any of these it shows are already asserted. Provisional list:
  - scenario 6: an API case where a second start without takeover is refused, in `apps/backend/test/fulfillment.e2e-spec.ts`;
  - scenario 9: a browser check that cancelling after handover leaves stock unchanged and that the cancel action is gone after `Delivered`, in `e2e/shipping-and-tracking.spec.ts`;
  - scenario 11: an API case where editing the address, quantity, or variant after `Ready` is refused, in `apps/backend/test/admin-orders.e2e-spec.ts`.

  Do not change existing expectations (FR-023). Update `scenario-coverage.md` as each gap closes
- [X] T038 [US5] Create `e2e/full-order-cycle.spec.ts` (R14). One test on a fresh store runs the eight steps of R14 through the screens:
  - storefront checkout in Arabic with `01012345678`;
  - a call, a deposit requested and marked received, and `Ready`, with the reserved count checked on the variant's stock page;
  - tracking shows `Ready`'s customer label;
  - picking, review, and packing;
  - agreement and a partial shipment with handover, with physical and reserved checked for the shipped line only, and tracking showing the shipped and remaining parts;
  - the second shipment handed over, then both delivered;
  - tracking shows delivered and the cancel action is gone.

  Reuse `e2e/support/accounts.ts` and the page steps of the earlier flows
- [X] T039 [US5] Run `pnpm test:e2e e2e/full-order-cycle.spec.ts --repeat-each=3 --retries=0` and record the result in `specs/012-release-candidate/quickstart.md` § Results (SC-004). If it is flaky, fix the wait at fault, never with a retry or a sleep

**Checkpoint**: SC-003 and SC-004.

---

## Phase 8: User Story 6 — Carried-over items are closed in the open (Priority: P2)

**Goal**: every open item from weeks 2–11 is done with its result recorded, or moved to week 13
with a reason. Loading and error states exist on every page of the order cycle.

**Independent Test**: no earlier `tasks.md` has an unchecked task that is not either checked or
listed below as moved (spec US6, SC-006).

- [X] T040 [P] [US6] Apply the storefront first-load trim (R15) in `apps/frontend/src/main.tsx` and `apps/frontend/src/lib/sentry.ts`: load Sentry with a dynamic `import()` after first paint if T002 found it in the entry chunk, and make sure no `features/admin` module reaches the storefront chunk. Rebuild, record the after numbers in `specs/012-release-candidate/quickstart.md` § Results, and check week-2 T077 in `specs/002-store-onboarding/tasks.md` with the numbers
- [X] T041 [P] [US6] List every page component under `apps/frontend/src/features/admin/` and `apps/frontend/src/features/storefront/` that reads a query, and check that each renders `PageLoading`/`PageError` from `src/components/page-state` or an inline equivalent with retry (R17). Add a Vitest test beside each page that lacks a loading or error test, and add the missing state where one is absent. Record the list in § Implementation Notes
- [X] T042 [US6] Create `e2e/store-identity.spec.ts`. The owner sets name, color, English default, description, and contact phone, and uploads a logo. A new browser context opens `/s/{slug}` in English LTR with the identity in the header and footer. It switches to Arabic, reloads, and stays in Arabic RTL. The owner removes the logo, and the storefront shows the initial
- [ ] T043 [US6] Manual, needs the user's `pnpm dev`: walk through `specs/012-release-candidate/quickstart.md` § Manual walk-through in Arabic and English at phone and desktop width, time SC-001, and record the results in § Results
- [ ] T044 [US6] Manual, needs the user's `pnpm dev`: run each carried-over walk-through in the table of R16 (specs/002 T070, specs/003 T079, specs/005 T059, specs/007 T052, specs/011 T049 and T051), record each result where its task says, and check it there. Move any item the user cannot run this week to week 13 in § Implementation Notes below, with its reason

**Checkpoint**: SC-006 and SC-007.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T045 Review the changed code for tenant isolation, transaction boundaries, and the audit trail (constitution § Governance). Also check FR-009 for logs, beyond Sentry: grep `apps/backend/src` for `Logger`/`logger.` calls and any request logging, and confirm none prints a settings body, a `PublicStore`, or a store's contact phone, email, or address. Record any finding as a task in § Implementation Notes
- [X] T046 Update plan.md §23 (Next Step) in the repository root with one sentence on week 12: the identity settings, the isolation suites, the coverage table, and any item moved to week 13
- [X] T047 Run the full gate: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @orderflow/api test:db`, `pnpm --filter @orderflow/api test:e2e`, `pnpm --filter @orderflow/api db:drift`, and `pnpm test:e2e`. Fix what fails and record the counts in § Implementation Notes (SC-005)

---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 (Setup)**: no dependencies.
- **Phase 2 (Foundational)**: after Setup. It blocks US1–US3.
- **US1 (Phase 3)**: after Phase 2.
- **US2 (Phase 4)**: T022 depends on T003–T007 only. T024 can be built beside US1, but checking it
  by hand needs US1 to set an identity.
- **US3 (Phase 5)**: after T014 (the logo routes exist).
- **US4 (Phase 6)**: T028–T030 and T034 can start after Phase 1. T031–T033 need the logo routes
  (T014) to classify them, or they fail on the unclassified keys, which is the intended behavior.
- **US5 (Phase 7)**: T035 and T036 can start after Phase 1. T038 is best after US1, because the
  flow's store can carry an identity.
- **US6 (Phase 8)**: T040 and T041 can start at any time. T042 needs US1 and US2. T043 and T044
  need the user.
- **Polish (Phase 9)**: last.

### Within each story

Tests are written first and fail, then the implementation makes them pass. The service comes
before the controller, and the controller before the UI.

### Parallel opportunities

- Phase 2: T005, T006, T008, and T009 touch different files.
- US1: T010 and T011 (tests), then T015 and T016 beside T012–T014.
- US4: T028, T029, T030, and T034 are independent files.
- US5 and US6: T035, T036, T040, and T041 can run beside US1–US4.

## Parallel Example: User Story 4

```text
T028 test/support/routes.ts
T029 test/support/fingerprint.ts
T030 test/support/two-stores.ts
T034 test/db/row-level-security.db-spec.ts
→ then T031 isolation-cases.ts → T032 route-inventory → T033 route-isolation
```

## Implementation Strategy

1. **MVP (US1 + US2)**: Phase 2, then the identity settings and the storefront. This is the last
   product feature before the pilot and the one the merchant sees.
2. **Safety (US3 + US4)**: the permission checks, then the isolation suites. Fix any leak found
   before moving on.
3. **Acceptance (US5)**: the coverage table, the gaps, and the full-cycle flow.
4. **Close (US6 + Polish)**: the first-load trim, the loading and error states, the walk-throughs
   with the user, and the gate.

Unfinished work moves to week 13 in the open (§ Implementation Notes), not hidden.

---

## Implementation Notes and Deviations

**Baseline (T001).** Before any change: lint and typecheck clean; unit tests shared 426,
API 223 with 1 skipped, frontend 298; `test:db` 347; API e2e 257. The one skipped test is
`src/infrastructure/infrastructure.integration.spec.ts`, which runs only when its services are
configured (`enabled ? describe : describe.skip`). It is an infrastructure check, not a scenario
test, and lives outside the folders T035 guards.

**Final gate (T047, 2026-12-20).** All green:

| Command | Result |
|---|---|
| `pnpm lint` | clean |
| `pnpm typecheck` | clean |
| `pnpm test` | shared 449, API 223 (+1 skipped, as above), frontend 323 |
| `pnpm --filter @orderflow/api test:db` | 32 suites, 367 passed |
| `pnpm --filter @orderflow/api test:e2e` | 23 suites, 291 passed |
| `pnpm --filter @orderflow/api db:drift` | no difference |
| `pnpm test:e2e` | 15 passed |

**Deviations.**

- *Scenario 12 premise.* The spec said the API isolation file missed weeks 9–11. It already
  covered weeks 3–11. Week 12 adds what was really missing: the route inventory
  (`route-inventory.e2e-spec.ts`), the store-B fingerprint run (`scenario-12-route-isolation.e2e-spec.ts`),
  and the RLS policy-shape and cross-store checks in `row-level-security.db-spec.ts`.
- *Week-11 settings assertions widened.* `settings.e2e-spec.ts` (two places) and
  `scenario-12-tenant-isolation.e2e-spec.ts` (one) asserted the exact settings shape with
  `toEqual`. The response gained the identity fields, so they use `toMatchObject` with the same
  values. No expected value changed.
- *Week-1 append-only example.* `append-only.db-spec.ts` › "allows changing a store slug" used a
  slug rename to show that the store row is not append-only. R2 revokes UPDATE on slug, currency,
  and timezone from `orderflow_app`, so the example now renames the store. The intent (stores
  are updatable) is unchanged.
- *Week-11 browser selector.* `e2e/daily-dashboard.spec.ts` clicked `حفظ` by role. The new
  `حفظ الهوية` button made that ambiguous, so the selector is now exact. No expectation changed.
- *T025 file name.* The test is `features/storefront/store/api.test.tsx`, not `.ts`, because it
  renders a hook with a provider. No query persister exists: only the cart and the locale persist,
  through zustand.
- *T027.* Hiding the settings link without `settings.manage` was already tested in
  `app/admin-nav.test.ts`. The identity form's absence for such a member is asserted in
  `settings-page.test.tsx`.
- *T037.* Scenarios 6 and 11 were already asserted at the API (see `scenario-coverage.md`).
  Scenario 9 gained an API case in `shipments.e2e-spec.ts`. Its browser part (the cancel button
  gone after `Delivered`) is in `full-order-cycle.spec.ts` and `shipping-and-tracking.spec.ts`.
  The no-restock rule after handover stays at the database and API layers, which own it.
- *T040.* Sentry now loads after the first render, only when `VITE_SENTRY_DSN` is set. An error
  thrown before it loads is not reported. zod stays in the entry because the storefront's shared
  form schemas need it. The numbers are in `quickstart.md` § Results; specs/002 T077 is checked.
- *T041.* One table-driven test, `src/app/page-states.test.tsx`, covers the 12 pages that read a
  query and had no loading or error test, instead of 12 files. Those pages are the ready list,
  in-preparation, preparation, shipping, products, product detail, categories, low stock, members,
  storefront home, storefront product, and cart. The pages with their own tests are the dashboard,
  orders, order detail, order form, settings, checkout, and tracking. Order-placed and the auth
  pages read no list query. One state was missing: the storefront home's grid skeleton was only
  `aria-hidden`, so assistive tech was not told it was loading. It is now wrapped in
  `aria-busy="true"`.
- *T045.* No finding. No `Logger` call or request log in `apps/backend/src` prints a request body,
  a `PublicStore`, or contact data. The logo service logs only a fixed sentence when a file
  cannot be deleted. Every settings and logo write runs in `withTenant`, under a `FOR UPDATE` lock
  on the store row.
- *Environment.* Line 21 of the root `.env` has stray characters before `MAIL_FROM`, which
  breaks `source .env` in bash. `process.loadEnvFile` and dotenv ignore them. The file was left
  as it is for the user to fix.

**Code review fixes (2026-12-20).**

- *Logo not served.* `FilesController` served only `stores/<id>/photos/<uuid>` keys, so a logo
  under `stores/<id>/logo/` answered 404 and showed as a broken image with local storage. The
  allowed keys now include `logo` (`isServedKey`, unit-tested in `files.controller.spec.ts`).
  `e2e/store-identity.spec.ts` now checks that the image really loads. That check fails against
  the old rule.
- *Stale store name in the admin.* Saving settings did not refresh `me`, so the sidebar kept the
  old name until a reload. `useUpdateSettings` now invalidates `['me']`, and the identity e2e
  checks the sidebar.

- *Brand color as text (user request).* Text on the color already picked white or black. But
  prices, links, and icons used the raw color as text on the light page, so a light color such as
  yellow (1.3:1) was unreadable. `brandTheme` now also returns `primaryText`: the same color,
  darkened in steps only until it reads at 4.5:1 on the page and on its own 10% tint. The
  storefront sets it as `--primary-text`, and every `text-primary` in the storefront and the shared
  link, badge, and icon-badge styles is now `text-primary-text`. In the admin, `--primary-text`
  equals `--primary`, so nothing changes there. The tests are in `lib/brand-color.test.ts`.

**Gate after the review fixes (2026-12-20).** All green: lint and typecheck clean; `pnpm test`
shared 449, API 225 (+1 skipped, as above; +2 from `files.controller.spec.ts`), frontend 323;
`test:db` 367; API e2e 291; `db:drift` no difference; `pnpm test:e2e` 15 passed.

**Gate after the brand color change (2026-12-20).** All green: lint and typecheck clean;
`pnpm test` shared 449, API 225 (+1 skipped), frontend 333 (+10 brand color tests); `test:db`
367; API e2e 291; `db:drift` no difference; `pnpm test:e2e` 15 passed.

**Moved to week 13 unless run before the pilot (T043, T044).** Both need the user's `pnpm dev`
and a person at the screen. T043 is the week-12 manual walk-through and its SC-001 timing.
T044 covers the carried-over walk-throughs: specs/002 T070, specs/003 T079, specs/005 T059,
specs/007 T052, and specs/011 T049 and T051.
