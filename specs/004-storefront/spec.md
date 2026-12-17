# Feature Specification: Storefront Browsing

**Feature Branch**: `004-storefront`

**Created**: 2026-12-17

**Status**: Draft

**Input**: User description: "Week 4 of plan.md §18: the customer storefront with branded browsing. A customer opens a store at {slug}.orderflow.com in production or /s/{slug} in local development (plan.md §11.3) and sees the store's identity (name, logo, colors), its visible categories and active products, each product's variants by size and color with the color photos, the price, and the available quantity computed on the server as physical minus reserved. Arabic RTL by default and English LTR, with no hardcoded direction; customer-facing errors in Arabic. Public API under /api/public, store resolved from the slug, no login, every read scoped to that store. No cart, checkout, or order creation this week (week 5). Closes the first milestone in plan.md §18."

**Source of truth**: plan.md §5.1 (storefront, catalog, balances), §9 (rules 1–2 and 12), §11.3 (URL), §12.1–12.3 (identity, home, listing and details), §14 (store, category, product, variant, image, inventory), §15 (BR-11), §17 (scenario 12), §18 week 4 and the first milestone, §21 (Definition of Done item 8), §24. Earlier weeks: `specs/002-store-onboarding` (FR-024 to FR-026, the address), `specs/003-product-catalog` (what is for sale, photos per color, research.md R14).

## Clarifications

### Session 2026-12-17

- Q: How is the stock of an in-stock size and color pair shown to the customer? → A: As "in stock" ("متوفر"), or as "only N left" ("آخر N قطع") when available stock is at or below the store's low-stock threshold (default 3, plan.md §9). The exact number above the threshold is neither shown nor sent, so competitors cannot read the store's stock.
- Q: Where does a sold-out product appear in the grid? → A: After every product with stock. Products with stock come first, newest first, then sold-out products, newest first. This applies to the full grid, a category, and search results.
- Q: What stock information shows on a product card in the grid? → A: Only a sold-out mark, on a product with no stock in any pair. A product with stock shows no stock label in the grid; per-pair stock is on the product page, since sizes can differ.
- Q: Does the storefront show a way to contact the store this week? → A: No. Contact details, the description, and the policy text wait for the week-11 store settings. Customers already reach the store through the WhatsApp or Instagram link that brought them.
- Q: Does a storefront or product link shared on WhatsApp or Instagram show a preview card with the store's name and the product's photo? → A: Not this week. Links show the generic site preview. Per-store and per-product previews need the server to answer link-preview bots, and are deferred until checkout exists.

## User Scenarios & Testing *(mandatory)*

This week's user is the customer. They find the store through a link the merchant shares on
WhatsApp, Instagram, or Facebook, nearly always on a phone. They do not sign in. They look at
what the store sells, pick a size and a color, and check that it is in stock. Ordering starts in
week 5, so this week ends at the product page.

The merchant is the second user. The storefront has to look like their store, and has to show
the catalog and the stock that staff entered in week 3, without any extra step.

### User Story 1 - A customer opens the store and sees its products (Priority: P1)

A customer opens the store's address. The page carries the store's name, logo, and color, and
shows the store's products in a grid: a photo, the name, the price, and whether it is in stock.
The grid is split into pages. The store's categories appear as navigation.

**Why this priority**: This is the first milestone's customer half (plan.md §18). Every later
customer flow, cart and checkout and tracking, starts from this page.

**Independent Test**: In a store with three products for sale, one archived product, and one
product whose only variant is archived, open the store's address. Only the three products appear,
with the store's name, logo, and color.

**Acceptance Scenarios**:

