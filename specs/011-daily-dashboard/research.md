# Research: Daily Dashboard and Store Settings

Decisions taken while planning `specs/011-daily-dashboard`. Each has a decision, its rationale,
and what was rejected.

## R1. One definition per counter, shared by the count and the list

**Decision**: The six order counters are named **queues** in `packages/shared`:
`ORDER_QUEUES = ['awaiting_confirmation', 'awaiting_deposit', 'ready', 'in_fulfillment',
'on_hold', 'out_for_delivery']`. In the backend, one function `queuePredicate(queue)` in
`modules/orders/order-queues.ts` returns the SQL condition for a queue. The dashboard count and
the order list's new `queue` filter both use it.

| Queue | Condition on `orders o` |
|---|---|
| `awaiting_confirmation` | `o.order_status = 'AwaitingConfirmation' AND o.deposit_status <> 'AwaitingTransfer'` |
| `awaiting_deposit` | `o.order_status = 'AwaitingConfirmation' AND o.deposit_status = 'AwaitingTransfer'` |
| `ready` | `o.order_status = 'Ready'` |
| `in_fulfillment` | `o.order_status = 'InFulfillment'` |
| `on_hold` | `o.order_status NOT IN ('Delivered','Cancelled') AND EXISTS (held line of o)` |
| `out_for_delivery` | `o.order_status = 'OutForDelivery'` |

**Rationale**: SC-001 says each counter equals the length of the list it opens. If both run the
same predicate, they cannot drift. `deposit_status = 'AwaitingTransfer'` is exactly "requested
and not received" (§6.4). A deposit request is only possible before confirmation, so
`awaiting_deposit` needs nothing more.

**Alternatives rejected**:
- Counting by the staff badge (§6.5): it picks one label per order, so partially shipped and
  delivery-failed orders would fall into no counter (spec Assumptions).
- Expressing "awaiting deposit" and "on hold" with more list parameters (`deposit=`,
  `held=true`): the dashboard link would then rebuild the rule in the browser.

## R2. Counting in one query

**Decision**: `OrderRegisterService.queueCounts(tx, storeId)` runs one statement:
`SELECT COUNT(*) FILTER (WHERE <predicate>) AS <queue>, … FROM orders o WHERE o.store_id = $1 AND
o.order_status IN ('AwaitingConfirmation','Ready','InFulfillment','OutForDelivery')`. The held-line
`EXISTS` uses `order_items (store_id, order_id)`, which is already indexed.

