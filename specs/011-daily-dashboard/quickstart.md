# Quickstart: Daily Dashboard and Store Settings

How to check the week works. Contracts: [contracts/http-api.md](./contracts/http-api.md). Rules:
[data-model.md](./data-model.md).

## Prerequisites

- Docker services up (PostgreSQL, Redis), with `pnpm install` done.
- `pnpm --filter @orderflow/api db:migrate` applied (adds `store_settings_limits`).
- `pnpm dev` running from the repository root (the user runs it; do not leave a second copy
  holding ports 3000 or 5173).

## Automated checks

```sh
pnpm lint && pnpm typecheck
pnpm test                                       # shared, backend unit, and frontend tests
pnpm --filter @orderflow/api test:db            # scenario 10 stays green; the threshold CHECK
pnpm --filter @orderflow/api test:e2e           # dashboard, settings, scenario 12
pnpm --filter @orderflow/api db:drift           # no difference
pnpm test:e2e                                   # Playwright: e2e/daily-dashboard.spec.ts
```

What they prove:

| Check | Proves |
|---|---|
| `dashboard.e2e-spec.ts` | Each counter equals `total` of its list (SC-001); drafts, delivered, and cancelled are uncounted; on hold counts an order once; a second store changes nothing (SC-006) |
| `settings.e2e-spec.ts` | Fee change: an old order is unchanged, a new manual order uses the new fee, and checkout on an old quote gets `fee_changed` (SC-003). Threshold change moves the counter and the storefront label. The reviewer setting, set through the route, refuses the preparer (SC-004). No `settings.manage` gives 403 plus one denial row (SC-005). Validation codes |
| `scenario-12-tenant-isolation.e2e-spec.ts` | Store A's member cannot read or change store B's settings or counts |
| `e2e/daily-dashboard.spec.ts` | The owner opens the dashboard, follows each counter to a list of equal length, turns the reviewer setting on from the screen, and the preparer's review is refused |

## Manual walk-through (phone width and desktop, Arabic then English)

1. Sign in as the owner. The admin opens on the dashboard with seven counters, all 0 for a new
   store, and the storefront address below them.
2. Place two storefront orders. "Awaiting confirmation" shows 2 within a minute, without a reload.
3. Request a deposit on one. It moves to "awaiting deposit".
4. Confirm the other. "Ready for fulfillment" shows 1. Start it, then report a short pick: "in
   fulfillment" and "on hold" both show 1.
5. Select each counter. The order list opens with the queue chip and the same number of rows.
   Remove the chip and the full list returns.
6. Open Settings. Set the fee to 60 and save. A new storefront cart shows 60 EGP, and the earlier
   orders still show 0.
7. Set the threshold to 5. The low-stock counter and the storefront "only N left" label follow.
   Select the counter: the low-stock list has as many rows as the counter.
8. Turn on "reviewer must be a different person". As the preparer, try to review: refused. As
   another member with the review permission: accepted.
9. Sign in as a member without `settings.manage`. There is no Settings in the nav, `/settings`
   shows not allowed, and the dashboard still loads.
10. Switch to English: the text is LTR and the numbers and EGP amounts are formatted.

## SC-002 timing

On a local database only, never the test or production database:

```sql
-- inside a psql session as the owner role, for one store id :sid
-- create 2,000 variants and 10,000 orders spread over the statuses, using the
-- test/db/support/factories.ts shapes; then:
EXPLAIN ANALYZE <the queueCounts statement>;
```

Then time `GET /api/admin/dashboard` in the browser's network panel. Target: under 2 seconds end
to end.

### SC-002 result (20 Dec 2026)

Measured on a throwaway local database (`orderflow_perf_test`, dropped afterwards). It held one
store with 10,000 orders (5,071 open) and 2,000 variants. The statements ran as `orderflow_app`
under RLS with `app.store_id` set, as the API runs them.

| Statement | Plan | Execution |
|---|---|---|
| `queueCounts` (six `COUNT … FILTER`) | one scan of the store's orders; `on_hold` as a per-row `EXISTS` subplan | 25.0 ms |
| `lowStockCount` | hash join of variants, products, and summed inventory | 3.5 ms |

Both are far below the 2-second target. The planner chose sequential scans at this size; no new
index is needed. Recheck with `EXPLAIN ANALYZE` if a store passes 100,000 orders.
