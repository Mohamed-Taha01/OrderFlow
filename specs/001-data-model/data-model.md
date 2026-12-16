# Data Model: Data Model and Status Foundation

**Feature**: [spec.md](./spec.md) | **Research**: [research.md](./research.md) | **Source**: plan.md §14

## Conventions

- **Tables and columns**: Table names are snake_case plurals. Columns are snake_case in the
  database and camelCase in Prisma (`@map` / `@@map`).
- **Types and defaults**:
  - `id uuid` primary key with `DEFAULT gen_random_uuid()`.
  - Every time is a `timestamptz(3)`. `created_at` defaults to `now()`.
  - Money is `numeric(12,2)` and quantities are `integer`.
- **Store scope**: Every table below except `users` and `stores` has `store_id uuid NOT NULL`,
  `REFERENCES stores(id) ON DELETE RESTRICT`, and an index that starts with `store_id`.
- **Linkable parents**: A store-scoped table that other tables link to also has
  `UNIQUE (store_id, id)`.
- **Same-store links**: A link to another store-scoped table is a composite foreign key
  `(store_id, x_id) → x(store_id, id) ON DELETE RESTRICT`. It is written as **→ same-store**
  below.
- **Links to `users`**: A link to `users` is a plain foreign key, since users are global.
- **Enforcement column**: **Enforced by** says where a rule lives. *Prisma* means `schema.prisma`.
  *SQL* means the hand-written constraints migration. *Shared* means `packages/shared`.

## Enums

| Prisma enum → DB type | Values |
|---|---|
| `StoreStatus` → `store_status` | `Active`, `Disabled` |
| `MembershipStatus` → `membership_status` | `Active`, `Disabled` |
| `CategoryStatus` → `category_status` | `Active`, `Hidden` |
| `ProductStatus` → `product_status` | `Published`, `Archived` |
| `VariantStatus` → `variant_status` | `Published`, `Archived` |
| `StockMovementType` → `stock_movement_type` | `Opening`, `Receipt`, `Adjustment`, `ShipmentIssue`, `ReturnInspection` |
| `OrderSource` → `order_source` | `Storefront`, `WhatsApp`, `Instagram`, `Facebook`, `Phone`, `Other` |
| `OrderStatus` → `order_status` | `Draft`, `AwaitingConfirmation`, `Ready`, `InFulfillment`, `OutForDelivery`, `Delivered`, `Cancelled` |
| `PaymentMethod` → `payment_method` | `Cod`, `CodWithDeposit` |
| `DepositStatus` → `deposit_status` | `NotRequested`, `AwaitingTransfer`, `Received` |
| `DepositDisposition` → `deposit_disposition` | `ReturnedManually`, `Kept`, `MovedToNewOrder` |
| `CollectionStatus` → `collection_status` | `Pending`, `Collected`, `Failed` |
| `LineStatus` → `line_status` | `Open`, `Held`, `Shipped`, `Cancelled` |
| `ReservationStatus` → `reservation_status` | `Active`, `Released`, `Consumed` |
| `ContactResult` → `contact_result` | `Confirmed`, `Refused`, `NoAnswer`, `WrongNumber` |
| `PickingStatus` → `picking_status` | `Picked`, `Short` |
| `DiscrepancyStatus` → `discrepancy_status` | `Open`, `Resolved` |
| `DiscrepancyResolution` → `discrepancy_resolution` | `Adjusted`, `ReturnedToOpen`, `PartialShipment`, `LineCancelled` |
| `ShipmentStatus` → `shipment_status` | `HandedOver`, `Delivered`, `Failed` |
| `HistorySubject` → `history_subject` | `Order`, `Line`, `Shipment`, `Reservation` |

Store, category, picking, and discrepancy statuses are not named in plan.md §14. The values
above are the smallest sets that §5.1, §7.5, and §7.6 need. Discrepancy resolutions are the
four outcomes in §7.6 step 5.

## Tenant and people

### `users` (global)

| Column | Type | Rule |
|---|---|---|
| `id` | uuid | PK |
| `email` | text | UNIQUE, stored lowercase *(SQL CHECK `email = lower(email)`)* |
| `auth_ref` | text null | UNIQUE. Opaque id from the auth provider chosen in week 2 |
| `created_at` | timestamptz | |

### `stores` (global)

| Column | Type | Rule |
|---|---|---|
| `id` | uuid | PK |
| `name` | text | not empty |
| `slug` | text | UNIQUE. *SQL* CHECK `^[a-z0-9](-?[a-z0-9])*$` |
| `store_code` | char(4) | UNIQUE. *SQL* CHECK `^[A-Z]{4}$`. Never changes after creation |
| `logo_url` | text null | |
| `primary_color` | text null | |
| `default_language` | text | default `ar`. *SQL* CHECK in (`ar`, `en`) |
| `currency` | char(3) | default `EGP` |
| `timezone` | text | default `Africa/Cairo` |
| `shipping_fee` | numeric(12,2) | default 0, ≥ 0 |
| `low_stock_threshold` | integer | default 3, ≥ 0 |
| `require_different_reviewer` | boolean | default false |
| `status` | store_status | default `Active` |
| `created_at` | timestamptz | |

