# Data Model: Order Confirmation, Deposit, Reservation, and Cancellation

**Feature**: `007-order-confirmation` | **Date**: 2026-12-19

Every table and column exists since week 1 (E-01). This week adds **no table and no column**.
One migration, `order_confirmation`, adds CHECKs, replaces one week-1 CHECK, adds one trigger and
nine functions, and grants `EXECUTE` (research.md R1, R4, R7). The function signatures and
refusal codes are in [contracts/database.md](./contracts/database.md).

## Migration `…_order_confirmation`

| Object | Rule |
|---|---|
| `orders_deposit_fields_check` | `deposit_status = 'NotRequested'` ⇔ `deposit_amount`, `deposit_channel`, and `deposit_reference` are null. When requested, `btrim(deposit_channel) <> ''` |
| `orders_deposit_received_check` | `(deposit_status = 'Received') = (deposit_received_by IS NOT NULL AND deposit_received_at IS NOT NULL)`, and both are null otherwise |
| `orders_ready_no_pending_deposit_check` | `order_status IN ('Draft','AwaitingConfirmation','Cancelled') OR deposit_status <> 'AwaitingTransfer'` (BR-01) |
| `orders_disposition_check` | `deposit_disposition IS NULL OR (order_status = 'Cancelled' AND deposit_status = 'Received')`, and `NOT (order_status = 'Cancelled' AND deposit_status = 'Received') OR deposit_disposition IS NOT NULL` |
| `orders_balance_due_check` | `balance_due = total - CASE WHEN deposit_status = 'Received' THEN deposit_amount ELSE 0 END` |
| `orders_complete_unless_draft_check` (replaced) | complete (customer, name, phone, governorate, area, street), unless `order_status = 'Draft'`, or `order_status = 'Cancelled' AND cardinality(missing_fields) > 0` (research.md R8) |
| `orders_complete_has_none_missing_check` (unchanged) | still binds `AwaitingConfirmation` only |
| trigger `inventory_reservations_apply_to_inventory` | AFTER INSERT on `inventory_reservations` with status `Active`: `reserved_quantity += quantity` on the default warehouse row. AFTER UPDATE OF `status` from `Active` to `Released` or `Consumed`: `reserved_quantity -= quantity`. Raises `inventory_reservations_apply_to_inventory` when the variant has no inventory row (research.md R4) |
| functions | `reserve_order`, `record_contact_attempt`, `set_deposit`, `withdraw_deposit`, `receive_deposit`, `cancel_order`, and three internal ones: `order_for_action` (lock, store visibility, stale check), `reserve_order_steps`, and `cancel_order_steps` (the steps without the lock and the stale check, so a public function can run them after its own change, contracts/database.md § Internal steps). All `SECURITY INVOKER`, `SET search_path = public`. `EXECUTE` granted to `orderflow_app`; `PUBLIC` revoked |

No grant on a table changes. `orderflow_app` already has INSERT on `inventory_reservations`,
`contact_attempts`, and `order_status_history`, UPDATE (`status`, `released_at`) on
reservations, and UPDATE on the `orders`, `order_items`, and `inventory` columns used here.
`pnpm --filter @orderflow/api db:drift` must report no difference: CHECKs, triggers, and
functions are outside Prisma's model (E-04).

Every existing row satisfies the new CHECKs:

- no order has a deposit, a disposition, or `Cancelled` yet;
- every `balance_due` equals its `total`.

The migration still validates them, so a dev database with hand-made rows fails loudly rather
than silently.

## What this week writes

### Contact attempt (`contact_attempts`, append-only)

| Field | Rule |
|---|---|
| `order_id` | an `AwaitingConfirmation` order of the store |
| `result` | `Confirmed`, `Refused`, `NoAnswer`, `WrongNumber` |
| `notes` | optional, trimmed, ≤ 500 |
| `created_by`, `created_at` | the actor, now |

### Inventory reservation (`inventory_reservations`)

| Field | Rule |
|---|---|
| `order_item_id`, `variant_id`, `quantity` | an `Open` line of the order, its variant, and its whole quantity. Never changed (week-1 trigger) |
| `status` | `Active` at reservation. `Released` once at cancellation. `Consumed` arrives in week 10 |
| `released_at` | set with `Released` (week-1 CHECK) |

At most one `Active` per line (week-1 unique index). A line released at cancellation is never
reserved again, because its line is `Cancelled`.

### Inventory (`inventory`)

`reserved_quantity` changes only through the R4 trigger. `physical_quantity` is untouched this
week.

**Invariant**: for each variant, `reserved_quantity` equals the sum of its `Active` reservations,
and `0 ≤ reserved_quantity ≤ physical_quantity`.

### Order (`orders`)

