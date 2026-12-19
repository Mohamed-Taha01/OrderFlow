# Research: Fulfillment Close

Phase 0 for [plan.md](./plan.md). The spec has no open question (spec.md Clarifications, plan.md
E-20). Each entry records one design decision: what was chosen, why, and what was rejected.

## R1. Six database functions, in the week-7 and week-8 shape

**Decision**: Every state change this week is a public PL/pgSQL function
(contracts/database.md):

| Function | Resolution / action |
|---|---|
| `review_line(line, actor)` | review "passed" |
| `pack_line(line, actor)` | packing |
| `return_held_line(line, actor)` | "returned to open", or the later return of a line held after "partial shipment" |
| `adjust_held_line(line, actor, quantity, reason)` | "adjusted" |
| `agree_partial_shipment(line, actor, note)` | "partial shipment" |
| `cancel_held_line(line, actor, reason, disposition, disposition_note)` | "line cancelled", or the later cancel of a line held after "partial shipment" |

All are `SECURITY INVOKER`, `SET search_path = public`, run as `orderflow_app` under the caller's
`app.store_id`, take no store argument, and raise `check_violation` with a named `CONSTRAINT`, as
weeks 7 and 8 do. Two internal helpers:

- `line_for_action(line) → order_items`: reads the line under RLS (`line_not_found`), locks its
  order with week 7's `order_for_action(order, NULL)`, re-reads the line, and returns it.
- `resolve_case(case, actor, resolution, note)`: the one `UPDATE` that closes a case.

`fulfillment.service.ts` runs one `SELECT fn(...)` inside `withTenant` and answers with the fresh
preparation view, exactly as week 8's `run`.

**Rationale**: plan.md §6 puts every line transition in a database function; constitution I names
"picking exceptions" among the one-transaction operations. The scenario tests call the real
operation (E-06).

**Alternatives considered**:

- **One `resolve_discrepancy(line, resolution, …)` function.** Rejected: each resolution has its
  own arguments and its own second permission. One function per resolution gives one route per
  resolution, and the permission guard can check both boxes before the function runs (R4).
- **Service transactions with Prisma.** Rejected for the reasons weeks 7 and 8 gave.

## R2. Concurrency: the order row lock, then stock in variant order

**Decision**: Every function starts with `line_for_action`, so every action on an order, from
weeks 7, 8, and 9, serialises on that order's row.

- Two resolutions of one case: the second waits, re-reads the case as `Resolved`, and raises
  `case_not_open` (SC-002).
- `adjust_held_line` inserts its movement after the order lock; the week-3 trigger then locks the
  variant's `inventory` row. `cancel_held_line` locks the variant's `inventory` row before
  releasing the reservation, as week 7's `cancel_order_steps` does after its deadlock fix
  (`…_cancel_locks_stock_in_variant_order`). One line has one variant, so there is no ordering
  between variants to get wrong.
- No `expectedUpdatedAt`: each action is guarded by the exact state it changes (week 8 R4).

**Rationale**: the order lock is the one every earlier transition takes. A goods receipt or a
general adjustment on the same variant takes only the `inventory` row lock, and the week-1 CHECK
`physical_quantity >= reserved_quantity` decides at the moment of each write.

## R3. What each resolution does

**Decision** (spec Clarifications, E-20):

| Resolution | Order must be | Case | Line | Stock | Reservation |
|---|---|---|---|---|---|
| returned to open | `InFulfillment` | resolved `ReturnedToOpen` | `Held` → `Open` | — | stays |
| adjusted | `InFulfillment` | resolved `Adjusted` | `Held` → `Open` | `Adjustment` movement | stays |
| adjusted | `Cancelled` | resolved `Adjusted` | stays `Cancelled` | `Adjustment` movement | already released |
| partial shipment | `InFulfillment`, another line not `Cancelled` | resolved `PartialShipment`, note stored | stays `Held` | — | stays |
| line cancelled | `InFulfillment` | resolved `LineCancelled` | `Held` → `Cancelled` | — | released once |
| line cancelled | `Cancelled` | resolved `LineCancelled` | stays `Cancelled` | — | already released |

And on a `Held` line whose last case is resolved `PartialShipment` (no open case):

- `return_held_line`: `Held` → `Open`; nothing else.
- `cancel_held_line`: `Held` → `Cancelled`, reservation released once.

A `Held` line always has either an open case or a case resolved `PartialShipment`: a short pick
opens one (week 8), and every other resolution moves the line out of `Held`.