*SQL* trigger `stores_default_warehouse`, `AFTER INSERT`, inserts the default warehouse.

### `store_memberships`

| Column | Type | Rule |
|---|---|---|
| `id`, `store_id` | | conventions |
| `user_id` | uuid | → `users` |
| `is_owner` | boolean | default false |
| `status` | membership_status | default `Active` |
| `permissions` | text[] | default `{}` |
| `created_at` | timestamptz | |

- UNIQUE `(store_id, user_id)`.
- *SQL* partial UNIQUE `(store_id) WHERE is_owner`: at most one owner per store. The
  store-creation transaction (week 2) writes the owner, so each store has exactly one.
- *SQL* CHECK `NOT (is_owner AND status = 'Disabled')`: the owner cannot be disabled.

## Catalog

### `categories`

`id`, `store_id`, `name`, `description` null, `status` category_status default `Active`,
`sort_order` integer default 0. UNIQUE `(store_id, id)`.

### `products`

`id`, `store_id`, `category_id` null **→ same-store** `categories`, `name`, `description` null,
`base_price` numeric(12,2) ≥ 0, `status` product_status default `Published`, `created_at`.
UNIQUE `(store_id, id)`.

### `product_variants`

| Column | Type | Rule |
|---|---|---|
| `id`, `store_id` | | conventions. UNIQUE `(store_id, id)` |
| `product_id` | uuid | **→ same-store** `products` |
| `sku` | text | UNIQUE `(store_id, sku)` |
| `size` | text null | |
| `color` | text null | |
| `price_override` | numeric(12,2) null | ≥ 0 when set |
| `status` | variant_status | default `Published` |
| `created_at` | timestamptz | |

A variant referenced by `order_items`, `stock_movements`, or `inventory_reservations` cannot be
deleted, because those links use `RESTRICT` (FR-024).

### `product_images`

`id`, `store_id`, `product_id` **→ same-store** `products`, `color` text null, `url` text,
`sort_order` integer default 0.

## Inventory

### `warehouses`

`id`, `store_id`, `name` default `Main`, `is_default` boolean. UNIQUE `(store_id, id)`.
*SQL* partial UNIQUE `(store_id) WHERE is_default`.

### `inventory`

| Column | Type | Rule |
|---|---|---|
| `id`, `store_id` | | conventions |
| `variant_id` | uuid | **→ same-store** `product_variants` |
| `warehouse_id` | uuid | **→ same-store** `warehouses` |
| `physical_quantity` | integer | default 0 |
| `reserved_quantity` | integer | default 0 |
| `updated_at` | timestamptz | |

- UNIQUE `(store_id, variant_id, warehouse_id)`.
- *SQL* CHECK `reserved_quantity >= 0`.
- *SQL* CHECK `physical_quantity >= reserved_quantity` (FR-009).
- Available quantity is computed as `physical_quantity - reserved_quantity` and never stored.

### `stock_movements` (append-only)

`id`, `store_id`, `variant_id` **→ same-store**, `movement_type`, `quantity` integer (signed,
≠ 0), `reason` text, `reference_type` text null, `reference_id` uuid null, `created_by` →
`users`, `created_at`. Index `(store_id, variant_id, created_at)`.

## Customers and orders

### `customers`

`id`, `store_id`, `full_name`, `phone_e164` (*SQL* CHECK `^\+[1-9][0-9]{7,14}$`), `created_at`.
UNIQUE `(store_id, phone_e164)`. UNIQUE `(store_id, id)`.

### `orders`

