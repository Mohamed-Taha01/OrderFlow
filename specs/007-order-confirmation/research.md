# Research: Order Confirmation, Deposit, Reservation, and Cancellation

Phase 0 for [plan.md](./plan.md). The spec leaves no clarification open (spec.md Clarifications,
plan.md E-18). Each entry records one design decision: what was chosen, why, and what was
rejected.

## R1. Where the operations live: database functions, called from a thin service

**Decision**: Six PL/pgSQL functions own every state change this week (contracts/database.md):

- `record_contact_attempt`;
- `reserve_order` (the reservation step, also the retry after a shortage);
- `set_deposit` (request or correct);
- `withdraw_deposit`;
- `receive_deposit`;
- `cancel_order`.

`record_contact_attempt` runs the reservation or cancellation steps internally, and so do the
deposit functions that may now reserve. The steps live in two internal functions,
`reserve_order_steps` and `cancel_order_steps`, which skip the lock and the stale check that
only the public entry point runs (contracts/database.md § Internal steps).

A new `order-confirmation.service.ts` in the `orders` module does four things:

- checks the permission boxes the route decorator cannot express (R9);
- opens `withTenant`;
- runs one `SELECT fn(...)`;
- maps the result or the raised rule to the API answer.

It then reads the fresh detail through `OrderRegisterService.detailIn` in the same transaction.

**Rationale**: plan.md §6 says every transition runs in a database function, and E-14 and E-17
kept confirmation, reservation, and cancellation there explicitly. Neither pricing nor
completeness is involved this week, so the reason E-17 gave for staying in TypeScript does not
apply. The scenario tests call the same functions through `pg`, so `test:db` tests the operation
itself, not a copy (E-06).

**Alternatives considered**:

- **Service transaction with Prisma calls, as in week 6.** Rejected: it contradicts §6 and E-17,
  and the scenario helpers would need a second implementation or a running Nest app.
- **One function with an `action` argument.** Rejected: each function has its own arguments and
  its own permission, and one entry point would hide which rule refused.

## R2. Security mode and the store

**Decision**: The functions are `SECURITY INVOKER` with `SET search_path = public`. They run as
`orderflow_app` under the caller's `app.store_id`, so RLS limits every read and write to the
store. They take no store argument. Each one first reads the order by id `FOR UPDATE`; under RLS
another store's order is simply not found, and the function raises `order_not_found`.
`GRANT EXECUTE … TO orderflow_app` is in the same migration.

The actor is an argument (`p_actor uuid`). The API passes `member.userId`, and the tests pass the
user they created. The functions do not check membership: `ActiveMemberGuard` and the permission
checks decide who may act (R9), and the week-1 scenario factories create actors without a
membership. The foreign key to `users` still rejects an unknown actor.

**Rationale**: This is the same model as `allocate_order_number` (week 1) and the week-6
triggers. `SECURITY DEFINER` would run as the table owner. `FORCE ROW LEVEL SECURITY` with
policies only `TO orderflow_app` would then hide every row from it, or would need
`BYPASSRLS`, which constitution II forbids for silent bypass.

**Alternatives considered**: `SECURITY DEFINER` with revoked direct grants, to force every
change through the functions. Rejected for the reason above. The integrity it would buy is
provided by the trigger in R4 and the CHECKs in R7.

## R3. Concurrency: lock the order, then the stock rows in a fixed order

**Decision**: Every function begins with
`SELECT … FROM orders WHERE id = p_order_id FOR UPDATE`. Actions on one order therefore run one
after another: two confirmations, confirm against cancel, receive against cancel (FR-029). The
second action waits, re-reads the committed row, and refuses on its state, for example
`order_not_awaiting_confirmation` or `order_already_cancelled`.

`reserve_order` then locks the inventory rows of every variant on the order's open lines with
`SELECT … FROM inventory … WHERE variant_id = ANY(…) ORDER BY variant_id FOR UPDATE`. The fixed
order prevents a deadlock between two orders that share variants. Under the lock it compares
`physical − reserved` with the summed quantity of the order's open lines per variant: one
variant may appear on two lines at different prices (week 6).

**Rationale**: Scenario 4. In READ COMMITTED, a row read `FOR UPDATE` after waiting returns the
latest committed version. The second confirmation therefore sees `reserved = 1` and reports a
shortage instead of overselling. The week-1 CHECK `physical_quantity >= reserved_quantity` stays
as the last line of defence: if any path ever skipped the comparison, the insert would fail and
the whole transaction would roll back.

**Alternatives considered**:

- **SERIALIZABLE isolation with retries.** Rejected: it needs a retry loop in the API and in the
  test helpers, and Prisma's interactive transactions do not retry.
