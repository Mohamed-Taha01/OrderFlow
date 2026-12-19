# Quickstart: Validate Week 7 (Confirmation, Deposit, Reservation, Cancellation)

This guide shows that the week works end to end. The rules behind each check are in
[contracts/database.md](./contracts/database.md), [contracts/http-api.md](./contracts/http-api.md),
[contracts/shared.md](./contracts/shared.md), and [data-model.md](./data-model.md).

## Prerequisites

- The week-6 setup: Docker running, `.env`, and `pnpm install`.
- No new environment variable and no new dependency.
- One migration: `order_confirmation` (CHECKs, the reservation trigger, and the nine functions).

```bash
docker compose up -d postgres redis
pnpm --filter @orderflow/api db:migrate
pnpm --filter @orderflow/api db:drift       # must report no difference
pnpm dev
```

## Automated checks

```bash
pnpm lint && pnpm typecheck
pnpm test        # shared: confirmation schemas, orderActions; api: error mapping; web: detail panels
pnpm test:db     # scenarios 2, 3, 4, 5 un-skipped; scenario 11 "real confirmation" un-skipped;
                 # + scenario-15-contact-attempts, reservation-ledger, order-confirmation-rules
pnpm --filter @orderflow/api test:e2e   # order-confirmation e2e; scenario 12 extended to the six routes
pnpm test:e2e    # Playwright: order-confirmation.spec.ts
```

The expected result is that every suite passes and `test:db` reports no skipped week-7 test.
Scenarios 8 and 9 stay skipped until week 10.

## Manual walk-through

Use a store from week 6 with a variant holding **2** pieces, and three `AwaitingConfirmation`
orders: A (1 piece), B (1 piece), and C (2 pieces, total 1,060 with the fee). Sign in as the owner
in one browser and as a moderator (preset "moderator") in another.

1. **No answer and a wrong number** (US4, scenario 15). On A, record "لم يرد", then "رقم خاطئ"
   with a note. The badge stays "بانتظار التأكيد" and the latest attempt is shown at the top.
   Correct the phone with **تعديل**.
2. **Confirm without a deposit** (US1, scenario 2). On A, record "تم التأكيد" with no deposit. The
   order is "جاهز للتجهيز". The timeline shows the call, the reservation, and the status change.
   On the storefront the variant shows 1 available. Confirming A again is no longer offered; a
   repeated request answers 409.
3. **Shortage** (US2). Confirm C. It answers with a shortage on its line: 2 wanted, 1 available.
   The order stays "بانتظار التأكيد", and the line is marked short. Lower C's line to 1 with the
   edit, then press **إعادة الحجز**. C is "جاهز للتجهيز" and the storefront shows 0 available.
4. **Deposit** (US3, scenario 3). Use a new order D with stock available. Record "تم التأكيد" with
   a deposit of 200 by "Vodafone Cash". The badge is "بانتظار العربون" and nothing is reserved.
   Correct the amount to 250, then mark it received. D is "جاهز للتجهيز", the balance due is the
   total minus 250, and the timeline names who received it.
5. **Last piece race** (US2, scenario 4). This is covered by `test:db`. By hand: with one piece
   left and two orders awaiting confirmation for one piece each, press confirm in both browsers
   at once. One becomes
   ready and the other shows the shortage.
6. **Cancel** (US5, scenario 5). Cancel A with a reason. Its piece returns to available on the
   storefront, physical stock in **المخزون** is unchanged, and A stays in the register as "ملغي".
   Cancel D: the screen requires the disposition (رُدّ يدويًا / محتفظ به / نُقل لطلب جديد)
   because its deposit was received.
7. **Refused** (E-18). On a new order, as a member with `orders.confirm` but not
   `orders.cancel`, record "رفض". The order is "ملغي" with the reason "العميل رفض", and nothing
   was reserved.
8. **Permissions** (FR-027). As a member without `orders.deposit`, the deposit panel is hidden. A
   direct `POST …/deposit/receive` answers 403 and adds a row in the denial log.
9. **Two tabs** (FR-029, FR-030). Open B in two tabs and confirm in the first. Cancel in the
   second: it answers "the order changed" and shows the current order.
10. **English** (US6). Switch to English and repeat step 4 at phone width.