1. **Given** an active store `runx` with a logo and a color, **When** a customer opens `runx.orderflow.com` (or `/s/runx` locally), **Then** the page shows the store's name, its logo, and its color, and the products for sale in a grid.
2. **Given** a store with no logo or no color, **When** its storefront opens, **Then** the first letter of the store's name stands in for the logo and the default color is used.
3. **Given** a product that is published with at least one published variant, **When** the grid loads, **Then** the product appears with its first photo, its name, and its price, with no stock label while any pair has stock.
4. **Given** an archived product, or a published product whose variants are all archived, **When** the grid loads, **Then** it does not appear.
5. **Given** a product whose for-sale variants have different prices, **When** it appears in the grid, **Then** it shows the lowest of those prices, marked as a starting price ("يبدأ من").
6. **Given** a product whose for-sale variants all have zero available stock, **When** it appears in the grid, **Then** it is marked sold out ("نفدت الكمية"), listed after every product with stock, and still opens.
7. **Given** a store with more products than fit on one page, **When** the customer moves to the next page, **Then** the next products appear, and the page number is in the address so the link can be shared.
8. **Given** a store with no product for sale yet, **When** its storefront opens, **Then** the page shows the store's identity and a message that products are coming soon, not an error.

---

### User Story 2 - A customer chooses a size and a color on the product page (Priority: P1)

The customer opens a product. They see its photos, name, description, and price, the sizes and
the colors it comes in, and whether each size and color pair is in stock. When they pick a color,
the photos change to that color's photos. A pair that is out of stock is shown as out of stock.

**Why this priority**: Fashion customers choose by size and color, and ask the moderator on
WhatsApp when the page does not answer. Showing true availability per pair is the point of the
week (plan.md §12.3).

**Independent Test**: For a product with sizes S and M and colors black and white, where black M
has 2 available, white S has 0, and the others have stock, open the product page, pick each pair,
and check its price, availability, and photos.

**Acceptance Scenarios**:

1. **Given** a product for sale, **When** the customer opens it, **Then** the page shows its photos, name, description, the sizes and colors of its for-sale variants, and the price.
2. **Given** a pair with its own price, **When** the customer picks it, **Then** the price shown is that pair's price; otherwise it is the product's base price.
3. **Given** a pair with zero available stock, **When** the page shows it, **Then** it is marked out of stock and cannot be chosen as the selection for ordering.
4. **Given** a size and color combination that has no variant, or whose variant is archived, **When** the page shows the choices, **Then** that combination is not offered.
5. **Given** a color with its own photos, **When** the customer picks that color, **Then** the photos shown are that color's photos.
6. **Given** a color with no photo of its own, **When** the customer picks it, **Then** the product's general photos are shown, or a placeholder when it has none (`specs/003-product-catalog` clarification).
7. **Given** a product with no size, or no color, **When** its page opens, **Then** only the choice that exists is shown, and a product with one variant needs no choice at all.
8. **Given** a pair with available stock, **When** the page shows it, **Then** it is shown as in stock ("متوفر"); when its available stock is at or below the store's low-stock threshold (default 3), it shows "only N left" ("آخر N قطع") instead.
9. **Given** the product page address, **When** it is shared and opened on another phone, **Then** the same product opens in the same store.

---

### User Story 3 - A customer narrows the grid by category or by search (Priority: P2)

The customer taps a category to see only its products, or types a word to find a product by name.
Both work with the page numbers, and both can be cleared.

**Why this priority**: The pilot store carries fewer than 300 SKUs. A customer can scroll that,
but a category and a search keep them from asking on WhatsApp where an item is (plan.md §12.2–12.3).

**Independent Test**: In a store with categories "قمصان" and "بناطيل" and a hidden category
"تخفيضات", filter by each visible category, search for part of a product name in Arabic and in
English, and clear both.

**Acceptance Scenarios**:

1. **Given** active categories with at least one product for sale, **When** the storefront opens, **Then** they are listed in the store's display order; a hidden category and an empty category are not listed.
2. **Given** a category, **When** the customer picks it, **Then** only its products for sale appear, with their own page numbers.
3. **Given** a product in a hidden category, **When** the customer browses all products or searches, **Then** the product still appears; hiding a category only removes it from the list (`specs/003-product-catalog` research.md R14).
4. **Given** a search word, **When** the customer submits it, **Then** the products whose name contains it appear, ignoring upper and lower case and the common Arabic spelling variants (أ إ آ and ا, ة and ه, ى and ي).
5. **Given** a search with no match, **When** the results show, **Then** the page says so in the customer's language and offers to clear the search.
6. **Given** a category or a search in use, **When** the address is shared, **Then** it opens the same filtered list.

---

