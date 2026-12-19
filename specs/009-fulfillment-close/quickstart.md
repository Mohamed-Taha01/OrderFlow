# Quickstart: Validate Week 9 (Fulfillment Close)

This guide shows that the week works end to end. The rules behind each check are in
[contracts/database.md](./contracts/database.md), [contracts/http-api.md](./contracts/http-api.md),
[contracts/shared.md](./contracts/shared.md), and [data-model.md](./data-model.md).

## Prerequisites

- The week-8 setup: Docker running, `.env`, and `pnpm install`.
- No new environment variable and no new dependency.
- Two migrations: `discrepancy_resolution_note` (one column) and `fulfillment_close` (CHECKs,
  triggers, grant, functions).

```bash
docker compose up -d postgres redis
pnpm --filter @orderflow/api db:migrate
pnpm --filter @orderflow/api db:drift       # must report no difference
pnpm dev
```

## Automated checks

```bash
pnpm lint && pnpm typecheck
pnpm test        # shared: schemas, lineActions; api: error mapping, guard keys; web: preparation page, resolve panel
pnpm test:db     # + scenario-07, scenario-10, fulfillment-close-rules; scenario-11 on InFulfillment
pnpm --filter @orderflow/api test:e2e   # fulfillment e2e (six routes, 403 + denial rows); scenario 12 extended
pnpm test:e2e    # Playwright: fulfillment-close.spec.ts
```

Expected: every suite passes. Scenarios 7 and 10 run. Scenarios 8 and 9 stay skipped until week 10.

## Manual walk-through

Use a store with an `InFulfillment` order A (two lines: X of 2 pieces, Y of 3 pieces), started by
an employee with preset "fulfillment". Note the variants' physical and reserved quantities.

1. **Hold** (scenario 7). As the preparer, pick X in full and Y at 1 with a reason. Y is `Held`
   with an open case; the badge reads "On hold"; stock is unchanged.
2. **Refused adjustment**. As the owner, open Y's case. It shows expected 3, found 1, and the
   variant's physical, reserved, available. Adjust by more than the available quantity downward:
   refused with the stock shown; nothing changed.
3. **Adjust**. Adjust by −1 with a reason. One movement in the variant's stock history references
   the case; physical fell by 1; reserved unchanged; Y is `Open`; the case shows "adjusted" with
   the owner and time; the badge is "In fulfillment".
4. **Pick again**. The preparer picks Y in full.
5. **Review** (scenario 10). As an employee without `fulfillment.review`, try to review X: the
   button is absent; calling the route directly answers 403 and writes a denial row. As the
   preparer with the box, review X: accepted. Set `require_different_reviewer = true` on the store
   in the database; the preparer's review of Y is refused; a colleague's is accepted.
6. **Pack**. Packing Y before review was refused earlier; after review, pack X and Y.
7. **Partial shipment and cancel**. On order B (two lines), hold one line, choose "partial
   shipment" with a note: the line stays `Held` and reserved. Then cancel it with a reason: it is
   `Cancelled`, its reservation released once; B stays `InFulfillment`.
8. **Last line**. On order C with one line, hold and cancel it: C becomes `Cancelled`. With a
   received deposit, the cancel asks for a disposition.
9. **Edit block** (scenario 11). On order A, the detail page offers no edit and says a correction
   is a cancellation plus a new order. A direct `PATCH` answers 409 `order_locked`.
10. **Locale**. Switch to English: text and direction follow; no missing text.
