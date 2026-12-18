# Data Model: Admin Orders Register and Manual Orders

**Feature**: `006-admin-orders` | **Date**: 2026-12-18

Every table exists since week 1 (E-01). This week adds **no table and no column**. One migration,
`orders_draft_rules`, adds three CHECK constraints and two triggers (research.md R3, R5).

## Migration `…_orders_draft_rules`

| Object | Rule |
|---|---|
| `orders_missing_fields_values_check` | `missing_fields <@ ARRAY['full_name','phone','governorate','area','street','lines']` |
| `orders_draft_has_missing_check` | `order_status <> 'Draft' OR cardinality(missing_fields) > 0` |
| `orders_complete_has_none_missing_check` | `order_status <> 'AwaitingConfirmation' OR cardinality(missing_fields) = 0` |
| trigger `orders_details_frozen` | BEFORE UPDATE OF `customer_id`, `customer_name`, `customer_phone`, `governorate`, `area`, `street`, `landmark` ON `orders`: raise `order_locked` unless `OLD.order_status IN ('Draft','AwaitingConfirmation')` |
| trigger `order_items_frozen` | BEFORE INSERT, and BEFORE UPDATE OF `variant_id`, `quantity`, `unit_price`, `catalog_unit_price`, `price_override_reason` ON `order_items`: raise `order_locked` unless the parent order's status is `Draft` or `AwaitingConfirmation` |

The trigger functions run with the caller's rights, under RLS, and read the parent order with
`store_id = NEW.store_id`. No grant changes: `orderflow_app` already has UPDATE on these columns
and no DELETE on `orders` or `order_items` (E-05). `pnpm db:drift` must report no difference.

## What this week writes

### Order (`orders`)

| Field | Manual order at creation | On edit |
|---|---|---|
| `order_number` | `allocate_order_number(store, now())`, draft or not | never |
| `source` | `WhatsApp` / `Instagram` / `Facebook` / `Phone` / `Other` | never |
| `order_status` | `AwaitingConfirmation` if nothing missing, else `Draft` | `Draft` → `AwaitingConfirmation` when completed; never back |
| `missing_fields` | `missingFields(input)` | recomputed |
| `customer_id` | customer of the phone (R8), null on a draft without one | follows the phone |
| `customer_name`, `customer_phone` | as typed (phone E.164) or null on a draft | as typed |
| `governorate`, `area`, `street`, `landmark` | as typed or null on a draft | as typed |
| `notes` | optional, ≤ 500 | as typed |
| `payment_method` / `deposit_status` / `collection_status` | `Cod` / `NotRequested` / `Pending` | unchanged |
| `subtotal`, `shipping_fee`, `total`, `balance_due` | from the quote; fee = store's current fee; `balance_due = total` | recomputed |
| `created_by` | the member's user | unchanged |
| `checkout_key` | the form's creation key (R9) | unchanged |
| `updated_at` | now | now (R6) |

### Order line (`order_items`)

| Field | Rule |
|---|---|
| `variant_id` | a variant `cartVariants` returns (for sale) when the line is added |
| `product_name`, `sku`, `size`, `color` | snapshot when added; never changed afterwards |
| `catalog_unit_price` | catalog price when added, refreshed on each edit while still for sale |
| `unit_price` | catalog price, or the manual price |
| `price_override_reason` | required (1–200, trimmed) when `unit_price ≠ catalog_unit_price`; null otherwise |
| `quantity` | 1–999 (E-16: up or down before confirmation) |
| `line_total` | `unit_price × quantity` |
| `line_status` | `Open`; `Cancelled` when removed |

### Customer (`customers`)

One per `(store_id, phone_e164)`. Created by a manual order with a name and a phone. A staff name
replaces `full_name`; a storefront order never does (Clarifications Q3).

### Status history (`order_status_history`)

Rows as listed in research.md R10. Insert-only. No personal values are written.

## Validation (shared `manualOrderSchema`, contracts/shared.md)

| Field | Rule | Missing when |
|---|---|---|
| `source` | one of the five staff sources | never (required) |
| `customer.fullName` | trimmed, 2–100 | empty |
| `customer.phone` | `egyptianPhoneSchema`, stored E.164 | empty |
| `customer.governorate` | key from `governorates.ts` | empty |
| `customer.area`, `customer.street` | trimmed, 1–200 | empty |
| `customer.landmark` | trimmed, ≤ 200, optional | — |
| `notes` | trimmed, ≤ 500, optional | — |
| `lines[]` | ≤ 50; `variantId` uuid; `quantity` 1–999; optional `unitPrice` two-decimal ≥ 0 with `priceReason` 1–200 | no active line |
| edit only: `lines[].id` | an existing line of this order; an absent existing line is removed | — |
| edit only: `expectedUpdatedAt` | ISO time the screen loaded | — |

## State transitions this week

```text
(new) ──▶ Draft ──▶ AwaitingConfirmation          order (ORDER_TRANSITIONS)
(new) ──▶ AwaitingConfirmation
(new) ──▶ Open ──▶ Cancelled                       line, removal before confirmation
```

Edits are allowed only in `Draft` and `AwaitingConfirmation` (service check plus triggers).

## Read models (no storage)

- **OrderRow** (list): id, number, createdAt, customerName, customerPhone, source, orderStatus,
  badge, activeLineCount, total.
- **OrderDetail**: the order fields above, `badge`, `missingFields`, lines (with `imageUrl` from the
  catalog when the variant still exists), shipments (empty this week), timeline entries
  `{ at, actor: { kind: 'member', email } | { kind: 'customer' }, event, field, from, to, reason }`,
  and `updatedAt` for the next edit.
- **CustomerLookup**: `{ found: false }` or `{ found: true, fullName, orderCount }`.