### User Story 4 - A customer reads the store in Arabic or in English (Priority: P1)

The storefront opens in the store's default language, Arabic unless the merchant chose English.
Arabic reads right to left and English left to right. The customer can switch language, and the
choice stays on that phone for that store.

**Why this priority**: The pilot's customers are Egyptian and read Arabic first. The Definition of
Done requires every storefront screen to be checked in both directions (plan.md §21 item 8).

**Independent Test**: Open the home page, a category, a search with no result, the product page,
and the not-found page in Arabic and in English, and check direction, text, prices, and layout.

**Acceptance Scenarios**:

1. **Given** a store whose default language is Arabic, **When** a new customer opens it, **Then** every interface text is Arabic, the page reads right to left, and prices are shown in Egyptian pounds.
2. **Given** the customer switches to English, **When** any page shows, **Then** the interface text is English and the page reads left to right; product names and descriptions stay as the merchant typed them.
3. **Given** a customer who chose English, **When** they come back to the same store on the same phone, **Then** it opens in English.
4. **Given** any error the customer sees, **When** the language is Arabic, **Then** the error is in Arabic.

---

### User Story 5 - A wrong address, a closed store, or another store's product is not found (Priority: P1)

A customer who follows a mistyped link, the link of a disabled store, or the address of a product
that is no longer for sale sees a clear "not found" page in their language. One store's address
never shows another store's product, even when the product's identifier is known.

**Why this priority**: Every store is reachable by any merchant who registers (plan.md §5.1).
The address picks the store but grants nothing (plan.md §11.3, scenario 12).

**Independent Test**: Open an unknown slug, a disabled store, an archived product, and store B's
product identifier under store A's address. Each shows not found, and none of them reveals
anything about store B.

**Acceptance Scenarios**:

1. **Given** an unknown slug or a disabled store, **When** a customer opens its address, **Then** a "store not found" page shows, the same for both.
2. **Given** an archived product, a product with no variant for sale, or an identifier that does not exist, **When** its page is opened, **Then** a "product not found" page shows, with a way back to the store's products.
3. **Given** a product of store B, **When** its identifier is requested under store A's address, **Then** the answer is "product not found", exactly as for an identifier that does not exist.
4. **Given** any storefront answer, **When** it is inspected, **Then** it carries nothing beyond what the pages show: no physical or reserved quantity, no cost, no staff, member, or customer data, and no data of another store.

---

### Edge Cases

- Stock changes while the customer looks at the page: the page shows availability as of its last load. A reload or returning to the page shows the current figure. Live updates are not part of this week.
- A product becomes archived, or its variant does, while the customer has its page open: the next load shows "product not found" or drops the pair.
- Available stock is never shown below zero, and an inventory row that is missing counts as zero available.
- A variant with available stock but a product with no published variant is not shown; a product is for sale only when both the product and the variant are published (`specs/003-product-catalog` assumptions).
- A store's color is too light or too dark for readable text on it: the storefront picks white or black text so the contrast stays readable.
- A very long product name or description in Arabic or English wraps without breaking the grid or the page.
- A page number past the last page shows the last page's empty state with a way back to page one, not an error.
- A search of only spaces is treated as no search. A search longer than 100 characters is cut to 100 (FR-015).
- A slug typed with capital letters opens the same store; the slug is matched in lower case (`specs/002-store-onboarding`).
- The storefront stays usable while the network is slow: each page shows a loading state, and a failed load shows a retry in the customer's language.

## Requirements *(mandatory)*

### Functional Requirements

**Store and address**

- **FR-001**: The storefront MUST resolve its store from `{slug}.orderflow.com`, and from `/s/{slug}` in local development, as week 2 does (`specs/002-store-onboarding` FR-024). Every read MUST be limited to that store.
- **FR-002**: An unknown slug and a disabled store MUST give the same "store not found" answer.
- **FR-003**: The slug MUST NOT grant anything. No storefront page requires or uses a sign-in; a staff session in the same browser MUST change nothing about what the storefront shows.

**Identity**

- **FR-004**: Every storefront page MUST show the store's name and logo, and use the store's color as its accent. A store with no logo MUST show the first letter of its name instead; a store with no color MUST use the default color.
- **FR-005**: Text placed on the store's color MUST stay readable, whatever color the merchant chose.

