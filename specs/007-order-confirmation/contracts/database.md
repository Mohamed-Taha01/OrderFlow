# Database Contract: Order Confirmation Functions

The functions in migration `order_confirmation` (research.md R1–R5, R8, R12, R14):

- **Rights**: `LANGUAGE plpgsql`, `SECURITY INVOKER`, `SET search_path = public`.
- **Grants**: `EXECUTE` is granted to `orderflow_app` and revoked from `PUBLIC`.
- **Caller**: the caller sets `app.store_id` (`withTenant`). RLS then confines every row read
  and written.

## Common behaviour

1. **Lock the order.** Every public function, and only a public function, starts with
   `order_for_action(p_order_id, p_expected_updated_at)`. It reads the order `FOR UPDATE` under
   RLS. It raises `order_not_found` when the row is invisible or absent, and `order_stale` when
   `p_expected_updated_at` is not null and differs from `updated_at`.
2. **Touch the order.** Every successful call sets `orders.updated_at = now()`.
3. **Refuse cleanly.** A refusal raises `ERRCODE 'check_violation'` with `CONSTRAINT` set to the
   code below. No partial write survives, because the caller's transaction rolls back to its
   start or to the test's savepoint.
4. **Return the outcome.** Each function returns `jsonb`:

   ```text
   { "outcome": text, "lines": [ { "orderItemId": uuid, "wanted": int, "available": int } ] }
   ```

## Functions

## Internal steps

A public function that changes the order and then reserves or cancels must not run the lock and
the stale check a second time: its own change has already moved `updated_at`. The steps
therefore live in two internal functions that take the already-locked order:

- `reserve_order_steps(p_order_id uuid, p_actor uuid) → jsonb`: steps 1–5 of `reserve_order`
  below. Called by `reserve_order`, `record_contact_attempt` (`Confirmed`), `withdraw_deposit`,
  and `receive_deposit`.
- `cancel_order_steps(p_order_id uuid, p_actor uuid, p_reason text, p_disposition
  deposit_disposition, p_disposition_note text) → jsonb`: the steps of research.md R8. Called by
  `cancel_order` and `record_contact_attempt` (`Refused`).

They are never called by the API. `EXECUTE` is still granted to `orderflow_app`, because
`SECURITY INVOKER` functions call them as the caller.

## One statement per row change

The CHECKs on `orders` are checked at every UPDATE, so columns that a CHECK ties together change
in **one** `UPDATE` (data-model.md § Migration):

| Action | Columns written together |
|---|---|
| Request a deposit | `deposit_status`, `deposit_amount`, `deposit_channel`, `deposit_reference`, `payment_method`, `updated_at` |
| Withdraw | `deposit_status = 'NotRequested'`, the three deposit fields to null, `payment_method = 'Cod'`, `updated_at` |
| Receive | `deposit_status = 'Received'`, `deposit_received_by`, `deposit_received_at`, `balance_due`, `updated_at` |
| Cancel | `order_status = 'Cancelled'`, `deposit_disposition`, `updated_at` |
| Reserve | `order_status = 'Ready'`, `updated_at` (after the reservations are inserted) |

### `reserve_order(p_order_id uuid, p_actor uuid, p_expected_updated_at timestamptz) → jsonb`

The reservation step: steps 2, 4, 5, and 6 of §7.3. It runs `order_for_action`, then
`reserve_order_steps`.

1. **Check the preconditions.** The order is `AwaitingConfirmation`, or the call raises
   `order_not_awaiting_confirmation`. A `Confirmed` attempt exists, or the call raises
   `order_not_confirmed`. The deposit is not `AwaitingTransfer`, or the call raises
   `deposit_pending`.
2. **Check the variants.** For each `Open` line whose variant or product is not `Published`,
   write a `reservation` / `NotForSale` line history row and return `not_for_sale`.
3. **Lock the stock.** Lock the default-warehouse `inventory` rows of the lines' variants
   `ORDER BY variant_id FOR UPDATE`. Sum the open quantities per variant.
4. **Check the stock.** When any variant has `physical − reserved < wanted`, write one
   `reservation` / `Shortage` history row per line on that variant and return `shortage`.
   Nothing is reserved.