**Rationale**: E-20, and week 8 R10: a case outlives its order's cancellation because the shelf
is still wrong.

**Alternatives considered**: refusing every resolution on a cancelled order. Rejected: the case
would stay open forever, and the dashboard (week 11) would count it.

## R4. Two permission boxes on one route

**Decision**: `@RequirePermission(...keys)` becomes variadic: the member needs every key.
`PermissionGuard` logs one denial row for the first missing key, then refuses with 403. The
read route takes `@RequireAnyPermission(...keys)`: one key is enough; with none, the denial row
names the first key.

| Route | Keys |
|---|---|
| review | `fulfillment.review` |
| pack | `fulfillment.pack` |
| return, partial shipment | `inventory.resolve_discrepancy` |
| adjust | `inventory.resolve_discrepancy`, `inventory.adjust` |
| cancel line | `inventory.resolve_discrepancy`, `orders.cancel` |
| preparation view | any of `fulfillment.pick`, `fulfillment.review`, `fulfillment.pack`, `inventory.resolve_discrepancy` |

A disposition in the cancel body also needs `orders.deposit`, checked in the service with
`PermissionDenialService.require`, as week 7's cancellation does: whether it is needed depends on
the body.

The ready list, start, takeover, and pick keep `fulfillment.pick`; the controller-level decorator
moves onto those four handlers.

**Rationale**: plan.md §10 names a box per action, and §7.6 needs two for "adjusted" (§9 rule
11) and for "line cancelled" (§8: a fulfillment employee without cancel permission cannot
cancel). A reviewer or packer must open the preparation page without `fulfillment.pick`.

**Alternatives considered**: checking the second box inside the service. Rejected: it is always
needed for that route, so the guard is the right place, and the denial is written before any
transaction opens.

## R5. Review and packing on the line

**Decision**: the week-1 columns `review_result`, `reviewed_by`, `reviewed_at`, `packed_by`,
`packed_at` on `order_items` hold them (no new column).

- `review_line` requires: order `InFulfillment`; line `Open`; a `Picked` record exists (week 8 R5
  makes it unique); not yet reviewed; and, when `stores.require_different_reviewer` is on, actor ≠
  `orders.preparation_started_by`. It sets `review_result = 'Passed'`, `reviewed_by`,
  `reviewed_at`.
- `pack_line` requires: order `InFulfillment`; line `Open`; reviewed; not yet packed. It sets
  `packed_by`, `packed_at`.
- Neither is tied to the current preparer (spec Assumptions).

Database guards, in the migration:

- CHECK `order_items_review_fields_check`: the three review columns are all null or all set, and
  `review_result = 'Passed'`.
- CHECK `order_items_packing_fields_check`: the two packing columns are both null or both set.
  "Set only when reviewed" was already week 1's `order_items_packed_after_review_check`.
- Trigger `order_items_progress_once` (`BEFORE UPDATE OF` those five columns): once set, a value
  never changes or returns to null (constitution IV, FR-021).

A reviewed line never returns to `Held`: a short pick needs a line with no `Picked` record, and a
reviewed line has one. So "reviewed" and "packed" never need clearing.

**Rationale**: §6.2 "review and packing are actions on an `Open` line; each stores the employee
and the time"; BR-08, BR-09; E-20 "passed" only.

**Alternatives considered**: a text column without a CHECK. Rejected: E-20 fixes one value, and
the database is where such rules live (constitution III spirit, E-04).

## R6. The case: resolved once, with its note

**Decision**:

- New nullable column `stock_discrepancies.resolution_note text` (additive, allowed by E-01):
  the customer agreement note for "partial shipment". The adjustment's reason lives on its stock
  movement, and the cancellation's reason on its history rows, as in week 7.
- CHECK `stock_discrepancies_resolution_note_check`: `resolution = 'PartialShipment'` ⇔
  `resolution_note` non-blank. "Open ⇔ no resolution" was already week 1's
  `stock_discrepancies_resolution_check`, so the new rule takes another name.
- Trigger `stock_discrepancies_resolve_once`: an update of a row whose old `status` is
  `Resolved` is refused (`case_not_open`).
- Grant: `UPDATE (resolution_note)` added to week 8's resolution-column grant.

**Rationale**: FR-002 and constitution IV: a resolved case is evidence. The agreement note
belongs to the case it closes; week 10's shipment stores its own agreement note (§7.7).

**Alternatives considered**: the note in the history row's `reason`. Rejected: the case view
would then read history to show its own decision.

