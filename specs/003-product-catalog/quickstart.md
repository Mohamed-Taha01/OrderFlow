# Quickstart: Validate Week 3 (Product Catalog and Stock)

This is how to show that the week works end to end. The rules behind each check are in
[data-model.md](./data-model.md), [contracts/http-api.md](./contracts/http-api.md), and
[contracts/database.md](./contracts/database.md).

## Prerequisites

- The week-2 setup: Docker running, `.env` from `.env.example`, `pnpm install`.
- New variables in `.env` (also added to `.env.example`):

```dotenv
# Photos. local: files under apps/backend/var/uploads, served at /api/files. s3: an R2 bucket.
STORAGE_DRIVER=local
PHOTOS_PUBLIC_URL=http://localhost:5173/api/files
# Only when STORAGE_DRIVER=s3:
# S3_BUCKET=orderflow-photos
# S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
# S3_REGION=auto
# AWS_ACCESS_KEY_ID=
# AWS_SECRET_ACCESS_KEY=
```

```bash
docker compose up -d postgres redis
pnpm --filter @orderflow/api db:migrate     # applies <ts>_product_image_key and <ts>_catalog_stock_rules
pnpm --filter @orderflow/api db:drift       # must report no difference
pnpm dev
```

## Automated checks

```bash
pnpm lint && pnpm typecheck
pnpm test                                    # shared schemas, variant-rules, guards
pnpm --filter @orderflow/api test:db         # stock-ledger, catalog-integrity, scenario 12 extended, every week-1/2 test
pnpm --filter @orderflow/api test:e2e        # catalog, stock, and photo routes, isolation with a foreign id
pnpm test:e2e                                # Playwright: first product with stock
```

Expected results:

- Everything passes.
- Week-1 pending scenarios (2–5, 8–9) are still skipped.
- `row-level-security.db-spec.ts` passes with no change, because no table was added.

## Manual walk-through (about 10 minutes)

Use the owner of a store created through the week-2 screens, at `http://localhost:5173`, in
Arabic first.

1. **Categories (US5).** Create `قمصان` and `بناطيل`, move `بناطيل` first, then hide it. Try a
   second `قمصان`: refused as taken.
2. **Product with variants and opening stock (US1, US2).** New product `تيشيرت قطن`, base price
   `250`, category `قمصان`. Sizes `S, M, L`, colors `أسود, أبيض`.
   - Six rows are proposed, with suggested SKUs.
   - Remove `أبيض / L`, give `أسود / L` its own price `275`, and enter opening quantities
     `10, 8, 5, 6, 4`. Save.
   - The product shows five variants. Each shows physical = opening, reserved 0, and available =
     physical.
3. **Opening only once (US2).** On `أسود / S`, try another opening balance: refused with
   `opening_exists`, and a pointer to receipt or adjustment.
4. **Goods receipt (US3).** Stock → New receipt, note `Supplier A #118`. Add `أسود / M` × 5 and
   `أبيض / S` × 3. Save.
   - Both balances rose.
   - Each variant's history shows a `Receipt` with the note and the same receipt reference.
5. **Adjustment (US7).** On `أسود / S` (physical 10), adjust by `-8` with the reason
   `خطأ في الجرد`. Physical is 2, and the history shows the `Opening` 10 and the
   `Adjustment` −8.
6. **Photos (US4).**
   - Upload two photos tagged `أسود` and one general photo, then reorder the black ones.
   - `أبيض` is flagged as missing a photo, and the product is still published.
   - Upload a `.txt` renamed to `.jpg`: refused, wrong type. Upload a 6 MB image: refused, too
     large.
   - Open a photo's `url` in a new tab: it is served.
7. **Archive and delete (US6).**
   - Archive `أبيض / M`: it shows as not for sale, and its stock is unchanged. Restore it.
   - Try to delete `أسود / M`: refused with `variant_has_history`.
   - Add a size `XL` in `أسود` with no stock, and delete it: allowed.
   - Try to change the size of `أسود / M`: refused.
8. **Permissions.** As an employee with `catalog.manage` but not `inventory.receive`:
   - The product form offers no quantity fields.
   - A receipt request is refused, and one `permission_denials` row exists with the key
     `inventory.receive`.
9. **English.** Switch to English: every screen above mirrors to left-to-right, and the texts
   change.

## Isolation spot check

With a second store's owner signed in, call `GET /api/admin/products/<id from store A>` and
`POST /api/admin/stock/receipts` naming a store-A variant. Both answer 404, and store A's balances
are unchanged.

## First milestone (plan.md §18)

After step 2, the store has a product with variants and stock, and available equals physical
minus reserved. The storefront half follows in week 4.