5. **Reserve.** Insert one `Active` reservation per open line (the trigger raises reserved), with
   a `Reservation` history row each. Set the order to `Ready` with an `Order` history row.
   Return `ready`.

A second call on a `Ready` order raises `order_not_awaiting_confirmation`. The one-active index
is the last guard against a second reservation.

### `record_contact_attempt(p_order_id uuid, p_actor uuid, p_result contact_result, p_notes text, p_deposit_amount numeric, p_deposit_channel text, p_deposit_reference text, p_disposition deposit_disposition, p_disposition_note text, p_expected_updated_at timestamptz) → jsonb`

1. **Check the state.** The order is `AwaitingConfirmation`, or the call raises
   `order_not_awaiting_confirmation`.
2. **Write the attempt.** Insert the `contact_attempts` row.
3. **Act on the result.**

| Result | Effect |
|---|---|
| `NoAnswer`, `WrongNumber` | Return `recorded` |
| `Refused` | `cancel_order_steps` with reason `customer_refused`, the disposition rules included. Return `cancelled` |
| `Confirmed`, amount given | Raise `deposit_already_requested` unless the deposit is `NotRequested`. Raise `deposit_above_total` if amount > total. Set the deposit to `AwaitingTransfer` with an `Order` / `deposit` history row. Return `awaiting_deposit` |
| `Confirmed`, no amount, deposit `AwaitingTransfer` | Return `awaiting_deposit` |
| `Confirmed`, no amount, otherwise | Return `reserve_order_steps` |

### `set_deposit(p_order_id uuid, p_actor uuid, p_amount numeric, p_channel text, p_reference text, p_expected_updated_at timestamptz) → jsonb`

The order must be `AwaitingConfirmation` and have a `Confirmed` attempt. With the deposit
`NotRequested`, it requests one (`deposit_requested` row). With `AwaitingTransfer`, it corrects
one (`deposit_corrected` row). It raises `deposit_already_received` when the deposit is
`Received`, and `deposit_above_total` when the amount exceeds the total. It returns `updated`.

### `withdraw_deposit(p_order_id uuid, p_actor uuid, p_expected_updated_at timestamptz) → jsonb`

The order must be `AwaitingConfirmation` with the deposit `AwaitingTransfer`, or the call raises
`deposit_not_awaiting_transfer`. It clears amount, channel, and reference, sets `NotRequested` and
`Cod`, and writes a history row. It then returns `reserve_order_steps`. The
attempt is `Confirmed` by construction: a deposit is requested only after one.

### `receive_deposit(p_order_id uuid, p_actor uuid, p_expected_updated_at timestamptz) → jsonb`

The order must be `AwaitingConfirmation` with the deposit `AwaitingTransfer`. It sets `Received`,
`deposit_received_by`, `deposit_received_at`, and `balance_due = total − deposit_amount`, and
writes a history row. It then returns `reserve_order_steps`. On `shortage` or
`not_for_sale` the receipt stays.

### `cancel_order(p_order_id uuid, p_actor uuid, p_reason text, p_disposition deposit_disposition, p_disposition_note text, p_expected_updated_at timestamptz) → jsonb`

It runs `order_for_action`, then `cancel_order_steps` (research.md R8). It returns `cancelled`.

## Refusal codes (`CONSTRAINT` of the raised check violation)

| Code | API |
|---|---|
| `order_not_found` | 404 `order_not_found` |
| `order_stale` | 409 `order_stale` with the current detail |
| `order_not_awaiting_confirmation` | 409 |
| `order_not_confirmed` | 409 |
| `deposit_pending` | 409 |
| `deposit_already_requested` | 409 |
| `deposit_already_received` | 409 |
| `deposit_not_awaiting_transfer` | 409 |
| `deposit_above_total` | 400 `invalid_input`, `fields.amount` (or `fields.deposit.amount`) = `above_total` |
| `order_already_cancelled` | 409 |
| `order_handed_over` | 409 |
| `disposition_required` | 409 |
| `disposition_not_allowed` | 409 |

## Trigger `inventory_reservations_apply_to_inventory`

This trigger is described in data-model.md § Migration. Week 10's handover sets a reservation to
`Consumed`, which lowers reserved through this trigger, and then inserts the `ShipmentIssue`
movement, which lowers physical. Reserved therefore never exceeds physical between the two
statements.