| Column | Type | Rule |
|---|---|---|
| `id`, `store_id` | | conventions. UNIQUE `(store_id, id)` |
| `order_number` | text | UNIQUE `(store_id, order_number)` |
| `customer_id` | uuid null | **→ same-store** `customers`. Null only on a `Draft` with no valid phone |
| `source` | order_source | required (BR-12) |
| `order_status` | order_status | default `Draft` |
| `missing_fields` | text[] | default `{}` |
| `payment_method` | payment_method | default `Cod` |
| `deposit_status` | deposit_status | default `NotRequested` |
| `deposit_amount` | numeric(12,2) null | |
| `deposit_channel` | text null | |
| `deposit_reference` | text null | |
| `deposit_received_by` | uuid null | → `users` |
| `deposit_received_at` | timestamptz null | |
| `deposit_disposition` | deposit_disposition null | set only on cancellation of a received deposit |
| `collection_status` | collection_status | default `Pending` |
| `collected_by` | uuid null | → `users` |
| `collected_at` | timestamptz null | |
| `subtotal`, `shipping_fee`, `total`, `balance_due` | numeric(12,2) | ≥ 0 |
| `notes` | text null | |
| `customer_name`, `customer_phone` | text null | snapshots. Null allowed only while `Draft` |
| `governorate`, `area`, `street` | text null | snapshots. Null allowed only while `Draft` |
| `landmark` | text null | |
| `preparation_started_by` | uuid null | → `users`. The current preparer; takeover replaces it |
| `preparation_started_at` | timestamptz null | |
| `created_by` | uuid null | → `users`. Null for storefront orders |
| `created_at`, `updated_at` | timestamptz | |

*SQL* CHECKs:

- `total = subtotal + shipping_fee`.
- `deposit_status = 'NotRequested' OR (deposit_amount > 0 AND deposit_amount <= total)` (FR-026).
- `(payment_method = 'CodWithDeposit') = (deposit_status <> 'NotRequested')`.
- When `order_status <> 'Draft'`, then `customer_id`, `customer_name`, `customer_phone`,
  `governorate`, `area`, and `street` are not null.

Indexes: `(store_id, order_status, created_at)` for the ready list and the order register,
and `(store_id, customer_id)`.

### `order_items`

| Column | Type | Rule |
|---|---|---|
| `id`, `store_id` | | conventions. UNIQUE `(store_id, id)` |
| `order_id` | uuid | **→ same-store** `orders` |
| `variant_id` | uuid | **→ same-store** `product_variants` |
| `product_name`, `sku` | text | snapshots |
| `size`, `color` | text null | snapshots |
| `catalog_unit_price`, `unit_price` | numeric(12,2) | ≥ 0 |
| `price_override_reason` | text null | *SQL* CHECK: required when `unit_price <> catalog_unit_price` |
| `quantity` | integer | > 0 |
| `line_total` | numeric(12,2) | *SQL* CHECK `= unit_price * quantity` |
| `line_status` | line_status | default `Open` |
| `review_result` | text null | |
| `reviewed_by` / `reviewed_at` | uuid null → `users` / timestamptz null | |
| `packed_by` / `packed_at` | uuid null → `users` / timestamptz null | *SQL* CHECK: `packed_at` set only when `reviewed_at` is set |
| `created_at` | timestamptz | |

### `order_counters`

`store_id` → `stores`, `year_month` char(6) `YYYYMM`, `last_value` integer ≥ 0. PK
`(store_id, year_month)`. Written only by `allocate_order_number`
([contracts/database.md](./contracts/database.md)).

### `inventory_reservations`

| Column | Type | Rule |
|---|---|---|
| `id`, `store_id` | | conventions |
| `order_item_id` | uuid | **→ same-store** `order_items` |
| `variant_id` | uuid | **→ same-store** `product_variants` |
| `quantity` | integer | > 0 (FR-011) |
| `status` | reservation_status | default `Active` |
| `created_at` | timestamptz | |
| `released_at` | timestamptz null | *SQL* CHECK: set exactly when `status <> 'Active'` |

*SQL* partial UNIQUE `(order_item_id) WHERE status = 'Active'` (FR-010).

*SQL* trigger `inventory_reservations_one_way`, `BEFORE UPDATE`: the only allowed change is
`status` from `Active` to `Released` or `Consumed`, once, with `released_at` set. `quantity`,
`order_item_id`, `variant_id`, and `store_id` never change (constitution IV). The operation that
changes a reservation writes a status-history row with subject `Reservation`.

## Confirmation and preparation records

### `contact_attempts` (append-only)

`id`, `store_id`, `order_id` **→ same-store**, `result` contact_result, `notes` null,
`created_by` → `users`, `created_at`. Index `(store_id, order_id, created_at)`.

### `picking_records`

`id`, `store_id`, `order_item_id` **→ same-store**, `expected_quantity` > 0,
`picked_quantity` ≥ 0, `status` picking_status, `picked_by` → `users`, `created_at`.

### `stock_discrepancies`

`id`, `store_id`, `order_item_id` **→ same-store**, `variant_id` **→ same-store**,
`expected_quantity` ≥ 0, `actual_quantity` ≥ 0, `reason`, `status` default `Open`,
`reported_by` → `users`, `reported_at`, `resolved_by` null → `users`, `resolved_at` null,
`resolution` discrepancy_resolution null. *SQL* CHECK: `resolution`, `resolved_by`, and
`resolved_at` are set exactly when `status = 'Resolved'`.

## Shipping

### `shipments`

