# Quickstart: Validate Week 10 (Shipping and Customer Tracking)

This guide shows that the week works end to end. The rules behind each check are in
[contracts/database.md](./contracts/database.md), [contracts/http-api.md](./contracts/http-api.md),
[contracts/shared.md](./contracts/shared.md), and [data-model.md](./data-model.md).

## Prerequisites

- The week-9 setup: Docker running, `.env`, and `pnpm install`.
- No new environment variable and no new dependency.
- Two migrations: `shipment_item_one_per_line` (Prisma, unique index) and `shipping` (CHECKs,
  triggers, a revoked grant, functions).

```bash
docker compose up -d postgres redis
pnpm --filter @orderflow/api db:migrate
pnpm --filter @orderflow/api db:drift       # must report no difference
pnpm dev
```

## Automated checks

```bash
pnpm lint && pnpm typecheck
pnpm test        # shared: shipment and tracking schemas, maskPhone, orderActions, agreementNeeded; api: error mapping, tracking throttle; web: shipping page, tracking page, line cancel
pnpm test:db     # scenario-08 and scenario-09 now run; shipping-rules; scenario-05 still green
pnpm --filter @orderflow/api test:e2e   # shipments e2e, tracking e2e, scenario 12 extended
pnpm test:e2e    # Playwright: shipping-and-tracking.spec.ts
```

Expected: every suite passes, and no `describe.skip` with "due week 10" remains:

```bash
grep -rn "due week 10" apps/backend/test/db   # no output
```

## Manual walk-through

Use a store with an `InFulfillment` order A of two lines, X (2 pieces) and Y (1 piece), on
variants with 5 each, and a member with the "shipping" boxes. Note each variant's physical,
reserved, and available quantities on the product page.

1. **Partial handover refused without agreement.** Review and pack X only. Open the shipping
   page: X is ticked, Y shows "still in preparation". Enter courier "بوسطة" and hand over with no
   note. The page asks for the customer's agreement; nothing changed.
2. **Partial handover** (scenario 8). Add the note and hand over. X's variant: physical 3,
   reserved 0. Y's variant: physical 5, reserved 1. The order stays `InFulfillment` with the
   "Partially shipped" badge. The shipment shows the courier record: name, `+20` phone,
   governorate, area, street, landmark, and only X.
3. **Customer view.** On the storefront (`/s/{slug}/track` locally), enter A's number in lower
   case and the phone as `01012345678`. The page reads "تم شحن جزء من الطلب" with two lists: X
   under the courier with its tracking number, Y under "still being prepared". The phone shows
   masked; no street. A wrong phone shows the same Arabic "not found" as an unknown number.
4. **Second shipment.** Review and pack Y, hand it over: no note asked. The order is
   `OutForDelivery`; the customer now reads "تم الشحن".
5. **Failure, then delivery** (scenario 9, second half). Mark Y's shipment "Failed": stock
   unchanged, the customer still reads "تم الشحن". Mark it "Delivered", then X's: stock unchanged
   again, the order is `Delivered`, and the "Cancel" button is gone. The customer reads "تم التسليم".
6. **Cancel after handover** (scenario 9, first half). On a single-line order B, hand over, then
   cancel B with a reason. Stock is unchanged, the order is `Cancelled`, the shipment shows
   "cancellation requested". Marking it "Failed" afterwards changes nothing else.
7. **Cancel refused after a delivery.** On order C of two lines, hand over one with agreement and
   mark it "Delivered". "Cancel order" is not offered; asking the API directly answers 409
   `order_delivered`. Cancel the remaining line with "Cancel line": its reservation is released,
   and the order goes straight to `Delivered`.
8. **Permissions.** As a member without `shipping.handover`, posting a handover answers 403 and
   writes one denial row. Same for `shipping.update` and `orders.cancel`.
9. **Limits.** Send 11 tracking lookups in a minute from one address: the eleventh answers 429,
   shown in Arabic.
10. **Timing** (SC-003, SC-004). With a stopwatch: from opening a packed order to seeing its
    courier record after the handover takes under one minute. On a phone-sized window in Arabic,
    from opening `/track` to reading the label takes under 30 seconds. Automated tests prove the
    flows work but do not measure these times.
