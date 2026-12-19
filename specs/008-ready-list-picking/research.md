# Research: Ready List and Picking per Line

Phase 0 for [plan.md](./plan.md). The spec leaves no clarification open (spec.md Clarifications,
plan.md E-19). Each entry records one design decision: what was chosen, why, and what was
rejected.

## R1. The transitions are database functions, as in week 7

**Decision**: Three public PL/pgSQL functions own every state change this week
(contracts/database.md):

- `start_preparation(order, actor)`;
- `take_over_preparation(order, actor)`;
- `record_pick(order_item, actor, picked_quantity, reason)`.

They are `SECURITY INVOKER`, `SET search_path = public`, run as `orderflow_app` under the
caller's `app.store_id`, take no store argument, and raise `check_violation` with a named
`CONSTRAINT`, exactly as week 7's (specs/007-order-confirmation research.md R1, R2, R14).
`fulfillment.service.ts` opens `withTenant`, runs one `SELECT fn(...)`, maps a refusal, and
returns the fresh preparation view in the same transaction.

**Rationale**: plan.md §6 puts every order and line transition in a database function, and E-17
kept post-confirmation transitions there. The scenario tests then call the real operation
(E-06).

**Alternatives considered**: a service transaction with Prisma calls. Rejected for the reasons
week 7 gave: it contradicts §6 and the scenario helpers would need a copy.

## R2. A `fulfillment` module that reads orders through `OrderRegisterService`

**Decision**:

- New `src/modules/fulfillment/` with `fulfillment.admin.controller.ts` at
  `/api/admin/fulfillment`, `fulfillment.service.ts`, and `fulfillment.errors.ts`.
- `OrdersModule` exports `OrderRegisterService`. `FulfillmentModule` imports `OrdersModule`.
- `OrderRegisterService` gains `readyListIn(tx, query)` (reads `orders` and history) and the
  `preparation` field of `OrderDetail` (reads `orders.preparation_started_by/at`).
- `FulfillmentService` reads its own tables, `picking_records` and `stock_discrepancies`, to
  build the per-line picking state, and composes `PreparationView = { order: OrderDetail, lines }`.

**Rationale**: `apps/backend/AGENTS.md` names `fulfillment` as the week-8 module and forbids
reaching another module's tables. The functions write `orders` and `order_items` as the
database's own transitions; the TypeScript in `fulfillment` never queries `orders`.

**Alternatives considered**:

- **Everything in `orders`.** Rejected: weeks 9 and 10 add review, packing, and resolution, and
  `orders.admin.controller.ts` already carries eleven routes.
- **Preparation fields read by `fulfillment` directly from `orders`.** Rejected: breaks the
  module rule for one column pair.

## R3. Concurrency: the order row lock decides

**Decision**: Each public function starts with week 7's `order_for_action(order_id, NULL)`, which
reads the order `FOR UPDATE` under RLS. `record_pick` first reads the line (under RLS) to find
its order, then locks the order, then re-reads the line.

- Two starts: the second waits, re-reads `InFulfillment`, and raises
  `preparation_already_started`.
- Two picks on one line: the second sees the first's record and raises `line_already_picked` or
  `line_not_open`.
- Start against cancel, pick against cancel, takeover against pick: one after another.

No inventory row is locked: nothing this week reads or writes stock.

**Rationale**: Scenario 6's "second start rejected" and SC-002. The lock is the same one every
week-7 action takes, so actions from both weeks serialise on one order.

**Alternatives considered**: a conditional `UPDATE … WHERE order_status = 'Ready'` without a
lock. Rejected: it does not serialise with week 7's cancel, and the refusal would not know
whether the order was started or cancelled.

## R4. No `expectedUpdatedAt` on start, takeover, or pick

**Decision**: The three routes take no `expectedUpdatedAt`. The functions call
`order_for_action(id, NULL)`. The state checks decide every repeat.

**Rationale**:

- Start: the status check already refuses the second start (R3).
- Takeover: spec US4 scenario 5 requires two concurrent takeovers to both apply; a stale check
  would refuse the second.
- Pick: a preparer records lines in quick succession; a stale check would refuse a pick whenever
  the screen had not yet refetched after the previous one, with no safety gain, since a line's
  own state (open, already picked) decides.