| Field | Confirmation | Deposit | Cancellation |
|---|---|---|---|
| `order_status` | `AwaitingConfirmation` → `Ready` when reserved | `AwaitingConfirmation` → `Ready` when receipt or withdrawal reserves | `Draft`, `AwaitingConfirmation`, `Ready`, or `InFulfillment` → `Cancelled` |
| `deposit_status` | `NotRequested` → `AwaitingTransfer` when requested with the attempt | request → `AwaitingTransfer`; withdraw → `NotRequested`; receive → `Received` | unchanged |
| `payment_method` | `Cod` → `CodWithDeposit` with a request | follows `deposit_status` (week-1 CHECK) | unchanged |
| `deposit_amount` | `0 < amount ≤ total`, two decimals | set / corrected / cleared on withdraw | unchanged |
| `deposit_channel` | 1–60, trimmed | set / corrected / cleared | unchanged |
| `deposit_reference` | ≤ 100, optional | set / corrected / cleared | unchanged |
| `deposit_received_by`, `deposit_received_at` | — | the actor and now, on receipt | unchanged |
| `balance_due` | unchanged (= total) | `total − deposit_amount` on receipt | unchanged |
| `deposit_disposition` | — | — | `ReturnedManually`, `Kept`, or `MovedToNewOrder`, required when `Received` |
| `updated_at` | now, on every action, attempts included (research.md R12) | now | now |

### Order line (`order_items`)

`line_status`: `Open` or `Held` → `Cancelled` at cancellation. Nothing else on a line changes
this week. The week-6 freeze triggers do not fire, because only `line_status` is written.

## History rows (`order_status_history`, append-only)

Every row names `changed_by` (the actor) and shares the transaction's time. Values of name, phone,
address, channel, and reference are never written into history (constitution VII). The amount is
not personal.

| Event | `subject` | `subject_id` | `field` | `old_status` | `new_status` | `reason` | Timeline event |
|---|---|---|---|---|---|---|---|
| Reserved | `Reservation` | reservation | `status` | null | `Active` | null | `reserved` |
| Released | `Reservation` | reservation | `status` | `Active` | `Released` | cancel reason | `released` |
| Order ready | `Order` | order | `status` | `AwaitingConfirmation` | `Ready` | null | `status_changed` |
| Reservation refused | `Line` | line | `reservation` | wanted qty | `Shortage` or `NotForSale` | available qty | `reservation_refused` |
| Deposit requested | `Order` | order | `deposit` | `NotRequested` | `AwaitingTransfer` | amount | `deposit_requested` |
| Deposit corrected | `Order` | order | `deposit` | `AwaitingTransfer` | `AwaitingTransfer` | new amount | `deposit_corrected` |
| Deposit withdrawn | `Order` | order | `deposit` | `AwaitingTransfer` | `NotRequested` | null | `deposit_withdrawn` |
| Deposit received | `Order` | order | `deposit` | `AwaitingTransfer` | `Received` | amount | `deposit_received` |
| Line cancelled | `Line` | line | `status` | `Open` / `Held` | `Cancelled` | cancel reason | `status_changed` |
| Order cancelled | `Order` | order | `status` | previous | `Cancelled` | cancel reason (`customer_refused` for E-18) | `status_changed` |
| Disposition | `Order` | order | `deposit_disposition` | null | disposition | note | `deposit_disposition` |

Contact attempts are not copied into history. The timeline reads them from `contact_attempts`
(event `contact_attempt`, `to` = result, `reason` = note).

Week 6's `removed_before_confirmation` line rows are unchanged. A line cancelled with the order
carries the cancellation reason instead, so the timeline tells the two apart.

## Validation (API, `packages/shared`)

| Input | Rule |
|---|---|
| `result` | `ContactResult` |
| `notes` | trimmed, ≤ 500, optional |
| `deposit.amount` | money string, `> 0`, at most two decimals. `≤ total` is checked by the function (it knows the total) and by the week-1 CHECK |
| `deposit.channel` | trimmed, 1–60 |
| `deposit.reference` | trimmed, ≤ 100, optional |
| `reason` (cancel) | trimmed, 1–200 |
| `disposition` | `DepositDisposition` |
| `dispositionNote` | trimmed, ≤ 200, optional |
| `expectedUpdatedAt` | ISO timestamp, required on every action from the API |

A `deposit` is accepted on an attempt only with `result = 'Confirmed'`. A `disposition` is
accepted only with `result = 'Refused'` or on cancel. The schema refuses other combinations with
400.

## State transitions this week

```text
Order:        Draft ─────────────────────────────────────────────► Cancelled
              AwaitingConfirmation ── reserve_order ──► Ready ───► Cancelled
                    │  (attempt Confirmed, no deposit pending)      ▲
                    └──────────────── Refused / cancel ─────────────┘
              InFulfillment (week 8) ──────────────────────────────► Cancelled (no handover)

Deposit:      NotRequested ⇄ AwaitingTransfer ──► Received
                             (request / withdraw)   (receive)

Reservation:  — ──► Active ──► Released            (Consumed: week 10)

Line:         Open | Held ──► Cancelled            (with the order)
```

The shared `ORDER_TRANSITIONS` and `LINE_TRANSITIONS` already allow each of these
(`packages/shared/src/status/transitions.ts`).