## R7. The adjustment references its case

**Decision**: `adjust_held_line` inserts one `stock_movements` row: `movement_type =
'Adjustment'`, the signed `quantity` (non-zero, |q| ≤ 100,000, as week 3), `reason`,
`reference_type = 'StockDiscrepancy'`, `reference_id` = the case, `created_by` = actor. The
week-3 trigger applies it to the default warehouse balance; the week-1 CHECK refuses physical
below reserved, which the function reports as `adjustment_below_reserved`.

**Rationale**: §7.6 step 6, §9 rules 10 and 11. Reusing the week-3 trigger keeps one path for
every change to physical quantity (week 3 SC-003: physical equals the ledger sum).

**Alternatives considered**: calling the week-3 service adjustment and then the function.
Rejected: two steps that must commit together are one function.

## R8. Cancelling a held line

**Decision**: `cancel_held_line`:

1. If every other line of the order is `Cancelled` (this is the last line), it delegates to week
   7's `cancel_order_steps(order, actor, reason, disposition, note)`, which already checks the
   deposit disposition, releases the reservation once, cancels the line and the order, and writes
   every history row; then it resolves the open case, if any, as `LineCancelled`.
2. Otherwise it locks the variant's `inventory` row, releases the line's `Active` reservation
   (history `Reservation` / `status` `Active` → `Released`), moves the line `Held` → `Cancelled`
   (history), and resolves the open case, if any, as `LineCancelled`. A disposition is refused
   (`disposition_not_allowed`): the order stays.

A line with a `Shipped` sibling cannot exist before week 10; week 10 adds the
`OutForDelivery` branch of §8 to this function.

**Rationale**: §8 "cancelling one line releases only that line's quantity; when the last
remaining line is cancelled and nothing has shipped, the order becomes `Cancelled`"; E-18 put
single-line cancellation after `Ready` in this week. Reusing `cancel_order_steps` keeps one
whole-order path.

## R9. History rows

**Decision**: every row has `changed_by = actor`.

| Action | `subject` | `field` | `old_status` → `new_status` | `reason` |
|---|---|---|---|---|
| Review | `Line` | `review` | null → `Passed` | null |
| Packing | `Line` | `packing` | null → `Packed` | null |
| Case resolved | `Line` | `discrepancy` | `Open` → resolution | null |
| Adjustment | `Line` | `stock_adjustment` | null → signed quantity | null |
| Return | `Line` | `status` | `Held` → `Open` | null |
| Line cancel | `Line` | `status` | `Held` → `Cancelled` | the reason |
| Release | `Reservation` | `status` | `Active` → `Released` | the reason |

The adjustment reason stays on the movement and the agreement note on the case. The cancel reason
goes to history as in week 7.

**Rationale**: the register's timeline reads history only (week 8 R8). Each row names the case's
line, so the timeline shows which line moved.

## R10. The preparation view grows; the screen derives actions in shared code

**Decision**:

- `PreparationLineView` gains `review: { by, at } | null`, `packing: { by, at } | null`, and
  `case: DiscrepancyView | null`, which is the open case or, failing that, the latest resolved
  one. `DiscrepancyView` gains `status`, `resolution`, `resolvedBy`, `resolvedAt`, `note`. The
  week-8 field `openDiscrepancy` becomes `case`.
- A line with an open case also carries `stock: { physical, reserved, available }` from the new
  `InventoryService.balancesIn(tx, storeId, variantIds)` (FR-026). The `inventory` module
  exports that service; `fulfillment` imports it, so it never reads `inventory` directly.
- `PreparationView` gains `reviewerMustDiffer: boolean` from the store.
- `packages/shared/src/status/preparation.ts` gains
  `lineActions(order, line, me, permissions, reviewerMustDiffer) → Set<LineAction>` with
  `LineAction = 'pick' | 'review' | 'pack' | 'return' | 'adjust' | 'agreePartial' | 'cancelLine'`,
  mirroring R3 and R5. `linePickable` folds into it. The functions stay the authority.

**Rationale**: FR-025, FR-026; the same split as weeks 7 and 8.

## R11. The order detail and timeline

**Decision**: new `TimelineEvent`s: `line_reviewed`, `line_packed`, `discrepancy_resolved`
(`to` = resolution), `stock_adjusted` (`to` = signed quantity). A return or cancellation is the
existing `status_changed` on a line; a release is the existing `released`. The order detail's
`lines` gain `reviewed` and `packed` flags for the register. `editable` already reads
`Draft`/`AwaitingConfirmation` only (week 6), so the edit block needs no change there.