Week 7's R12 needed the stale check because two moderators could act on different, compatible
fields of one order. Here each action is guarded by the exact state it changes.

**Alternatives considered**: the week-7 body shape for uniformity. Rejected for the takeover
conflict above.

## R5. "Picked" is final: a partial unique index

**Decision**: `CREATE UNIQUE INDEX picking_records_one_picked ON picking_records (store_id,
order_item_id) WHERE status = 'Picked'`. `record_pick` refuses `line_already_picked` before the
insert; the index is the last guard.

A line may later collect a second "short" record after week 9 returns it to `Open`; a "picked"
record can follow a "short" one then. Only a second "picked" is impossible.

**Rationale**: Clarification Q2. Week 9's review relies on one picked record per line.

**Alternatives considered**: one picking record per line of any status. Rejected: week 9's
"return to open" then needs to delete or overwrite a record, which append-only forbids.

## R6. One open discrepancy case per line

**Decision**: `CREATE UNIQUE INDEX stock_discrepancies_one_open ON stock_discrepancies (store_id,
order_item_id) WHERE status = 'Open'`, and a CHECK `btrim(reason) <> ''`. A short pick needs an
`Open` line, and a held line cannot be picked, so the function never meets an open case on the
line it holds; the index guards any other path.

The case's `variant_id` is the line's `variant_id`, set by the function. `expected_quantity` is
the line quantity and `actual_quantity` the picked quantity (E-19).

**Rationale**: §7.6 steps 1 and 3; week 9 resolves exactly one case per hold.

**Alternatives considered**: no index, relying on the line state. Rejected: cheap to guard, and
week 9 adds other writers.

## R7. Grants: picking records insert-only, discrepancies resolution-only

**Decision**:

- `REVOKE UPDATE ON picking_records FROM orderflow_app` (the week-2 loop granted every column).
  No DELETE was granted.
- `REVOKE UPDATE ON stock_discrepancies FROM orderflow_app`, then
  `GRANT UPDATE (status, resolved_by, resolved_at, resolution) ON stock_discrepancies TO
  orderflow_app`.

`append-only.db-spec.ts` gains `picking_records`; `fulfillment-rules.db-spec.ts` checks that
`expected_quantity`, `actual_quantity`, `reason`, and `reported_by` cannot change.

**Rationale**: FR-010 and constitution IV: the shelf count a preparer recorded is evidence. The
case's facts are evidence too; only its resolution moves (week 9).

**Alternatives considered**: leaving the grants for week 9. Rejected: this week is the first to
write both tables.

## R8. History rows

**Decision**: every row has `changed_by = actor`.

| Action | `subject` | `field` | `old_status` | `new_status` | `reason` |
|---|---|---|---|---|---|
| Start | `Order` | `status` | `Ready` | `InFulfillment` | null |
| Takeover | `Order` | `preparer` | previous preparer's user id | actor's user id | null |
| Pick | `Line` | `picking` | expected quantity | `Picked` or `Short` | picked quantity |
| Hold | `Line` | `status` | `Open` | `Held` | `short_pick` |

The preparer's reason is stored on the discrepancy case only.

**Rationale**: E-08 lets the takeover share the history table through `field`. Week 7 already
put counts in `old_status`/`reason` for `reservation` rows. User ids are not personal data in
Sentry's sense and are resolved to emails for display, as `changed_by` is.

**Alternatives considered**: no history row per pick, reading picks from `picking_records` in
the timeline. Rejected: the order register would then read a `fulfillment` table (R2).

## R9. "Ready since" orders the list

**Decision**: `readyAt` is the `created_at` of the newest `Order`/`status` history row with
`new_status = 'Ready'`, through a lateral subquery on the existing
`(store_id, order_id, created_at)` index. The list orders by `readyAt`, then `order_number`.
It shows number, customer name, active line count, piece count, deposit status, and `readyAt`
(time waiting is derived on the screen). Paged at 25 like the register.

**Rationale**: spec Assumptions: the customer who waited longest is served first. Every `Ready`
order has that row since week 7.