**What is for sale**

- **FR-006**: A variant MUST be shown only when the store is active, its product is `Published`, and the variant is `Published`. A product MUST be shown only when it has at least one such variant.
- **FR-007**: A category MUST be listed only when it is `Active` and has at least one product for sale, in the store's display order. Hiding a category MUST NOT hide its products from the full grid or from search.

**Prices and availability**

- **FR-008**: The price of a variant MUST be its own price when it has one, otherwise the product's base price, and MUST be decided by the server. Prices MUST be shown in Egyptian pounds, formatted for the customer's language.
- **FR-009**: The grid MUST show, for each product, the lowest price among its for-sale variants, marked as a starting price when its variants' prices differ.
- **FR-010**: Available stock of a variant MUST be computed by the server as physical minus reserved quantity in the store's default warehouse, never below zero (plan.md §9 rule 2). The storefront MUST NOT compute or store it as a source of truth.
- **FR-011**: A product MUST be shown as sold out when none of its for-sale variants has available stock. A sold-out product MUST still open, with every pair marked out of stock.
- **FR-012**: On the product page, each size and color pair MUST show whether it is in stock. A pair with no available stock MUST be marked out of stock and MUST NOT become the selection for ordering. A pair in stock MUST be shown as in stock, or as "only N left" when its available stock is at or below the store's low-stock threshold. The exact number MUST NOT be shown or sent when it is above the threshold.

**Grid, category, search, and pages**

- **FR-013**: The grid MUST show, for each product, its first general photo (or its first photo of any color, or a placeholder), its name, its price, and a sold-out mark when it is sold out. A product with stock MUST NOT carry a stock label or quantity in the grid.
- **FR-014**: The grid MUST be split into pages of 24 products. Products with available stock MUST come first, newest first, followed by sold-out products, newest first. The same order applies to a category and to search results.
- **FR-015**: The customer MUST be able to filter the grid by one category and to search product names. Search MUST ignore upper and lower case and the common Arabic spelling variants (أ إ آ and ا, ة and ه, ى and ي). A search longer than 100 characters MUST be cut to 100.
- **FR-016**: The page number, the category, and the search MUST be part of the address, so a shared link opens the same list.

**Product page**

- **FR-017**: The product page MUST show the product's photos, name, description, the sizes and colors of its for-sale variants, the price of the chosen pair, and its availability. Only combinations that exist as for-sale variants MUST be offered.
- **FR-018**: When the customer picks a color that has its own photos, the page MUST show that color's photos. When the color has none, it MUST show the product's general photos, or a placeholder when there are none.
- **FR-019**: Each product MUST have its own address under the store's address, which opens the same product when shared.

**Language and direction**

- **FR-020**: The storefront MUST open in the store's default language, Arabic unless the store chose English. The customer MUST be able to switch between Arabic and English, and the choice MUST be kept on that device for that store.
- **FR-021**: Arabic MUST read right to left and English left to right, with the direction set from the language and never fixed in a page. Product text MUST stay as the merchant typed it; only interface text changes.
- **FR-022**: Every error the customer sees MUST be in Arabic when the language is Arabic. Every page MUST have a loading state, an empty state where a list can be empty, and an error state with a retry.

**Isolation and privacy**

- **FR-023**: An identifier of another store's product, variant, or category MUST be answered exactly as an identifier that does not exist.
- **FR-024**: A storefront answer MUST carry only what the pages show. It MUST NOT carry physical or reserved quantity, an available quantity above the low-stock threshold, cost, stock movements, staff, members, customers, orders, or any data of another store.
- **FR-025**: The storefront MUST read the catalog under the same store isolation as the admin, so a fault in one query cannot return another store's rows (constitution II).

**Tests**

- **FR-026**: Scenario 12 MUST be extended to the storefront: a request under store A's address for store B's product, variant, or category MUST be refused as not found, in request tests with a known foreign identifier.
- **FR-027**: The rules for what is for sale (FR-006, FR-007), the price (FR-008, FR-009), and the availability (FR-010, FR-011) MUST each have a passing test against a real database, including a variant with reserved stock, where available equals physical minus reserved.
- **FR-028**: The first milestone MUST be covered end to end: a product with variants and stock created through the admin appears on the Arabic storefront with the store's identity and the right availability.

