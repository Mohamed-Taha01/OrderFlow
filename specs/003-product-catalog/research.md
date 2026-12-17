# Research: Product Catalog, Opening Balance, and Goods Receipt

Each entry records a decision, why it was made, and what was rejected. Spec references are to
[spec.md](./spec.md); plan references are to the repository's `plan.md`.

## R1. Where photo files live

**Decision**: `@nestjs/storage`, with one public disk named `photos`:

| Environment | Disk | Public address |
|---|---|---|
| Development | `LocalDisk` at `apps/backend/var/uploads` (gitignored) | `/api/files/...`, served read-only by the API only when `STORAGE_DRIVER=local` |
| Tests (e2e) | `InMemoryDisk`, swapped in through `STORAGE_MODULE_OPTIONS` | not served |
| Production | `S3Disk` on a public Cloudflare R2 bucket (`region: 'auto'`, R2 endpoint) | `PHOTOS_PUBLIC_URL`, a Cloudflare custom domain on the bucket |

`STORAGE_DRIVER` (`local` or `s3`) chooses the disk. The S3 settings (`S3_BUCKET`, `S3_ENDPOINT`,
`S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) are required only when it is `s3`.

**Rationale**:

- `apps/backend/AGENTS.md` names `@nestjs/storage` as the first-party package for files, S3
  included. It needs no AWS SDK, and its `InMemoryDisk` keeps e2e tests off the filesystem.
- Cloudflare is already in the stack (plan.md §16). R2 has no egress fee, and a public bucket
  serves storefront photos without passing through the API.
- Photos are public by nature, since the storefront shows them. A public bucket that holds only
  photos follows the docs' advice to keep public and private files in separate buckets.

**Alternatives rejected**:

- **Photos as bytes in PostgreSQL**: bloats backups, and every photo request would go through
  the API.
- **Pasted image URLs instead of uploads**: the merchant has no host for photos, and a foreign
  URL can disappear or change.
- **MinIO in docker-compose for development**: one more service to run every day. `LocalDisk`
  goes through the same disk interface, and the S3 path is checked once in staging.

## R2. How an upload is received and checked

**Decision**: `POST /api/admin/products/:id/images` takes `multipart/form-data` with one `file`
field and an optional `color` field. `FileInterceptor('file', { storage: uploadToDisk(...) })`
streams the file to the `photos` disk:

- `contentTypes`: `image/jpeg`, `image/png`, and `image/webp`. The type is sniffed from the
  bytes. The client's type and file name are never trusted, and anything else gets 415
  `image_type_invalid`.
- `limits.fileSize`: 5 MB, which answers 413 `image_too_large`. `limits.files` is 1.
- The key is `stores/{storeId}/photos/{uuid}.{ext}`. `storeId` comes from `@Member()` (the
  guards run before the interceptor), never from the URL. The original file name is not used.

The handler then runs one `withTenant` transaction:

1. Lock the product row.
2. Check that the product exists in this store, that it has fewer than 20 photos, and that
   `color` is one of its variants' colors.
3. Insert the `product_images` row.

If the transaction fails, the stored file is deleted before the error is returned. Deleting a
photo removes the row in a transaction, then deletes the file. If that file delete fails, it is
logged and the orphan stays.

**Rationale**:

- Streaming keeps 5 MB files out of memory.
- Sniffing the bytes is the guard the storage docs recommend against a script disguised as an
  image.
- A key built from ids keeps every store's files under its own prefix (FR-018, BR-11), and a
  client-chosen path can never be written.

**Alternatives rejected**:

- **Signed direct uploads to R2 (`signedUpload`)**: two round trips plus a completion call and
  a lifecycle rule for abandoned uploads. That is not worth it at this volume.
- **`memoryStorage` with `ParseFilePipe`**: buffers the whole file in memory, and checks the type
  only after the upload.

## R3. How a stock movement reaches the balance

**Decision**: one `AFTER INSERT` trigger on `stock_movements`,
`stock_movements_apply_to_inventory`. It adds `NEW.quantity` to `physical_quantity` of the
variant's row in the store's default warehouse. The API never writes `physical_quantity` itself.
It only inserts movements.

- An `Adjustment` that would leave physical below reserved fails the week-1 CHECK
  `inventory_physical_gte_reserved_check` in the same statement. The whole transaction rolls
  back, movement included. The API maps that constraint name to 409 `below_reserved` (FR-027).
- Concurrent receipts are safe: `UPDATE ... SET physical_quantity = physical_quantity + n` takes
  the row lock, so no increment is lost (SC-004).
- The trigger runs as the caller. RLS applies, so a movement and its balance are always in the
  same store.

**Rationale**:

- Constitution III puts inventory integrity in the database. With the trigger, physical quantity
  equals the sum of the movements by construction (SC-003), for every later week as well.
  Week 10's `ShipmentIssue` and `ReturnInspection` entries need nothing new.
- Week 10's handover consumes the reservation, lowering reserved, before it inserts the
  `ShipmentIssue` movement. In that order the CHECK holds at every statement. This order is
  written into contracts/database.md so week 10 keeps it.

**Alternatives rejected**:

- **The service updates inventory and inserts the movement**: two writes that every later
  operation must remember to pair. A missed pair breaks SC-003 silently.
- **A `record_stock_movement()` SQL function**: the same guarantee only if nobody inserts a
  movement directly, and the app role keeps INSERT on the table.
- **Revoking `UPDATE (physical_quantity)` from `orderflow_app`**: the trigger runs as the caller
  and would lose the right too. Making the trigger `SECURITY DEFINER` runs it as the table owner,
  and FORCE RLS has no policy for the owner. The invariant is tested instead (SC-003).

## R4. The stock row of a new variant

**Decision**: an `AFTER INSERT` trigger on `product_variants`, `product_variants_inventory_row`.
It inserts the inventory row at physical 0 and reserved 0, in the store's default warehouse
(FR-013). It follows the week-1 trigger that creates the default warehouse with the store.

The test factory `createVariantWithStock` changes from inserting the inventory row to updating
the row the trigger made. Its signature and every existing test stay the same.

**Rationale**: no variant can exist without a balance row. R3's trigger can then update the row
and never needs to insert one.

**Alternative rejected**: the service inserts the row. A variant created in any other path, such
as a test or a later week, would have no row, and R3 would update nothing.

## R5. One opening balance per variant, and only first

**Decision**: two guards:

1. **Partial unique index** `stock_movements_one_opening_uq` on `(store_id, variant_id)`
   `WHERE movement_type = 'Opening'`. Of 20 simultaneous openings, exactly one commits. The
   others get 409 `opening_exists` (SC-005).
2. **"No movement before the opening" check in the service.** Inside the transaction it locks the
   variant's inventory row with `SELECT ... FOR UPDATE`, then counts the variant's movements. If
   any exist, it answers 409 `opening_exists`. A receipt also updates that row, so the lock
   serializes a receipt and an opening on the same variant.

An opening of 0 writes nothing, because a movement is never zero (week-1 CHECK).

**Rationale**: the index makes the race impossible, and the lock makes the ordering rule exact.
Both are small.

**Alternative rejected**: a flag column `opening_done` on the variant. It is state duplicated
from the ledger.

## R6. What a goods receipt is

**Decision**: no new table. A receipt is one transaction that inserts one `Receipt` movement per
line, all sharing:

- `reference_type = 'GoodsReceipt'`
- `reference_id`, a new UUID
- `reason`: the note, or `Goods receipt` when the note is empty

The note is up to 200 characters. A receipt has 1 to 50 lines, and the same variant twice is
refused (400 `duplicate_variant`). The response returns the `receiptId`.

**Rationale**: the spec needs the receipt as one event (US3 scenario 2), not as a document with
its own life. Movements are append-only, so a receipt cannot be edited, which is the rule anyway.
A receipts table would hold one id and one note, both already on the movements.

**Alternatives rejected**:

- **A `goods_receipts` table**: an extra table with RLS, grants, and a foreign key for no new
  behavior. It can be added later from the existing `reference_id` values if suppliers or
  purchase orders arrive.
- **Merging duplicate lines**: silent arithmetic on what the employee typed. A refusal is
  clearer.

## R7. Adjustments

**Decision**: `POST /api/admin/variants/:id/adjustments` with `{ quantity, reason }`:

- `quantity` is a signed whole number, not zero, between −100,000 and 100,000.
- `reason` is required, 3 to 200 characters.

It inserts one `Adjustment` movement. R3's trigger applies it, and the CHECK refuses a result
below reserved. A result below zero is caught by the same CHECK, because reserved is at least 0.
The route needs `inventory.adjust`.

**Rationale**: plan.md §9 rule 11 and the clarification of 2026-12-17. No other path corrects a
count, since movements are never changed (FR-024).

## R8. SKU rules and suggestions

**Decision**:

- **Shape.** A SKU is trimmed and uppercased by the shared schema. It is 1–40 characters of
  `A–Z`, `0–9`, `-`, `_`, or `.`. The database adds CHECK `product_variants_sku_normalized_check`
  (`sku = upper(btrim(sku)) AND sku <> ''`), so no other path can store `ts-blk-m` next to
  `TS-BLK-M`. The week-1 `UNIQUE(store_id, sku)` then covers the case and spacing edge case.
- **Suggestion.** `suggestSkus(productName, pairs)` in `packages/shared` is a pure function used
  by the form. It builds each SKU from the ASCII letters and digits of the name (up to 8), the
  color (up to 3), and the size. A part with no ASCII characters, such as an Arabic color,
  becomes its position number. Repeats within the product get a `-2`, `-3` suffix.
- **Taken SKUs.** A clash with an existing SKU is found by the server. It answers 409 with
  `fields: { 'variants.N.sku': 'taken' }`, from the unique violation of `product_variants_store_id_sku_key`.
  The P2002 error does not say which row clashed, so N comes from one `SELECT` of the submitted
  SKUs that already exist.

**Rationale**: suggesting in the browser costs no round trip. Uniqueness is decided only by the
database.

## R9. Size and color comparison

**Decision**:

- **Storage.** Size and color are stored trimmed, as typed. An empty value is `NULL`.
- **Uniqueness.** Unique expression index `product_variants_pair_uq` on
  `(store_id, product_id, lower(coalesce(size, '')), lower(coalesce(color, '')))`, so `Black`
  and `black` are the same pair in one product (FR-007).
- **Photo color.** A photo's color must equal, compared without case, the color of one of the
  product's variants (US4 scenario 2). It is stored with the variant's spelling.
- **Frozen after use.** Size and color cannot change once the variant has a stock movement or
  an order line (FR-010). The pure rule `checkVariantChange` in `catalog/variant-rules.ts`
  applies this, and the service checks it in the transaction after locking the variant row. A
  trigger was not used: an order line or movement arriving in the same millisecond as a size
  edit is not a pilot risk, and order lines keep snapshots anyway.

**Rationale**: the edge case "`Black` and `black `" (spec) needs a database guarantee because
two employees can add variants at once. The freeze needs only a rule.

## R10. Money in JSON

**Decision**: prices travel as strings with two decimals (`"120.00"`), in requests and
responses.

- The shared `moneySchema` accepts `"120"`, `"120.5"`, or `"120.50"`. It refuses a negative value,
  more than two decimals, or more than 10 integer digits, which matches `numeric(12,2)`. It
  normalizes to two decimals.
- Prisma `Decimal` is converted with `toFixed(2)` on the way out.

**Rationale**: E-10 makes money `numeric(12,2)`. A JSON number would lose precision and invite
the UI to do arithmetic, which constitution I forbids.

## R11. A second permission inside one request

**Decision**: product creation (`catalog.manage` on the route) may carry opening quantities,
which need `inventory.receive` (FR-021). The service checks `hasPermission(member,
'inventory.receive')` before the transaction when any quantity is present. Without it, the
service writes a denial row and answers 403 `permission_denied` with `{ permission:
'inventory.receive' }`, and nothing is created.

The denial write moves out of `PermissionGuard` into `PermissionDenialService` in `common/auth`,
used by the guard and by services. It works as it does today: its own committed transaction, and
a failure is logged without changing the answer.

**Rationale**: FR-029 requires every refusal in the log. One write path keeps the guard and the
service consistent.

**Alternative rejected**: two endpoints, one for the product and one for opening quantities. The
spec asks for one form, all at once or not at all (US2 scenario 3).

## R12. Module boundaries

**Decision**: two backend modules.

- **`catalog`**: categories, products, variants, and photos. Its service creates products and,
  for opening quantities, calls `InventoryService.recordOpenings(tx, member, lines)` with its own
  transaction client.
- **`inventory`**: opening balances, receipts, adjustments, balances, and movement history. It
  exports `InventoryService`.

The frontend keeps one feature, `features/admin/products`, for the catalog and stock screens. A
feature may not import from another feature (`apps/frontend/AGENTS.md`), and the stock panel sits
on the product page.

**Rationale**:

- plan.md §18 and `apps/backend/AGENTS.md` name `catalog` and `inventory` as separate business
  areas.
- Week 7 reservations and week 10 handover belong to `inventory`, so it needs its own home now.
- Passing `tx` is the one way to share a transaction across modules without reaching into the
  other module's tables.

## R13. Lists, search, and pages

**Decision**:

- **Endpoint and filters.** `GET /api/admin/products?q=&categoryId=&status=&page=` returns 20
  per page, newest first. `q` matches the product name or any variant SKU with `ILIKE`, and
  escapes `%` and `_`.
- **Row contents.** Each row carries: the first photo (general first, then by sort order), name,
  price range, variant count, status, and total available.
- **Receipt form search.** `GET /api/admin/variants?q=` returns up to 20 variants matching SKU
  or product name, for the receipt form.

**Rationale**: under 300 SKUs, a sequential scan inside one store's rows is instant. A trigram
index can come with the storefront search in week 4 if it is needed.

## R14. What "for sale" means

**Decision**: `isForSale(product, variant) = product.status === 'Published' && variant.status
=== 'Published'`, in `packages/shared`. Category status does not affect it, because a hidden
category only drops out of the storefront's category list (US5). Week 4's storefront query uses
the same rule. Archiving never touches stock (FR-011).

**Rationale**: one definition, shared, instead of three copies in the admin, the storefront, and
week 5's checkout.

## R15. Deleting

**Decision**:

- **Category.** Deleted only when it has no products. The week-1 `RESTRICT` foreign key refuses
  otherwise, and the API maps that to 409 `category_in_use`.
- **Variant.** Deleted only when no movement, reservation, or order line refers to it. The
  service checks first and answers 409 `variant_has_history`. The week-1 `RESTRICT` keys are the
  backstop. Its inventory row is deleted in the same transaction, which is allowed: it has no
  history and is at 0.
- **Product.** Deleted only when every variant can be deleted. Its photo rows go in the same
  transaction, and their files after commit (R2).

**Rationale**: plan.md §9 rule 12 and FR-012. Week 1 already granted DELETE on exactly these
tables.