**Alternatives considered**: `orders.updated_at` or `created_at`. Rejected: `updated_at` moves on
other actions, and `created_at` ignores how long confirmation took.

## R10. Cancellation during preparation

**Decision**: Week 7's `cancel_order_steps` is unchanged. It already accepts `InFulfillment`,
cancels `Open` and `Held` lines, and releases their reservations. Picking records stay. An open
discrepancy case stays `Open`: the shelf count is still wrong after the order ends, and week 9's
resolution (adjustment or "line cancelled") closes it.

**Rationale**: BR-03 (cancellation releases; the investigation does not), BR-06 (no automatic
adjustment).

**Alternatives considered**: resolving the case as `LineCancelled` inside cancellation. Rejected:
it would close a stock question without anyone with `inventory.resolve_discrepancy` looking.

## R11. Screen actions are derived in shared code

**Decision**: `packages/shared/src/status/preparation.ts`:

```text
preparationActions({ orderStatus, preparerId }, me, permissions) → Set<'start' | 'takeOver' | 'pick'>
linePickable({ lineStatus, picked }) → boolean
```

`start` on `Ready`; `takeOver` on `InFulfillment` when `preparerId !== me`; `pick` on
`InFulfillment` when `preparerId === me`. All need `fulfillment.pick`. The functions remain the
authority.

**Rationale**: same split as week 7's `orderActions` (FR-024).

## R12. The order detail shows the preparer and the new events

**Decision**: `OrderDetail.preparation: { by: { id, email }, since } | null`, from
`preparation_started_by/at` (null before the first start). New `TimelineEvent`s:
`preparation_taken_over` (from/to resolved to emails), `line_picked`, `line_short`, and
`line_held`. The start stays `status_changed` (`Ready` → `InFulfillment`).

## R13. Refusal codes and HTTP answers

**Decision** (contracts/database.md § Refusal codes):

| Code | HTTP |
|---|---|
| `order_not_found`, `line_not_found` | 404 `order_not_found` / `line_not_found` |
| `order_not_ready` | 409 |
| `preparation_already_started` | 409, body carries `preparation` |
| `order_not_in_fulfillment` | 409 |
| `already_current_preparer` | 409 |
| `not_current_preparer` | 409 |
| `line_not_open` | 409 |
| `line_already_picked` | 409 |
| `picked_above_quantity` | 400 `invalid_input`, `fields.pickedQuantity = above_quantity` |
| `reason_required` | 400 `invalid_input`, `fields.reason = required` |

Zod checks the shape first (`pickedQuantity` an integer 0–999, `reason` up to 200 characters);
whether a reason is needed depends on the line quantity, which only the database knows, so the
function raises `reason_required`.

## R14. Tests

**Decision**:

- `scenario-06-ready-list.db-spec.ts` (new, not skipped): three `Ready` orders; A starts order 1
  and picks line 1; a short pick on order 1 line 2 holds it with a case and keeps its
  reservation; order 2 is started and picked by B, order 3 stays `Ready` and startable; B's
  second start of order 1 is refused; B takes over order 1 and line 1's record still names A.
- `fulfillment-rules.db-spec.ts`: each refusal code, the two indexes, the reason CHECK, the
  grants (R7) with `asApp`, unchanged `inventory`/`inventory_reservations`/`stock_movements`,
  concurrent starts (two connections), a foreign id under RLS.
- `operations.ts`: `startPreparation` wired; `takeOverPreparation` and `recordPick` added.
  Scenarios 8 and 9 stay skipped (weeks 9–10 helpers still throw).

## R15. Frontend

**Decision**:

- Routes `fulfillment` (ready list) and `fulfillment/orders/:id` (preparation), lazy in
  `admin-routes.tsx`; a nav item shown with `fulfillment.pick`.
- The preparation page shows the order header (number, badge, preparer, since), the lines with
  their status, latest picking record, and open case, and per line a pick form: quantity
  defaulting to the line quantity; when lower, a required reason field appears.
- The order detail in `features/admin/orders` shows the preparer and links to
  `/fulfillment/orders/:id`.
- The badge component the two features share moves from `features/admin/orders/components/` to
  `src/components/` (AGENTS.md: a feature never imports another).