**Rationale**: One scan of the store's open orders through `orders (store_id, order_status,
created_at)`. Closed orders (`Delivered`, `Cancelled`, `Draft`) are skipped by the index. This
meets SC-002 (2 s at 10,000 orders) without a new index or a stored counter.

**Alternatives rejected**: six separate counts (six round trips in one transaction); counters kept
in a table and updated by triggers (a second source of truth, and every transition function would
have to keep it right).

## R3. Low stock is counted and listed per variant

**Decision**: A variant is low when the variant and its product are both `Published`, and its
available quantity is at or below the store's `low_stock_threshold`. Available means
`COALESCE(physical, 0) − COALESCE(reserved, 0)` from the default warehouse's `inventory` row.
`InventoryService` gains:
- `lowStockCount(tx, storeId, threshold)`: the count;
- `lowStock(member, page)`: the list, 25 to a page, lowest available first, then product name,
  size, color.

A new route `GET /api/admin/stock/low` serves the list. The admin gets a new page at `/stock/low`
in the products feature, which already owns the receipt page.

**Rationale**: The counter counts variants (§13.2). The product list counts products, so it
cannot match (SC-001). It is the same rule as the storefront's `stockLabel` (`quantity <=
threshold`, week 4), so the two screens never disagree about a variant.

**Alternatives rejected**:
- A `lowStock=true` filter on the product list: one product with three low variants would show
  as one row against a count of three.
- Showing the low variants inline on the dashboard: the dashboard is counters only (FR-008).

## R4. A `dashboard` module that owns no table

**Decision**: `modules/dashboard` holds `dashboard.admin.controller.ts`
(`GET /api/admin/dashboard`) and `dashboard.service.ts`. The service opens one `withTenant` and
calls three exported services inside it:
- `StoresService.orderSettings(tx, storeId)` for the threshold;
- `OrderRegisterService.queueCounts(tx, storeId)`;
- `InventoryService.lowStockCount(tx, storeId, threshold)`.

**Rationale**: AGENTS.md names `dashboard` as week 11's module. A module reaches another module
through its exported service, never through its tables. One transaction gives one consistent
snapshot of all seven numbers.

**Alternatives rejected**:
- Counting inside `orders`: the low-stock count belongs to inventory.
- The dashboard reading `orders` and `inventory` directly: that breaks the module rule.

## R5. Who sees what

**Decision**: `GET /api/admin/dashboard` needs an active member and no permission box. Every
counter links: the order list (`GET /api/admin/orders`) and the low-stock list are open to every
active member, as the product and order lists already are.

**Rationale**: FR-007. The counts reveal no customer data. Staff of every role use them to pick up
the next piece of work.

## R6. Settings routes live in `stores`

**Decision**: `modules/stores/settings.admin.controller.ts` exposes `GET /api/admin/settings`
and `PATCH /api/admin/settings`, both under `@RequirePermission('settings.manage')` on the
controller class. `StoresService` gains `settings(member)` and `updateSettings(member, input)`.
The update runs in `withTenant(member.storeId)`, so the existing `stores_update` RLS policy
(`id = app_store_id()`) is a second guard. The body is partial; at least one field is required.
The answer is the whole settings view.

**Rationale**: The settings are columns of `stores`, which this module owns. The store comes from
`@Member()` (FR-016). `PermissionGuard` already refuses with 403 and writes the denial row
(FR-015). The `orderflow_app` role already has UPDATE on these columns (`*_app_role` grants every
column except ids, `store_id`, and `store_code`), so no grant change is needed.

**Alternatives rejected**:
- `PATCH /api/admin/stores/:id`: a store id in the path breaks the AGENTS.md rule.
- A separate `settings` module: that would be a second owner of `stores`.

## R7. Concurrent saves: the last write wins

**Decision**: No version check. `stores` has no `updated_at`, and the three values are
independent. The PATCH writes only the fields it carries, so two members changing different fields
both keep their change.

**Alternatives rejected**: `expectedUpdatedAt` as on orders. That needs a new column for a
conflict a store of a few people will hardly see (spec Edge Cases).

## R8. Validation of the settings

**Decision**: `storeSettingsUpdateSchema` in `packages/shared/src/store.ts`:
- `shippingFee`: `moneySchema`, the price rule (≥ 0, two decimals, at most 10 integer digits);
- `lowStockThreshold`: an integer from 0 to 1000;
- `requireDifferentReviewer`: a boolean.

Each field is optional, and the object is refused when empty (`no_change`). A hand-written
migration `store_settings_limits` adds `CHECK (low_stock_threshold <= 1000)`. The existing CHECKs
already cover a fee ≥ 0 and a threshold ≥ 0.

**Rationale**: The form and the API use one schema (FR-014). The database guards the bound too,
as it does every other store value.

## R9. The fee change needs no new behavior

**Decision**: Nothing new in checkout or manual orders. The quote and checkout read `shipping_fee`
per request (`resolvePublic`). Checkout already refuses an old quote with `fee_changed`
(`checkout-rules.ts`). Manual orders read `orderSettings` in their own transaction. Existing orders
hold a copy of the fee. Tests prove it (FR-011): an API e2e changes the fee between a quote and a
checkout, and between two manual orders.

## R10. The threshold reaches the storefront without a cache

**Decision**: Nothing new. `resolvePublic` reads `low_stock_threshold` on every storefront
request, and no store data is cached (no cache module in use). The next storefront load shows the
new label.

## R11. Refreshing the counters

**Decision**: TanStack Query `useDashboard()` with `refetchInterval: 60_000`,
`refetchOnWindowFocus: true`, and `staleTime: 0`. There is no realtime event.

**Rationale**: FR-006 asks for a refresh within one minute. The realtime gateway carries no
business events yet, and adding them to every transition is not worth it for a handful of staff.

## R12. The admin home becomes the dashboard

**Decision**: The index route renders `features/admin/dashboard/dashboard-page.tsx`, showing the
seven counters and then the store address card. The address card moves from
`features/admin/stores/store-home-page.tsx` to `components/store-address-card.tsx`, and the old
page is removed. The first nav item is renamed "Dashboard" / "لوحة التحكم". "Settings" /
"الإعدادات" is added at the end of the nav when the member holds `settings.manage`.

**Rationale**: A feature imports from `components`, not from another feature. The dashboard
replaces the welcome page rather than sitting beside it.

## R13. The order list shows the queue

**Decision**: `orderListQuerySchema` gains `queue: z.enum(ORDER_QUEUES).optional()`. It combines
with the other filters by AND. The orders page reads `?queue=` from the address and shows it as a
removable chip above the list, labelled like its counter. Picking a status filter leaves the queue
in place. The chip's × removes it.

## R14. Scenario 10 through the screen

**Decision**:
- `test/db/scenario-10-review.db-spec.ts` stays as it is: it already sets the column and proves
  the rule.
- A new API e2e `settings.e2e-spec.ts` covers the setting through the route: change it through
  `PATCH /api/admin/settings`, then the preparer's review is refused, another reviewer passes, and
  turning it off lets the preparer review. It also covers fee, threshold, validation, 403 with the
  denial row, and scenario 12 for both routes.
- Playwright `e2e/daily-dashboard.spec.ts` turns the setting on from the settings screen and sees
  the review refused (SC-004), and checks that each counter opens a list of its length (SC-001).

## R15. Timing check for SC-002

**Decision**: `quickstart.md` gives a SQL seed (10,000 orders, 2,000 variants) for a local
database and times `GET /api/admin/dashboard`. There is no automated performance test; the query
plan is checked once with `EXPLAIN ANALYZE` while implementing.
