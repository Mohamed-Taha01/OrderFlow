# Quickstart: Validate Week 4 (Storefront Browsing)

This is how to show that the week works end to end. The rules behind each check are in
[contracts/http-api.md](./contracts/http-api.md), [contracts/shared.md](./contracts/shared.md),
and [data-model.md](./data-model.md).

## Prerequisites

- The week-3 setup: Docker running, `.env` with the storage variables, `pnpm install`.
- No new environment variable and no migration.

```bash
docker compose up -d postgres redis
pnpm --filter @orderflow/api db:migrate
pnpm --filter @orderflow/api db:drift       # must still report no difference
pnpm dev
```

## Automated checks

```bash
pnpm lint && pnpm typecheck
pnpm test                                    # storefront query schema, storefront-rules, home/product pages, brand color
pnpm --filter @orderflow/api test:db         # every week 1–3 test, unchanged
pnpm --filter @orderflow/api test:e2e        # storefront routes, scenario 12 under a store's address
pnpm test:e2e                                # Playwright: first milestone, admin to Arabic storefront
```

## Manual walk-through

Use the store from week 3, for example `runx`, opened at `http://localhost:5173/s/runx`.

1. **Data.** In the admin:
   - Product A: sizes S and M, colors أسود and أبيض, one photo per color, and one general photo.
     Opening stock: black S 10, black M 2, white S 0, white M 5.
   - Product B: one variant with stock 0.
   - Product C: archived.
   - Product D: its only variant is archived.
   - Hide one category that holds product A.
2. **Home, in Arabic.**
   - The page is right to left, with the store name and the first-letter badge.
   - A and B show, and C and D do not.
   - B is marked "نفدت الكمية" and comes after A.
   - A shows "يبدأ من" only if its pairs have different prices.
   - The hidden category is not in the navigation, but A is still in the grid.
3. **Search.** Type `ابيض`, without the hamza, when the product name has `أبيض`. Product A is
   found. Search `zzz` and the "no match" state shows, with a way to clear it.
4. **Product page.**
   - Pick black, and the black photo shows.
   - Black M shows "آخر 2 قطع".
   - White S is marked out of stock and cannot be chosen.
   - White M shows "متوفر", with no number.
   - Copy the address with the color and size, open it in a private window, and the same choice
     opens.
5. **Freshness.** Record a receipt of 5 for white S in the admin, then reload the product page.
   White S now shows "متوفر" (SC-004).
6. **English.** Switch the language. The page is left to right, and the interface text is
   English while product names stay as typed. Reload, and it is still English. Open the admin
   on the same browser: its own language choice is unchanged.
7. **Not found.**
   - Open `/s/nosuchstore`.
   - Open a disabled store, using SQL as the owner.
   - Open `/s/runx/p/<id of product C>`.
   - Open `/s/runx/p/<a product id from another store>`.

   Each shows an Arabic "not found" page, and the two product cases look identical.
8. **What the API sends.** In the browser's network tab, check that no storefront response has
   `physical`, `reserved`, `sku`, or `status`, and that no `left` is above 3.
9. **Phone width.** Repeat steps 2 and 4 at 375 px wide, in both languages.

## Timing (success criteria)

- **SC-002**: on a throttled "Fast 4G" profile in the browser's tools, the first page of
  products is readable within 3 seconds of opening the link.
- **SC-003**: a person unfamiliar with the store finds product A and tells whether black M is in
  stock in under 30 seconds.

Record any deviation in tasks.md before closing the week.