- **Relying on the CHECK alone.** Rejected: a failure would abort the transaction, which loses
  the recorded contact attempt and gives the member no list of short lines (FR-013).

## R4. Reserved quantity follows the reservation rows through a trigger

**Decision**: A new trigger `inventory_reservations_apply_to_inventory` changes the default
warehouse's `inventory.reserved_quantity`:

- **after an insert of an `Active` reservation**: reserved rises by its quantity;
- **after a reservation moves from `Active` to `Released` or `Consumed`**: reserved falls by its
  quantity.

It mirrors `stock_movements_apply_to_inventory` (week 3). Week 10's consumption lowers reserved
through the same trigger before it inserts the `ShipmentIssue` movement, as week 3's comment asks.

**Rationale**: Reserved quantity then always equals the sum of active reservations, whoever
writes them. `reservation-ledger.db-spec.ts` checks this the way SC-003 checks physical against
the movements. The functions never touch `inventory.reserved_quantity` themselves.

**Alternatives considered**: Updating `inventory` inside each function. Rejected: two places
would have to agree forever, and week 10 would add a third.

## R5. A shortage is an outcome, not an error

**Decision**: `reserve_order` returns `jsonb`:

```text
{ "outcome": "ready" | "awaiting_deposit" | "shortage" | "not_for_sale",
  "lines": [{ "orderItemId", "wanted", "available" }] }
```

`record_contact_attempt` and the deposit functions return the same shape, and
`record_contact_attempt` adds `recorded` (no answer, wrong number) and `cancelled` (refused).

On `shortage` or `not_for_sale`, nothing is reserved and the order stays
`AwaitingConfirmation`. The contact attempt or the deposit receipt that came with it is kept, and
one `Line` history row per failing line records it: field `reservation`, new status `Shortage` or
`NotForSale`, old status the wanted quantity, reason the available quantity. A refused
precondition, such as a wrong state or a pending deposit, is raised instead, and nothing is
written.

`not_for_sale` (§7.3 step 2) is checked before stock. A line fails it when the variant or its
product is not `Published`. The rule is the same as the catalog's `forSale`
(`products.service.ts`).

The detail screen does not store the shortage. It shows the available quantity of each open line
live while the order is `AwaitingConfirmation` (R10), so the number is never stale. The timeline
keeps the record.

**Rationale**: §7.3 says the order stays `AwaitingConfirmation` with a stock-shortage reason, and
the call did happen. Raising an error would roll back the attempt. The spec's "latest shortage
reason" is satisfied by the newest `reservation` history rows plus the live availability.

**Alternatives considered**: A `shortage` jsonb column on `orders`. Rejected: it duplicates the
history, goes stale as stock moves, and needs a rule for when to clear it.

## R6. "Commercial confirmation exists" is a `Confirmed` attempt

**Decision**: `reserve_order` refuses with `order_not_confirmed` unless the order has a
`contact_attempts` row with result `Confirmed`. It refuses with `deposit_pending` while
`deposit_status = 'AwaitingTransfer'`.

Retrying after a shortage is therefore `reserve_order` itself, exposed as
`POST /api/admin/orders/:id/reservation` under `orders.confirm`. `receive_deposit` and
`withdraw_deposit` call it after their own change.

**Rationale**: §7.4: "once the commercial confirmation exists". The append-only attempt is the
record of it, so no flag column is needed, and a flag could disagree with the attempts.

**Alternatives considered**: An `orders.confirmed_at` column. Rejected: it is redundant with the
attempts.

## R7. Database guards added this week

**Decision**: One migration, `order_confirmation`, adds these CHECKs on `orders`:

| Constraint | Rule |
|---|---|
| `orders_deposit_fields_check` | `NotRequested` ⇔ amount, channel, and reference all null. Otherwise channel is non-blank |
| `orders_deposit_received_check` | `Received` ⇔ `deposit_received_by` and `deposit_received_at` set |
| `orders_ready_no_pending_deposit_check` | `order_status` in `Ready`, `InFulfillment`, `OutForDelivery`, `Delivered` ⇒ deposit is not `AwaitingTransfer` (BR-01) |
| `orders_disposition_check` | A disposition only on a `Cancelled` order whose deposit is `Received`. Such an order must have one |
| `orders_balance_due_check` | `balance_due = total − (deposit_amount if Received, else 0)` |

It also replaces `orders_complete_unless_draft_check`, which became too narrow: a cancelled draft
keeps its missing items (R8). The new rule is: complete, unless `Draft`, or `Cancelled` with
`missing_fields` not empty.