| Column | Type | Rule |
|---|---|---|
| `id`, `store_id` | | conventions. UNIQUE `(store_id, id)` |
| `order_id` | uuid | **→ same-store** `orders` |
| `shipping_company` | text | |
| `tracking_number` | text null | |
| `status` | shipment_status | default `HandedOver` |
| `customer_agreed_by` / `customer_agreed_at` / `customer_agreement_note` | null | set together or not at all (*SQL* CHECK) |
| `handed_over_by` / `handed_over_at` | → `users` / timestamptz | |
| `status_updated_by` / `status_updated_at` | null | |
| `cancellation_requested` | boolean | default false |

### `shipment_items`

`id`, `store_id`, `shipment_id` **→ same-store**, `order_item_id` **→ same-store**,
`quantity` > 0. UNIQUE `(shipment_id, order_item_id)`.

## Audit

### `order_status_history` (append-only)

`id`, `store_id`, `order_id` **→ same-store**, `subject` history_subject, `subject_id` uuid,
`field` text default `status` (`status`, `deposit_status`, `collection_status`, or `preparer`),
`old_status` text null, `new_status` text, `changed_by` uuid null → `users`, `reason` null,
`created_at`. Index `(store_id, order_id, created_at)`.

The `field` column lets one table record deposit, collection, and takeover changes "on the
order" (plan.md §14), separately from status moves.

### `permission_denials` (append-only)

`id`, `store_id`, `user_id` → `users`, `permission_key` text, `created_at`.

## Application role grants

Grants go to `orderflow_app`, the role that is not the table owner
([research.md R5](./research.md)).

| Tables | Granted |
|---|---|
| `stock_movements`, `order_status_history`, `contact_attempts`, `permission_denials` | `SELECT, INSERT` |
| `inventory_reservations` | `SELECT, INSERT, UPDATE (status, released_at)` |
| `categories`, `products`, `product_variants`, `product_images`, `inventory` | `SELECT, INSERT, UPDATE, DELETE` |
| all other tables | `SELECT, INSERT, UPDATE` |

UPDATE is always granted as a column list that leaves out `id`, `store_id`,
`stores.store_code`, and `orders.order_number`, so those never change after insert.
| `allocate_order_number(uuid, timestamptz)` | `EXECUTE` |

## State transitions (shared rule table)

Implemented in `packages/shared/src/status/transitions.ts`. A pair not listed is refused, and
so is moving to the same status.

**Order** (plan.md §6.1, §8):

| From | Allowed to |
|---|---|
| `Draft` | `AwaitingConfirmation`, `Cancelled` |
| `AwaitingConfirmation` | `Ready`, `Cancelled` |
| `Ready` | `InFulfillment`, `Cancelled` |
| `InFulfillment` | `OutForDelivery`, `Cancelled` |
| `OutForDelivery` | `Delivered`, `Cancelled` |
| `Delivered`, `Cancelled` | none |

**Line** (§6.2):

| From | Allowed to |
|---|---|
| `Open` | `Held`, `Shipped`, `Cancelled` |
| `Held` | `Open`, `Cancelled` |
| `Shipped`, `Cancelled` | none |

**Shipment** (§6.3, §7.8):

| From | Allowed to |
|---|---|
| `HandedOver` | `Delivered`, `Failed` |
| `Failed` | `Delivered` |
| `Delivered` | none |

**Reservation** (constitution IV): `Active` to `Released` or `Consumed`, once. Enforced by the
trigger above, not by the shared table.

Takeover keeps `InFulfillment`. It writes a history row with `field = 'preparer'` and is not a
status transition.

## Derived displays (shared, never stored)

Implemented in `packages/shared/src/status/display.ts`. The input is the order status, the
deposit status, the line statuses, and the shipment statuses. The first matching row wins.

**Staff badge** (§6.5): `cancelled`, `delivered`, `on_hold`, `delivery_failed`,
`partially_shipped`, `out_for_delivery`, `in_fulfillment`, `ready`, `awaiting_deposit`,
`awaiting_confirmation`, `draft`. The conditions are the plan.md table. "A deposit was requested
and is not received" means `deposit_status = AwaitingTransfer`.

**Customer label** (§6.6), in precedence order:

| Key | When |
|---|---|
| `cancelled` | `Cancelled` |
| `delivered` | `Delivered` |
| `awaiting_deposit` | `Draft` or `AwaitingConfirmation`, and the deposit is `AwaitingTransfer` |
| `pending_confirmation` | `Draft` or `AwaitingConfirmation` |
| `confirmed` | `Ready` |
| `partially_shipped` | some line is `Shipped` and some line is `Open` or `Held` |
| `preparing` | `InFulfillment` |
| `shipped` | `OutForDelivery` |

The Arabic and English text for each key lives in the frontend features' `messages.ts`.
