# Quickstart: Validate Week 5 (Storefront Cart and Guest Checkout)

This guide shows that the week works end to end. The rules behind each check are in
[contracts/http-api.md](./contracts/http-api.md), [contracts/shared.md](./contracts/shared.md),
and [data-model.md](./data-model.md).

## Prerequisites

- The week-4 setup: Docker running, `.env`, and `pnpm install`.
- No new environment variable.
- One migration: `orders.checkout_key`.

```bash
docker compose up -d postgres redis
pnpm --filter @orderflow/api db:migrate
pnpm --filter @orderflow/api db:drift       # must report no difference
pnpm dev
```

## Automated checks

```bash
pnpm lint && pnpm typecheck
pnpm test                                    # checkout and governorate schemas, phone digits, scrub, checkout-rules, cart store, cart/checkout/confirmation pages
pnpm --filter @orderflow/api test:db         # + checkout key; every week 1–4 test unchanged
pnpm --filter @orderflow/api test:e2e        # checkout, scenario 1, scenario 13 (customer + 50 concurrent), scenario 12 (foreign variant)
pnpm test:e2e                                # Playwright: scenario 1 in Arabic
```

## Manual walk-through

Use the week-4 store `runx` at `http://localhost:5173/s/runx`.

- Product A, black M has 3 in stock, at 450 EGP.
- Product A, white S has none.
- Product B has a variant priced 300 EGP, with 20 in stock.

To test a fee, set one directly; the settings screen arrives in week 11:

```bash
psql "$MIGRATION_DATABASE_URL" -c "UPDATE stores SET shipping_fee = 50 WHERE slug = 'runx'"
```

1. **Cart, in Arabic.**
   - Add 2 black M of product A, and 1 of product B.
   - White S cannot be added.
   - The header count shows 3.
   - Close the tab and reopen it: the cart is still there.
   - Open `/s/other` (another store): its cart is empty.
2. **The quote.**
   - The cart shows subtotal 1,200, shipping 50, and total 1,250, in Egyptian pounds, right to
     left.
   - Raise black M to 3: allowed, since the label is "آخر 3 قطع".
   - 4 cannot be chosen.
3. **Refusals.** In checkout, send:
   - with no street;
   - with the phone `0101234`;
   - after archiving product B in the admin;
   - after changing product A's price in the admin.

   Each is refused in Arabic, with what was typed kept. The last two refresh the summary.
   `SELECT count(*) FROM orders` is unchanged.
4. **Send.**
   - Use the name منى أحمد, the phone `٠١٠١٢٣٤٥٦٧٨` in Arabic-Indic digits, and the governorate
     القاهرة, with an area and a street.
   - The confirmation shows `RUNX-2612-000N`, the lines, the total, cash on delivery, and the
     note that the store will call.
   - The cart is empty.
   - Reload: the confirmation stays.
5. **What was stored.** As the owner role:
   - `orders`:
     - `AwaitingConfirmation`, `Storefront`, `Cod`, `NotRequested`, `Pending`;
     - phone `+201012345678`, governorate `Cairo`;
     - `created_by` null;
     - `total` equal to `subtotal` plus `shipping_fee`.
   - `order_items`: the snapshots, `Open`.
   - `order_status_history`: one row, null to `AwaitingConfirmation`.
   - `inventory` for black M: unchanged.
   - `inventory_reservations`: no row.
6. **Same customer.**
   - Order again with `+20 10 1234 5678` and another name.
   - There is one `customers` row, with the first name and two orders.
   - The second order keeps the new name.
7. **Double tap.**
   - In the browser's dev tools, throttle the network to "Slow 3G" and tap "send" twice.
   - One order is created.
8. **Limit.**
   - A fourth order within the hour from the same phone is refused with
     "تجاوزت عدد الطلبات المسموح".
9. **English.**
   - Switch language and repeat steps 1, 3, and 4.
   - The pages read left to right with English labels and governorate names.
   - Product names stay as typed.
   - The phone and the order number read left to right in both languages.
10. **Phone width and desktop width.** Check both for the cart, the checkout, and the
    confirmation.