**Out of scope this week** (arrive with their week in plan.md §18, or after the pilot)

- Adding to a cart, the quantity choice, the cart, checkout, the shipping fee, and order creation (week 5).
- Order tracking for the customer (week 10).
- The promotional banner (plan.md §12.2 drops it first; not this week).
- Store settings screens: logo, color, description, contact details, and policy text (week 11, `specs/002-store-onboarding`). This week shows what the store already has.
- Live stock updates on an open page; a reload shows the current figure.
- Sorting other than newest first, filters other than one category, price ranges, and search in descriptions.
- Link preview cards per store or product in WhatsApp, Instagram, and Facebook; shared links show the generic site preview (Clarifications).
- Translations of product text, custom domains, and search-engine optimization beyond page titles (plan.md §5.2).

### Key Entities *(include if feature involves data)*

All exist since week 1 (plan.md §14, decision E-01) and were filled in weeks 2 and 3. This week only reads them.

- **Store**: the shop the address names. This week shows its name, logo, color, and default language, and only when it is active.
- **Category**: a flat group of products, `Active` or `Hidden`, with a display order. Listed when active and not empty.
- **Product**: name, description, optional category, base price, `Published` or `Archived`. Shown when published with at least one variant for sale.
- **Product variant**: one size and color pair with an optional own price and its own status. The unit the customer will order in week 5.
- **Product photo**: an image of a product, general or tagged with one of its colors, with a display order.
- **Stock record**: per variant, physical and reserved quantity in the store's default warehouse. The storefront sees only what is derived from it: in stock, only N left at or below the low-stock threshold, or out of stock.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The first milestone is reached: a product with variants and stock, entered through the week-3 screens, appears on the Arabic storefront with the store's identity, and its availability equals physical minus reserved for every pair.
- **SC-002**: On a mid-range phone over a "Fast 4G" connection, the store's first page of products is readable within 3 seconds of opening the link.
- **SC-003**: A customer finds a named product through search or a category, and sees whether their size and color is in stock, in under 30 seconds.
- **SC-004**: After staff record a goods receipt or an adjustment, the new availability appears on the storefront at the next page load, in 100% of checks.
- **SC-005**: 100% of storefront requests that name another store's product, variant, or category through store A's address answer "not found", and no storefront answer carries physical or reserved quantity, or an available quantity above the low-stock threshold.
- **SC-006**: Every storefront page renders correctly in Arabic right to left and English left to right, checked on a phone-width screen and a desktop-width screen.
- **SC-007**: No archived product, archived variant, or variant of an archived product appears anywhere on the storefront, in 100% of checks.

## Assumptions

- The merchant cannot change the logo, color, description, or contact details before week 11. Stores created in week 2 may have none of them, so the storefront must look right without them (FR-004). The description and contact details are not shown this week because the store has no field for them yet; no field is added before week 11 (Clarifications).
- The store's default language is Arabic for every store until the week-11 settings, because store creation does not ask for it (`specs/002-store-onboarding`). The storefront still honors `default_language` when it is set. The customer's own choice overrides it on their device.
- Product text is entered once in whatever language the merchant uses (`specs/003-product-catalog` assumptions); the storefront does not translate it.
- Prices are shown in Egyptian pounds (`EGP`), the store's currency in the pilot.
- "Newest first" uses the product's creation time, within the in-stock group and within the sold-out group. The merchant cannot reorder products this week.
- Availability is read at page load. Reservation arrives in week 7, so until then reserved quantity is zero for every variant and available equals physical; the rule is built and tested now with reserved stock set directly in the database.
- Photos are already publicly viewable (`specs/003-product-catalog` FR-018); the storefront shows them from where week 3 stored them.
- The storefront is one responsive site for phone and desktop, inside the existing application, and customers never download admin screens (`apps/frontend/AGENTS.md`).
- Customer-facing text lives with the storefront feature, in Arabic and English, like the admin's.
