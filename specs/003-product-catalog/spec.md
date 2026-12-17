# Feature Specification: Product Catalog, Opening Balance, and Goods Receipt

**Feature Branch**: `003-product-catalog`

**Created**: 2026-12-17

**Status**: Draft

**Input**: User description: "Week 3 of plan.md §18: Category, product, variant, color image, opening balance, and goods receipt. Output: product management — a merchant manages categories, products with size/color variants and SKUs, images per color, sets opening stock for each variant, and records goods receipts that raise physical quantity through append-only stock movements."

**Source of truth**: plan.md §5.1–5.2, §9 (inventory, rules 10–12), §10 (`catalog.manage`, `inventory.receive`, `inventory.adjust`), §12.3 (what the storefront will need), §13.3 (products), §14 (category, product, variant, image, inventory, warehouse, stock movement), §15 (BR-06, BR-10, BR-11), §17 (scenario 12), §18 week 3 and the first milestone, §19 (bad opening stock), §24 (E-01, E-03, E-05).

## Clarifications

### Session 2026-12-17

- Q: If a color of a published product has no photo, what happens? → A: The product is still published. The admin flags the missing color, and the storefront shows a general photo of the product or a placeholder.
- Q: Is the authorized adjustment with a reason (`inventory.adjust`) built this week? → A: Yes, this week, so a wrong opening count can be corrected before go-live (plan.md §19).
- Q: How many SKUs does the pilot store carry? → A: Fewer than 300. Entry is by hand through the size and color form. No CSV import (plan.md §5.2).
- Q: Can photos be added in the new-product form, with everything else? → A: Yes (owner's request during implementation). The form takes the photos with their colors and order, and uploads them right after the product is saved. A photo that fails does not undo the product: the product page names it next to the photo uploader. Photos can still be added, recolored, and reordered on the product page.

## User Scenarios & Testing *(mandatory)*

This week's users are the store owner and the employees the owner trusts with the catalog and
the stock count. Before the pilot opens, they enter every product the store sells, with its
sizes, colors, photos, and the stock on the shelf. After that, they record each delivery from
a supplier. Week 4 shows this catalog on the storefront, and week 7 reserves against this stock,
so both depend on it being right.

### User Story 1 - Staff create a product with its sizes, colors, and SKUs (Priority: P1)

An employee with the catalog permission creates a product: name, description, category, and a
base price. They list the sizes and the colors the product comes in, and the product gets one
variant for each size and color pair they keep. Each variant has a SKU unique inside the store,
can carry its own price instead of the base price, and can be archived on its own. A product
with no sizes or no colors is still allowed: it has one variant, or one per color, or one per
size.

**Why this priority**: The variant is what a customer orders and what stock is counted against.
Nothing in weeks 4–10 works without it.

**Independent Test**: Create a T-shirt in sizes S, M, L and colors black and white, drop the
white L, give the black L its own price, save, and confirm five variants exist with unique SKUs
and the right prices.

**Acceptance Scenarios**:

1. **Given** an employee with `catalog.manage`, **When** they create a product with sizes S, M, L and colors black and white, **Then** six variants are proposed, each with a suggested SKU they can change before saving.
2. **Given** the proposed variants, **When** the employee removes one pair and saves, **Then** exactly the kept pairs are created, together with the product, all at once or not at all.
3. **Given** a variant with no own price, **When** its price is read, **Then** it is the product's base price. **Given** a variant with its own price, **Then** that price is used instead.
4. **Given** a SKU already used by any variant in this store, archived or not, **When** another variant is saved with it, **Then** it is refused and the form shows which SKU is taken.
5. **Given** a SKU used in another store, **When** it is used in this store, **Then** it is accepted.
6. **Given** a product, **When** the employee adds a new size or color later, **Then** the new variants are created next to the existing ones, which keep their SKUs, stock, and history.
7. **Given** two variants of one product with the same size and color, **When** they are saved, **Then** it is refused.
8. **Given** an employee without `catalog.manage`, **When** they try to create or change a product, **Then** they are refused and the denial is logged.

---

### User Story 2 - Staff set the opening stock of each variant (Priority: P1)

Before the store goes live, an employee with the receiving permission counts the shelf and enters
the quantity of each variant. Each entry adds to the physical quantity and writes an `Opening`
stock movement with the person, the time, and the reason. The stock screen shows physical,
reserved, and available quantities per variant, and the movement history behind them.

**Why this priority**: The first milestone (plan.md §18) is a product with variants and stock.
Wrong opening stock causes false shortages from the first day (plan.md §19).

**Independent Test**: Enter an opening quantity of 10 for one variant and 0 for another, and
confirm the first shows physical 10, reserved 0, available 10 with one `Opening` movement, and
the second shows zero with no movement.

**Acceptance Scenarios**:

1. **Given** a new variant with no stock movements, **When** an employee with `inventory.receive` enters an opening quantity of 10, **Then** physical quantity becomes 10, reserved stays 0, available is 10, and one `Opening` movement records 10, the person, and the time.
2. **Given** a variant that already has an opening balance or any other stock movement, **When** someone enters an opening balance for it, **Then** it is refused and they are pointed to a goods receipt or an adjustment.
3. **Given** the new-product form, **When** the person creating it also holds `inventory.receive`, **Then** they can enter each variant's opening quantity in the same form, and the product, its variants, and their opening movements are saved together. **When** they lack it, **Then** the quantity fields are not offered.
4. **Given** an opening quantity that is negative or not a whole number, **When** it is submitted, **Then** it is refused before anything is saved.
5. **Given** a variant, **When** its stock is viewed, **Then** physical, reserved, and available quantities are shown with every movement: type, signed quantity, reason, reference, person, and time.

---

### User Story 3 - Staff record goods received from a supplier (Priority: P1)

When a delivery arrives, an employee with the receiving permission records one goods receipt:
the variants that arrived, the quantity of each, and an optional note such as the supplier's
name or invoice number. Every line raises that variant's physical quantity and writes a
`Receipt` movement pointing to the receipt, so the delivery can be seen as one event later.

**Why this priority**: After the opening count, receipts are the only way stock rises in the
pilot. Without them stock runs out on paper while the shelf is full.

**Independent Test**: Record a receipt of 5 black M and 3 white S with the note "Supplier A
#118", and confirm both physical quantities rose and both movements point to the same receipt.

**Acceptance Scenarios**:

1. **Given** an employee with `inventory.receive`, **When** they record a receipt of 5 black M and 3 white S, **Then** both physical quantities rise by exactly those amounts and reserved quantities are unchanged.
2. **Given** that receipt, **When** the movements are read, **Then** there are two `Receipt` movements with the same receipt reference, the note, the person, and the time.
3. **Given** a receipt in which one line is invalid (zero, negative, a variant of another store, an unknown variant), **When** it is submitted, **Then** nothing of it is saved.
4. **Given** two receipts for the same variant recorded at the same moment, **When** both finish, **Then** physical quantity has risen by the sum of both, with nothing lost.
5. **Given** an archived variant, **When** goods arrive for it, **Then** the receipt is accepted (stock on the shelf is real, whether or not it is sold).
6. **Given** an employee without `inventory.receive`, **When** they try to record a receipt or an opening balance, **Then** they are refused and the denial is logged.

---

### User Story 4 - Staff add photos per color (Priority: P2)

Staff upload photos to a product. Each photo either belongs to one of the product's colors or is
a general product photo. They set the order of the photos, and can remove a photo. The product
shows, for each color, whether it has at least one photo, because the storefront shows the
photo of the color the customer selects (plan.md §12.3).

**Why this priority**: Fashion buyers choose by color. The storefront arrives in week 4 and
needs photos to show. A product can be entered and stocked without photos, so this follows
stories 1–3.

**Independent Test**: Upload two photos for black, one for white, and one general photo, reorder
the black ones, remove the general one, and confirm each color has its photos in the chosen
order.

**Acceptance Scenarios**:

1. **Given** a product with colors black and white, **When** an employee uploads a photo and tags it black, **Then** it is stored as a black photo of that product.
2. **Given** a photo tag, **When** it names a color the product does not have, **Then** it is refused.
3. **Given** several photos of one color, **When** the employee changes their order, **Then** the new order is kept.
4. **Given** a file that is not an image, or larger than the allowed size, **When** it is uploaded, **Then** it is refused with the reason, and nothing is stored.
5. **Given** a product where white has no photo, **When** the product is viewed in the admin, **Then** it is flagged as missing a photo for white.
6. **Given** a photo of store A, **When** a member of store B asks for it to be attached, moved, or removed through the admin, **Then** it is refused.
7. **Given** a published product where white has no photo, **When** it is saved or published, **Then** it is accepted; the admin keeps flagging white, and the storefront will show a general photo of the product, or a placeholder when it has none.

---

### User Story 5 - Staff organize categories (Priority: P2)

Staff create, rename, reorder, and hide categories. A category is flat (no sub-categories). A
product belongs to at most one category. A hidden category is not offered on the storefront,
and its products are still reachable by search and direct link.

**Why this priority**: The storefront filters by category (plan.md §12.3), but a product works
without one, so categories can follow the product itself.

**Independent Test**: Create "Shirts" and "Pants", reorder them, assign a product to "Shirts",
hide "Pants", and confirm the order and statuses.

**Acceptance Scenarios**:

1. **Given** an employee with `catalog.manage`, **When** they create a category with a name, **Then** it is active and placed last in the order.
2. **Given** several categories, **When** the employee moves one, **Then** the display order changes and is kept.
3. **Given** a category, **When** it is hidden, **Then** its products keep their category and their own status.
4. **Given** a category with products, **When** someone tries to delete it, **Then** it is refused; they can hide it or move its products first. A category with no products can be deleted.
5. **Given** a category name already used in the store, whatever that category's status, **When** a second category with the same name is saved, **Then** it is refused.

---

### User Story 6 - Staff edit, archive, and restore products and variants (Priority: P2)

Staff change a product's name, description, category, and base price, and a variant's SKU and
own price. They archive a product or a single variant to stop selling it and restore it later.
Archived products and variants keep their stock, movements, and any order history. A product or
variant is deleted only when nothing refers to it.

**Why this priority**: Prices and ranges change during the pilot. Archiving instead of deleting
is what keeps the audit trail intact (plan.md §9 rule 12, BR-10).

**Independent Test**: Change a variant's price and SKU, archive it, confirm it is marked not for
sale with its stock unchanged, restore it, and try to delete a variant that has a stock movement.

**Acceptance Scenarios**:

1. **Given** a product, **When** its base price changes, **Then** every variant without its own price follows it.
2. **Given** a variant, **When** it is archived, **Then** it is marked not for sale, its stock and movements are unchanged, and it is still listed in the admin as archived.
3. **Given** a product, **When** it is archived, **Then** none of its variants is for sale, whatever their own status, and restoring the product returns each variant to its own status.
4. **Given** a variant with any stock movement, reservation, or order line, **When** someone tries to delete it, **Then** it is refused and archiving is offered. **Given** a variant with none, **Then** it can be deleted.
5. **Given** a variant with stock movements or order lines, **When** someone tries to change its size or color, **Then** it is refused; the way forward is to archive it and add a new variant.
6. **Given** a product list, **When** staff search by name or SKU or filter by category and status, **Then** matching products are shown, page by page.

---

### User Story 7 - Staff correct stock with an authorized adjustment (Priority: P2)

An employee with the adjustment permission corrects a variant's physical quantity up or down,
for example after a mistyped opening count or a recount before go-live. They enter the change and
a reason. The adjustment writes an `Adjustment` movement next to the original entry, which stays
as it was. An adjustment that would leave fewer units on the shelf than are reserved is refused.

**Why this priority**: Movements are never edited, so the adjustment is the only way to fix a
wrong count (plan.md §19). It is small, and the pilot must not start with stock it cannot correct.

**Independent Test**: Enter an opening balance of 12 instead of 2, adjust by −10 with the reason
"typo in opening count", and confirm physical is 2 with both movements in the history.

**Acceptance Scenarios**:

1. **Given** a variant with physical 12, **When** an employee with `inventory.adjust` adjusts by −10 with a reason, **Then** physical becomes 2, reserved is unchanged, and one `Adjustment` movement of −10 records the reason, the person, and the time.
2. **Given** an adjustment without a reason, or of zero, **When** it is submitted, **Then** it is refused.
3. **Given** a variant with physical 5 and reserved 4, **When** someone adjusts by −2, **Then** it is refused, because physical would fall below reserved, and nothing changes.
4. **Given** an employee with `inventory.receive` but not `inventory.adjust`, **When** they try to adjust, **Then** they are refused and the denial is logged.

---

### Edge Cases

- A price of 0 is accepted (a gift item); a negative price, or one with more than two decimals, is refused. Prices are in the store's currency, `EGP`.
- A SKU differing only in letter case or surrounding spaces (`TS-BLK-M` and ` ts-blk-m`) is the same SKU: stored trimmed and uppercase, so it cannot be duplicated by accident.
- A size or color typed with different case or spaces (`Black`, `black `) is the same value within one product.
- A product with no sizes and no colors has exactly one variant.
- Two employees save a variant with the same new SKU at the same moment: exactly one succeeds; the other sees "taken".
- Two employees enter an opening balance for the same variant at the same moment: exactly one is accepted.
- An opening balance of 0 writes no movement (a movement is never zero); the variant can still get its opening balance later.
- A goods receipt listing the same variant twice: refused with the reason, and nothing is saved, so no quantity is ever applied twice by mistake.
- A very large quantity (more than 100,000 units in one line) is refused as a likely typo.
- A product whose category is later deleted: not possible, since a category with products cannot be deleted.
- A photo upload interrupted halfway: no broken photo is left on the product.
- An employee who loses `catalog.manage` or `inventory.receive` while a form is open: the save is refused and logged.
- A variant of store B named in a receipt by a member of store A: refused, and nothing of the receipt is saved.

## Requirements *(mandatory)*

### Functional Requirements

**Categories**

- **FR-001**: Staff with `catalog.manage` MUST be able to create, rename, describe, reorder, hide, and show categories. Categories are flat.
- **FR-002**: A category name MUST be unique among the store's categories, compared without letter case and surrounding spaces.
- **FR-003**: A category with products MUST NOT be deleted. A category without products MAY be deleted.

**Products and variants**

- **FR-004**: Staff with `catalog.manage` MUST be able to create a product with a name, an optional description, an optional category, and a base price, together with its variants, all at once or not at all.
- **FR-005**: The product form MUST let staff list sizes and colors, propose one variant per size and color pair, and let them remove pairs before saving. A product without sizes, colors, or both MUST still be possible.
- **FR-006**: Each variant MUST have a SKU unique inside the store across all its variants, archived included. The SKU is stored trimmed and uppercase. A SKU MUST be suggested from the product and the pair, and staff MAY change it.
- **FR-007**: Within one product, no two variants MAY have the same size and color, compared without letter case and surrounding spaces.
- **FR-008**: A variant's price MUST be its own price when set, otherwise the product's base price. Prices MUST be zero or more, with at most two decimals, in the store's currency.
- **FR-009**: Staff MUST be able to add sizes, colors, or single variants to an existing product, and to edit a product's name, description, category, and base price, and a variant's SKU and own price.
- **FR-010**: A variant's size and color MUST NOT change once it has a stock movement or an order line.
- **FR-011**: Staff MUST be able to archive and restore a product and a variant. An archived product makes all its variants not for sale; restoring it returns each variant to its own status. Archiving MUST NOT change stock or history.
- **FR-012**: A product or variant MUST NOT be deleted while any stock movement, reservation, or order line refers to it (plan.md §9 rule 12). Otherwise it MAY be deleted.
- **FR-013**: Each new variant MUST start with a stock record in the store's default warehouse, at physical 0 and reserved 0.
- **FR-014**: The admin MUST list products with search by name or SKU, filters by category and status, and pagination. Each row shows the product's photo, name, price, variant count, status, and total available quantity.

**Photos**

- **FR-015**: Staff with `catalog.manage` MUST be able to upload photos to a product, tag each with one of the product's colors or leave it general, reorder them, and remove them. This MUST be possible both in the new-product form and on the product page.
- **FR-016**: Only image files (JPEG, PNG, or WebP) up to 5 MB MUST be accepted, and at most 20 photos per product.
- **FR-017**: The admin MUST flag each product color that has no photo.
- **FR-018**: A photo MUST belong to one store, MUST be attachable only to that store's products, and its stored location MUST be separated by store (BR-11). Photos are publicly viewable, since the storefront shows them.
- **FR-019**: A missing photo MUST NOT block saving or publishing a product. A color without a photo is shown with a general photo of the product, or a placeholder when it has none.

**Stock**

- **FR-020**: Staff with `inventory.receive` MUST be able to enter an opening balance for a variant that has no stock movement yet. It raises physical quantity and writes one `Opening` movement. A variant MUST receive at most one opening balance.
- **FR-021**: The product creation form MUST offer opening quantities per variant to a person who also holds `inventory.receive`, saved together with the product. To a person without it, the fields MUST NOT be offered and the server MUST refuse them.
- **FR-022**: Staff with `inventory.receive` MUST be able to record a goods receipt with one or more lines (variant and positive whole quantity) and an optional note. Each line raises that variant's physical quantity and writes one `Receipt` movement that references the receipt. The whole receipt MUST be saved at once or not at all.
- **FR-023**: Opening balances and receipts MUST NOT change reserved quantity. Concurrent receipts for one variant MUST all be counted.
- **FR-024**: Every stock movement MUST record its type, signed quantity, reason, reference, person, and time, and MUST NOT be changed or deleted afterward (BR-10).
- **FR-025**: The admin MUST show, per variant, physical, reserved, and available quantity (physical minus reserved), and its movement history, newest first.
- **FR-026**: A stock quantity in one entry MUST be a whole number from 1 to 100,000 (an opening balance may also be 0, which writes nothing).
- **FR-027**: Staff with `inventory.adjust` MUST be able to record an adjustment on a variant: a signed whole quantity (not zero) and a required reason. It changes physical quantity only and writes one `Adjustment` movement. It MUST be refused when physical quantity would fall below reserved quantity or below zero (plan.md §9 rule 11). A wrong opening balance or receipt is corrected this way, never by changing its movement.

**Isolation and permissions**

- **FR-028**: Every catalog and stock request MUST act only inside the caller's store. An identifier of another store's category, product, variant, photo, or receipt MUST be refused or reported as not found.
- **FR-029**: Catalog changes MUST require `catalog.manage`; opening balances and receipts MUST require `inventory.receive`; adjustments MUST require `inventory.adjust`. Reading the catalog and stock in the admin MUST require an active membership only. A refusal MUST be written to the permission denial log.

**Interface**

- **FR-030**: The category, product, photo, stock, and receipt screens MUST show loading, empty, and error states, and work in Arabic (right to left) and English (left to right).
- **FR-031**: Form input MUST be checked on the screen and again on the server with the same rules. Prices, quantities, and availability shown MUST come from the server.

**Bulk entry**

- **FR-032**: The catalog MUST be entered by hand through the product form with its size and color pairs. The pilot store carries fewer than 300 SKUs, so CSV import stays out (plan.md §5.2).

**Tests**

- **FR-033**: Scenario 12 MUST be extended to the catalog and stock records, as database tests under the application's role and as request tests with a known foreign identifier.
- **FR-034**: Opening balance, receipt, concurrent receipts, the single opening balance per variant, an adjustment, the refusal of an adjustment below reserved quantity, the unique SKU, and the refusal to delete a variant with history MUST each have a passing test against a real database.

**Out of scope this week** (arrive with their week in plan.md §18, or after the pilot)

- The storefront catalog, product page, and color-follows-photo display (week 4).
- The low-stock indicator and counters (week 11). Reservation and its effect on available quantity (week 7).
- Multi-warehouse screens, named suppliers or purchase orders, cost prices, and stock valuation (plan.md §5.2; not in §14).
- Sub-categories, product tags, collections, and translations of product text into a second language.
- Physical decrease of stock at courier handover (week 10), and return-after-inspection entries (week 10).
- CSV import (plan.md §5.2; fewer than 300 SKUs).

### Key Entities *(include if feature involves data)*

All exist since week 1 (plan.md §14, `specs/001-data-model/data-model.md`, decision E-01). This week fills them.

- **Category**: a flat group of products in a store, with a name, description, `Active` or `Hidden`, and a display order.
- **Product**: what the customer sees as one item: name, description, optional category, base price, `Published` or `Archived`.
- **Product variant**: one size and color pair of a product, with a store-unique SKU, an optional own price, and its own `Published` or `Archived` status. The unit of ordering and of stock.
- **Product photo**: an image of a product, optionally tagged with one of its colors, with a display order.
- **Stock record**: per variant, in the store's one default warehouse: physical and reserved quantity. Available is derived.
- **Stock movement**: an append-only entry of type `Opening`, `Receipt`, or `Adjustment` this week, with a signed quantity, reason, reference, person, and time.
- **Goods receipt**: one delivery from a supplier, with an optional note and one or more lines. Represented by the `Receipt` movements that share its reference.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A staff member enters a product with 3 sizes, 2 colors, opening stock, and one photo per color in under 5 minutes.
- **SC-002**: A goods receipt of 10 lines is recorded in under 2 minutes.
- **SC-003**: For every variant, physical quantity equals the sum of its stock movements, in 100% of checks after the week's tests.
- **SC-004**: In 20 simultaneous receipts of 1 unit for the same variant, physical quantity rises by exactly 20.
- **SC-005**: In 20 simultaneous opening balances for the same variant, exactly one is accepted.
- **SC-005a**: A wrong opening count is corrected by one adjustment in under 1 minute, and both entries stay visible in the variant's history.
- **SC-006**: 100% of cross-store attempts on categories, products, variants, photos, and stock are refused, through the admin and directly against the stored data under the application's role.
- **SC-007**: Every screen added this week renders correctly in Arabic right-to-left and English left-to-right.
- **SC-008**: The first milestone's admin half is reached: a product with variants and stock exists in a store created through the week-2 screens, with available quantity equal to physical minus reserved.

## Assumptions

- Size and color are free text the merchant types (for example `M`, `42`, `أسود`). There is no store-wide list of sizes or colors and no color swatch this week.
- Product text (name, description, category name) is entered once, in whatever language the merchant uses; the storefront language switch changes the interface, not product text.
- Suggested SKU pattern: an uppercase short form of the product name, then the color, then the size (for example `TSHIRT-BLK-M`), made unique with a number if needed. Staff can overwrite it.
- A new product starts `Published`, as the week-1 default does; it is not for sale on the storefront until week 4 exists, and only when both the product and its variant are published. A hidden category does not affect this: it only drops out of the storefront's category list (research.md R14).
- The goods receipt has no table of its own: its lines are `Receipt` movements sharing one reference and the note as reason. A receipt cannot be edited or deleted after saving, like every movement.
- An adjustment this week is the general one in plan.md §9. The `ReturnInspection` type and the discrepancy resolution that adjusts stock arrive with their weeks (9 and 10).
- The reason recorded on an `Opening` movement is "Opening balance"; on a `Receipt` movement it is the note, or "Goods receipt" when the note is empty.
- Photo files are stored by a storage service chosen in planning, outside the database; the database keeps the photo's address.
- Week-1 constraints already guard stock (`physical ≥ reserved ≥ 0`), the store-unique SKU, same-store links, and the append-only movements; this week relies on them and adds the behavior.
