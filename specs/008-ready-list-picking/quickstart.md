# Quickstart: Validate Week 8 (Ready List and Picking per Line)

This guide shows that the week works end to end. The rules behind each check are in
[contracts/database.md](./contracts/database.md), [contracts/http-api.md](./contracts/http-api.md),
[contracts/shared.md](./contracts/shared.md), and [data-model.md](./data-model.md).

## Prerequisites

- The week-7 setup: Docker running, `.env`, and `pnpm install`.
- No new environment variable and no new dependency.
- One migration: `ready_list_picking` (indexes, CHECK, grants, four functions).

```bash
docker compose up -d postgres redis
pnpm --filter @orderflow/api db:migrate
pnpm --filter @orderflow/api db:drift       # must report no difference
pnpm dev
```

## Automated checks

```bash
pnpm lint && pnpm typecheck
pnpm test        # shared: recordPickSchema, preparationActions; api: error mapping; web: ready list, preparation, pick form
pnpm test:db     # + scenario-06-ready-list, fulfillment-rules; append-only covers picking_records
pnpm --filter @orderflow/api test:e2e   # fulfillment e2e; scenario 12 extended to the five routes
pnpm test:e2e    # Playwright: ready-list-picking.spec.ts
```

Expected: every suite passes. Scenario 6 runs (not skipped). Scenarios 8 and 9 stay skipped until
weeks 9–10.

## Manual walk-through

Use a store from week 7 with three `Ready` orders: 1 (two lines, 2 and 3 pieces), 2, and 3. Sign
in as the owner in one browser and as an employee with preset "fulfillment" in another. Note the
variant's physical and reserved quantities before starting.

1. **Ready list** (US1). As the employee, open "قائمة الجاهز". Orders 1, 2, 3 show, oldest first.
   An `AwaitingConfirmation` order does not.
2. **Start** (US1). Start order 1. It leaves the list; its badge reads "جاري التجهيز" with you and
   the time. Start it again from a second tab: refused, naming you.
3. **Pick in full** (US2). Pick line 1 with 2. It shows "تم التجهيز"; the pick form for that line
   is gone.
4. **Short pick** (US3). On line 2 enter 1: a reason field appears and is required. Enter a reason
   and save. The line is "معلّق" with the case (expected 3, actual 1); the badge reads "معلّق".
   Physical and reserved quantities are unchanged.
5. **Others continue** (US3). Start order 2 and pick its lines. Order 3 is still startable.
6. **Takeover** (US4). As the owner, open order 1's preparation page: "استلام التجهيز" is
   offered. Take over. The page shows the owner as preparer; line 1's record still names the
   employee. As the employee, try to pick on order 1: refused with the takeover offer.
7. **Timeline** (US5). Order 1's detail lists the start, the picks, the hold, and the takeover
   with members and times.
8. **Language** (US5). Switch to English: text and direction change on both new pages.
9. **Permission**. Remove `fulfillment.pick` from the employee; the nav item disappears and a
   direct request answers 403 with a denial row.