**Rationale**: Constitution III and IV want rules in the database. Each CHECK turns a rule from
the spec into something `test:db` can prove (BR-01, §7.4, FR-019, FR-023). Every existing row
satisfies them: no order has a deposit, a disposition, or a cancellation yet, and every balance
due equals its total.

**Alternatives considered**: A trigger that enforces `ORDER_TRANSITIONS` on every
`order_status` change. Deferred: week 6's service still writes `Draft → AwaitingConfirmation`
directly (E-17). The functions check their own transitions, and the shared table has its test.
Revisit in week 12's hardening.

## R8. Cancellation

**Decision**: `cancel_order(p_order_id, p_actor, p_reason, p_disposition, p_disposition_note,
p_expected_updated_at)`. It runs in this order:

1. **Lock the order.** Refuse with `order_already_cancelled` if it is `Cancelled`. Refuse with
   `order_handed_over` if it is `OutForDelivery` or `Delivered`, if any line is `Shipped`, or if
   any shipment exists. Week 10 widens this to cancellation after handover.
2. **Check the disposition.** Refuse with `disposition_required` if the deposit is `Received` and
   no disposition is given. Refuse with `disposition_not_allowed` if one is given otherwise.
3. **Release the reservations.** For each `Active` reservation of the order's lines, set it to
   `Released` with `released_at = now()`; the R4 trigger lowers reserved. Write a `Reservation`
   history row `Active → Released` with the reason.
4. **Close the lines.** Set every `Open` or `Held` line to `Cancelled`, with a `Line` history row
   carrying the reason. Lines already `Cancelled` (removed in week 6) are untouched.
5. **Close the order.** Set it to `Cancelled` with an `Order` history row (old status → `Cancelled`,
   the reason). When there is a disposition, write it with an `Order` history row, field
   `deposit_disposition`, reason the note.

A `Draft` is cancelled with its missing items kept, hence the R7 change. A second call refuses at
step 1. A reservation cannot be released twice in any case: the one-way trigger (week 1) refuses
`Released → Released`.

**Rationale**: §8, first row; BR-03; scenario 5. Held lines (from week 9) keep their reservation
until cancellation, so they are released here too (BR-05).

**Alternatives considered**: Clearing `missing_fields` when a draft is cancelled. Rejected: it
loses what the draft lacked, and the CHECK change is one line.

## R9. Permissions per action, including the combined ones

**Decision**:

| Route | Decorator | Checked in the service as well |
|---|---|---|
| Record an attempt | `orders.confirm` | `orders.deposit` when the body carries a deposit request or a disposition |
| Retry the reservation | `orders.confirm` | none |
| Set (request or correct), withdraw, or receive a deposit | `orders.deposit` | none |
| Cancel | `orders.cancel` | `orders.deposit` when a disposition is required |

The extra boxes go through `PermissionDenialService` (week 2): 403 `permission_denied` and a
denial row, as the guard does. A `Refused` attempt cancels under `orders.confirm` alone (E-18).

**Rationale**: §10 gives the disposition to `orders.deposit`, and the spec's assumption says a
confirmation with a deposit needs both boxes. The moderator preset has all of them.

**Alternatives considered**: A separate disposition endpoint after cancelling. Rejected:
`orders_disposition_check` requires the disposition in the same transaction as the cancellation.

## R10. Detail and timeline additions

**Decision**: `OrderDetail` gains:

- **`deposit`**: `{ status, amount, channel, reference, receivedBy: { email } | null,
  receivedAt, disposition }`. Channel and reference are typed by staff and shown only to members.
- **`contact`**: `{ confirmed: boolean, latest: ContactAttemptView | null }`.
- **`lines[].available`**: physical minus reserved for an open line while the order is
  `AwaitingConfirmation`, otherwise `null`. The screen marks a line short when `available` is
  below the line's quantity, or below the sum when the variant is on two lines.
- **`hasShipment`**: whether any shipment exists. The cancel action needs it.

`TimelineEvent` gains `contact_attempt`, `reserved`, `released`, `reservation_refused`,
`deposit_requested`, `deposit_corrected`, `deposit_withdrawn`, `deposit_received`, and
`deposit_disposition`. Contact attempts come from `contact_attempts`, merged by time; the other
events come from history rows (data-model.md § History rows).

**Rationale**: FR-006, FR-033, FR-034, FR-035. The live `available` avoids a stored shortage
(R5).

## R11. Which actions the screen offers

**Decision**: A pure function in `packages/shared`, `orderActions(state, permissions)`, returns
the actions the detail offers. Its input is `{ orderStatus, depositStatus, confirmed,
hasShipment }`, and it returns any of `recordAttempt`, `retryReservation`, `requestDeposit`,
`correctDeposit`, `withdrawDeposit`, `receiveDeposit`, and `cancel`. Vitest covers it.