## R12. The edit block after `Ready` is already enforced: verify, do not rebuild

**Decision**: no new rule. What exists:

- Database: week 6's `orders_details_frozen` and `order_items_frozen` triggers refuse customer,
  address, line content, and new lines for every status other than `Draft` and
  `AwaitingConfirmation` (E-17), so `InFulfillment`, `Cancelled`, and week 10's statuses are
  covered.
- API: `manual-order-rules.ts` refuses with 409 `order_locked`.
- Screen: `OrderDetail.editable` hides the edit actions and the form route redirects.

This week adds the missing tests: scenario 11 runs its locked edits on `InFulfillment` as well as
`Ready` (FR-031), the API e2e refuses an edit on an `InFulfillment` order, and the detail page
test shows the "correction is cancellation plus a new order" notice for it. The progress columns
this week writes (status, review, packing) are not in the frozen list; scenario 11's "keeps line
status, review, and packing writable" case already proves it.

**Rationale**: FR-017–FR-019 are met by week 6; the gap is coverage of the later statuses.

## R13. Refusal codes and HTTP answers

**Decision** (contracts/database.md § Refusal codes): week 8's codes are reused
(`order_not_found`, `line_not_found`, `order_not_in_fulfillment`, `line_not_open`). New:

| Code | HTTP | When |
|---|---|---|
| `line_not_held` | 409 | return, adjust, partial, cancel on a line not `Held` (and not a cancelled line with an open case) |
| `case_not_open` | 409 | resolving an already resolved case |
| `line_not_picked` | 409 | review without a `Picked` record |
| `line_already_reviewed` | 409 | |
| `reviewer_is_preparer` | 409 | different-reviewer setting on |
| `line_not_reviewed` | 409 | packing before review |
| `line_already_packed` | 409 | |
| `nothing_else_to_ship` | 409 | partial shipment on the only line not `Cancelled` |
| `resolution_not_allowed` | 409 | return or partial shipment on a cancelled order |
| `adjustment_below_reserved` | 409 | the CHECK on `inventory` |
| `disposition_required`, `disposition_not_allowed` | 409, as week 7 | |

Zod checks the shape first: `quantity` a non-zero integer within ±100,000, `reason` and `note`
1–200 characters, `disposition` from the week-7 enum.

## R14. Tests

**Decision**:

- `scenario-07-stock-discrepancy.db-spec.ts` (new): a short pick holds the line; the order stays
  `InFulfillment`; the reservation stays; no movement is written; an adjustment below reserved is
  refused with nothing written; an allowed adjustment writes one movement referencing the case,
  resolves it, and returns the line to `Open`; the line can then be picked.
- `scenario-10-review.db-spec.ts` (new): review by a member without the box is refused by the
  API with a denial row (the box is a guard, so this part is an API e2e case named after the
  scenario); the preparer reviews with the box; with `require_different_reviewer` on, the
  preparer is refused and a colleague is accepted.
- `fulfillment-close-rules.db-spec.ts`: every refusal code, every R3 row, the CHECKs, the
  resolve-once and progress-once triggers, concurrent resolutions (two connections), a foreign id
  under RLS, nothing written to stock by review, packing, return, or partial shipment.
- `scenario-11-edit-around-confirmation.db-spec.ts`: the locked edits also run on
  `InFulfillment`.
- `operations.ts`: `reviewAndPackLine` wired (scenario 8 stays skipped until week 10).
- API e2e `fulfillment.e2e-spec.ts` extended; `scenario-12-tenant-isolation.e2e-spec.ts`
  extended to the six routes.
- Playwright `e2e/fulfillment-close.spec.ts`: short pick → adjust → pick → review → pack.

## R15. Frontend

**Decision**: on the preparation page, each line card shows its review, packing, and case, and
the actions from `lineActions`:

- review and pack: one button each;
- a held line with an open case: a resolve panel with the case facts, the variant's physical,
  reserved, and available quantities, and four choices; adjust asks for a signed quantity and a
  reason, partial shipment for the agreement note, cancel for a reason (and a disposition when
  the order has a received deposit and this is the last line);
- a held line after partial shipment: return and cancel.

The route is reachable by any of the four boxes in R4; the nav item stays on `fulfillment.pick`,
and reviewers reach the page from the order detail's link, which shows for any of the four boxes.
Text is in `features/admin/fulfillment/messages.ts`.
