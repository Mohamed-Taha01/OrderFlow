# Quickstart: Release Candidate

How to check week 12 works. Contracts: [http-api.md](./contracts/http-api.md),
[shared.md](./contracts/shared.md). Schema: [data-model.md](./data-model.md).

## Prerequisites

- Docker services up (`pnpm db:up`), migrations applied (`pnpm db:migrate`).
- The user runs `pnpm dev` for the manual parts (do not leave a second dev server running).

## Automated gate

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter @orderflow/api test:db
pnpm --filter @orderflow/api test:e2e
pnpm --filter @orderflow/api db:drift      # no difference
pnpm test:e2e                              # Playwright
```

Expected:

- `test:db`: `row-level-security` (policy text and cross-store reads, R12), `record-rules` (identity
  CHECKs, revoked columns), and `scenario-files` (no skipped scenario test) pass.
- API e2e: `route-inventory` lists every route and fails on none; `scenario-12-route-isolation`
  passes every case with store B's fingerprint unchanged; `settings` covers identity and the logo.
- Playwright: `full-order-cycle` and `store-identity` pass with the earlier flows.

SC-004, three runs without retry:

```bash
pnpm test:e2e e2e/full-order-cycle.spec.ts --repeat-each=3 --retries=0
```

## Checking the route inventory catches a gap

1. Add a throwaway `@Get('admin/probe/:id')` handler to any admin controller.
2. Run `pnpm --filter @orderflow/api test:e2e -- route-inventory`.
3. Expected: failure naming `GET /api/admin/probe/:id`. Remove the handler.

## Manual walk-through: store identity (Arabic and English, phone and desktop width)

1. Sign in as the owner, open Settings. The slug, store code, currency, and timezone are shown and
   cannot be edited.
2. Change the name, pick a color, choose English as the default language, write a description,
   enter `01012345678`, an email, and an address. Save: a success message; reload shows
   `+201012345678`.
3. Upload a PNG logo; it appears at once. Try a 6 MB file and a PDF: each is refused on the field.
4. In a private window open `/s/{slug}`: English LTR, logo and name in the header in the color,
   description and contact block in the footer. On a phone width, the call and WhatsApp links open.
5. Switch to Arabic; reload: Arabic RTL stays. Remove the logo in the admin; reload the storefront:
   the initial shows, no broken image.
6. Clear the email and address; reload the storefront: those lines are gone.
7. As an employee without `settings.manage`, open `/admin/settings`: refused, and the owner's
   denial log has the row.

Time step 2 to 4 for SC-001 (under 3 minutes) and record it below.

## Carried-over walk-throughs

Run each earlier quickstart's manual part and record the result where its task says (research
R16): specs/002 T070, specs/003 T079, specs/005 T059, specs/007 T052, specs/011 T049 and T051.

## Storefront first-load size (R15)

```bash
pnpm --filter @orderflow/web build
```

Record the storefront entry's size (raw and gzip) before and after, and confirm no
`features/admin` module is in it.

## Results

### Storefront first load (T002, T040, R15)

Production build (`NODE_ENV=production vite build`), sizes raw / gzip:

| Chunk | Before (T002) | After (T040) |
|---|---|---|
| entry `index-*.js` | 526.60 kB / 169.76 kB, Sentry inside | 434.32 kB / 138.08 kB, no Sentry |
| `sentry-*.js` | in the entry | 93.21 kB / 32.27 kB, loaded after the first render, only when `VITE_SENTRY_DSN` is set |
| `storefront-routes-*.js` | 43.50 kB / 13.37 kB | 46.09 kB / 14.01 kB (week-12 contact section) |
| `admin-routes-*.js` | 291.03 kB / 74.99 kB, lazy | 302.69 kB / 77.82 kB, lazy (identity form) |
| CSS | 105.46 kB / 23.64 kB | 105.76 kB / 23.68 kB |

The storefront chunk imports no admin module; the entry reaches `admin-routes` only through its
lazy import. zod stays in the entry: the shared schemas the storefront's forms use need it.

### Full order cycle (T039, SC-004)

`pnpm exec playwright test e2e/full-order-cycle.spec.ts --repeat-each=3 --retries=0` on
2026-12-20: 3 passed, 0 flaky (about 26 s each, 43.8 s in all). A single run before that: 1 passed.