The database functions remain the authority: a hidden action requested directly is refused by
the guard (403) or by the function (409).

**Rationale**: FR-027 and FR-032. Keeping it in `shared` lets one table drive the buttons and the
tests, as `ORDER_TRANSITIONS` and the badge do (E-09).

## R12. Out of date and repeated requests

**Decision**: Every action body carries `expectedUpdatedAt`, the `updatedAt` the member saw.
Each function compares it with `orders.updated_at` under the lock, raises `order_stale` on a
mismatch, and sets `updated_at = now()` on every change, attempts included.

The API answers 409 `order_stale` with the current detail, as week 6's edit does. A double tap or
a retry after a dropped connection sends the same `expectedUpdatedAt` twice, so the second call
is refused as stale, writes nothing, and returns the current order (FR-030). The parameter is
nullable: the scenario helpers pass `null`, which skips the comparison, and rely on the state
checks instead.

**Rationale**: This reuses the week-6 mechanism (specs/006-admin-orders research.md R6) with no
new column. It also covers two members working on one order (FR-029).

**Alternatives considered**: A per-action idempotency key column on `contact_attempts`.
Rejected: it would be needed on every action, and the state checks plus `updatedAt` already make
each action safe to repeat.

## R13. Week-6 edits that must change

**Decision**: `manual-orders.service.ts` edit:

- **Balance due**: set to `total − received deposit`, no longer `total`. A shortage can leave a
  `Received` deposit on an `AwaitingConfirmation` order that is then edited.
- **Deposit above the new total**: map the `orders_deposit_amount_check` violation to 409
  `deposit_above_total`. The member lowers or withdraws the requested deposit first. A received
  deposit cannot be lowered, so the order is then cancelled with a disposition.

**Rationale**: The R7 balance CHECK would otherwise refuse every edit of such an order.

## R14. Functions report refusals as named CHECK violations

**Decision**: Every refusal raises `ERRCODE = 'check_violation'` with
`CONSTRAINT = '<code>'`, as week 6's `order_locked` trigger does. The codes are listed in
contracts/database.md. The service maps them with `isCheckViolation(error, code)` to the API
codes in contracts/http-api.md. One code means one rule, and the scenario tests can assert it
with `expectPgError`.

## R15. Test helpers and the scenarios

**Decision**: `test/db/support/operations.ts` wires the three week-7 helpers:

- **`confirmOrder`**: calls `record_contact_attempt` with `Confirmed` and the optional deposit
  (with no reference).
- **`markDepositReceived`**: calls `receive_deposit`.
- **`cancelOrder`**: calls `cancel_order` with the reason `test cancellation` and no disposition.

Each helper runs its statement inside a savepoint (the `attempt` pattern in `support/db.ts`).
Scenario 2's repeated confirmation and scenario 5's repeated cancellation raise without aborting
the surrounding test transaction. That is how both tests read balances after the refusal with
their expectations unchanged.

The helpers run as the test connection, the migration owner, as every scenario does. The
`orderflow_app` path (grants, RLS, `EXECUTE`) is covered by `reservation-ledger.db-spec.ts` with
`asApp`, and by the API e2e tests that log in as `orderflow_api`.

The scenario tests now run, with the same expectations:

- `.skip` is removed from scenarios 2, 3, 4, and 5, and from scenario 11's "real confirmation"
  case;
- `scenario-15-contact-attempts.db-spec.ts` is added;
- scenario 12 (e2e) is extended to the six new routes.

Playwright gains `e2e/order-confirmation.spec.ts`. It covers a confirmation with a deposit,
receiving it, then a cancellation with a disposition, and checks the storefront's available
quantity at each step.

**Rationale**: E-06 and FR-036 to FR-040.

## R16. Frontend shape

**Decision**: The detail page gets three inline action panels instead of dialogs, so no new
shadcn component or Radix package is added:

- `components/contact-attempt-panel.tsx`: the result choice, the note, the deposit fields when
  the result is "Confirmed", and the disposition when needed;
- `components/deposit-panel.tsx`: request, correct, withdraw, and receive;
- `components/cancel-panel.tsx`: the reason, plus the disposition when the deposit is `Received`.

`components/latest-attempt.tsx` shows the newest call. Short lines are marked in the existing
lines table. Each mutation in `api.ts` writes the returned detail into the detail query, then
invalidates the list. A 409 `order_stale` replaces the cached detail with the one in the body and
shows "the order changed".

**Rationale**: The actions are short forms used on a phone. Inline panels need only the
`button`, `input`, `label`, `card`, and `alert` already in `components/ui`, plus native radio
inputs and a textarea.
