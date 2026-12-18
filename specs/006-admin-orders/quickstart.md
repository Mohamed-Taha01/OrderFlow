# Quickstart: Validate Week 6 (Admin Orders Register and Manual Orders)

This guide shows that the week works end to end. The rules behind each check are in
[contracts/http-api.md](./contracts/http-api.md), [contracts/shared.md](./contracts/shared.md),
and [data-model.md](./data-model.md).

## Prerequisites

- The week-5 setup: Docker running, `.env`, and `pnpm install`.
- No new environment variable and no new dependency.
- One migration: `orders_draft_rules` (three checks, two triggers).

```bash
docker compose up -d postgres redis
pnpm --filter @orderflow/api db:migrate
pnpm --filter @orderflow/api db:drift       # must report no difference
pnpm dev
```

## Automated checks

```bash
pnpm lint && pnpm typecheck
pnpm test                                    # orders schemas and missingFields, manual-order-rules, admin order pages
pnpm --filter @orderflow/api test:db         # + order draft rules, scenario 11 (the week-7 step pending); weeks 1–5 unchanged
pnpm --filter @orderflow/api test:e2e        # admin orders, scenario 1 (admin half), scenario 12 and 13 extended
pnpm test:e2e                                # Playwright: manual draft → complete → list; scenario 1 opened in admin
```

## Manual walk-through

Use a store from week 5 with a product in black M and white S, stock in both, and one storefront
order already placed.

1. **Register** (US1). As an employee with no order permission, open **الطلبات**. The storefront
   order is listed with its number, source "المتجر", and the badge "بانتظار التأكيد". There is no
   "طلب جديد" button.
2. **Search and filters** (US1). Search the order number in lower case, then `+20 10 1234 5678`,
   then part of a SKU. Filter by today's date and by source. Reload: the filters stay in the
   address.
3. **Detail** (US2). Open the storefront order: snapshot lines, deposit "غير مطلوب", collection
   "معلّق", no shipments, a timeline starting with "أنشأه العميل".
4. **Draft** (US4). As the owner, start a new order, source Instagram, phone `01012345678`, one
   black M, no address. The missing list shows governorate, area, street. Save: the order is
   "مسودة" with a number.
5. **Lookup** (US6). Type the phone of the storefront customer: the name and order count appear.
   As an employee without `customers.read`, the lookup area does not show; the API call answers
   403 and a denial row is written.
6. **Complete** (US4). Edit the draft, add the address, save: "بانتظار التأكيد", same number, a new
   timeline entry.
7. **Manual price** (US3). On a new WhatsApp order, set white S to 300 with no reason: refused on
   that line. Add the reason: saved; the detail shows the catalog price and the reason.
8. **Corrections** (US5). On the storefront order: change the street, change the phone, lower one
   line, raise another, remove one, add one. Totals come from the store before saving; the timeline
   lists each change with your email. Try to remove the last remaining line: refused.
9. **Locked after Ready** (US5). In `psql` as the owner role, set the order to `Ready`. Every
   edit from the screen is refused; the edit button is gone.
10. **Isolation** (scenario 12). As a member of another store, open the first store's order by
    id: "not found".
11. **Language** (US7). Switch to English: left to right; badges, sources, statuses, missing items,
    and governorates in English; phone and number read left to right in both.

## Expected database state after step 6

```sql
SELECT order_status, missing_fields, created_by IS NOT NULL FROM orders WHERE order_number = '…';
-- AwaitingConfirmation | {} | t
SELECT subject, field, old_status, new_status FROM order_status_history WHERE order_id = '…' ORDER BY created_at;
-- Order | status  | (null) | Draft
-- then, from the same save and in either order:
-- Order | address | (null) | Edited
-- Order | status  | Draft  | AwaitingConfirmation
SELECT count(*) FROM inventory_reservations WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = '…');
-- 0
```
