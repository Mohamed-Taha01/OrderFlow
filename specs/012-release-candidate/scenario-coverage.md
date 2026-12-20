# Scenario Coverage: plan.md §17 scenarios 1–15

**Feature**: `012-release-candidate` | **Tasks**: T036, T037 | **Date**: 2026-12-20

Each row names the file and the `it`/`test` that asserts the scenario's sentences, per layer. Paths:
database = `apps/backend/test/db/`, API = `apps/backend/test/`, browser = `e2e/`. The layer that
owns a rule is in bold (FR-021): database for stock and status rules, API for routes and isolation,
browser for user flows.

No test in these suites is skipped: `db/scenario-files.db-spec.ts` fails on any `describe.skip`,
`it.skip`, `test.skip`, `xit(`, `xdescribe(`, `test.fixme`, or `todo` (T035).

## 1. Successful storefront order

| Sentence | Layer | File › test |
|---|---|---|
| Guest selects size and color, adds to cart, checks out | **browser** | `scenario-01-storefront-order.spec.ts` › a guest orders from the Arabic storefront and keeps the order number; `full-order-cycle.spec.ts` step 1 (two sizes) |
| The phone is stored as `+20` | **API** | `scenario-01-storefront-order.e2e-spec.ts` › stores the order complete, priced by the store, with history and no reservation (`+201012345678`) |
| Appears in admin with its number and the snapshot | API, browser | `scenario-01-storefront-order.e2e-spec.ts` › appears in the admin list and detail with its number and the variant snapshot; browser test above, step 6 |
| No reservation exists yet | **API**, browser | same API test (no reservation, no stock change); `full-order-cycle.spec.ts` (reserved 0 before confirmation) |

## 2. Confirmation and reservation

| Sentence | Layer | File › test |
|---|---|---|
| Reserved +1 once, available −1, order `Ready` | **database** | `scenario-02-confirmation-reservation.db-spec.ts` › reserves once, makes the order Ready, and ignores a second confirmation |
| A second confirmation does not reserve again | **database**, API | same; `order-confirmation.e2e-spec.ts` › refuses a repeat as not awaiting confirmation, and an old view as stale |
| Through the screens | browser | `shipping-and-tracking.spec.ts` (confirmed with no deposit → `جاهز للتجهيز`) |

## 3. Deposit

| Sentence | Layer | File › test |
|---|---|---|
| Stays `AwaitingConfirmation`, nothing reserved | **database**, API | `scenario-03-deposit.db-spec.ts` › waits for the deposit before reserving, then reserves and sets the balance due; `order-confirmation.e2e-spec.ts` › waits for the deposit, then reserves on receipt and sets the balance due |
| Received → reserved, `Ready`; balance = total − deposit | **database**, API | same two tests |
| Through the screens | browser | `order-confirmation.spec.ts` › a moderator records calls, takes a deposit, reserves, and cancels; `full-order-cycle.spec.ts` step 2 (reserved 1, available 4, physical 5 per line) |

## 4. Race on the last unit

| Sentence | Layer | File › test |
|---|---|---|
| Two concurrent confirmations, one reserves; physical ≥ reserved ≥ 0 | **database** | `scenario-04-last-unit-race.db-spec.ts` › lets exactly one of two concurrent confirmations reserve the last unit; `inventory-integrity.db-spec.ts` (constraints) |

## 5. Cancellation before handover

| Sentence | Layer | File › test |
|---|---|---|
| Released once, a repeat does not release again, order kept | **database**, API | `scenario-05-cancellation-before-handover.db-spec.ts` › releases each reservation once and keeps the order in history; `order-confirmation.e2e-spec.ts` › releases the reservation, keeps the order findable, and refuses a repeat |
| Only with permission | API | `order-confirmation.e2e-spec.ts` › refuses a member without orders.cancel |
| Through the screens | browser | `order-confirmation.spec.ts` (step 6, sold out → back in stock) |

## 6. Ready list

| Sentence | Layer | File › test |
|---|---|---|
| A shortage holds that line, other orders go on | **database**, API | `scenario-06-ready-list.db-spec.ts` › holds a short line without stopping other orders, refuses a second start, and keeps picks on takeover; `fulfillment.e2e-spec.ts` › records a full pick, then a short pick that holds the line, with no stock change |
| Takeover keeps picked lines | **database**, API | same db test; `fulfillment.e2e-spec.ts` › moves the order to the colleague and keeps what was picked |
| A second start without takeover is rejected | **database**, API | same db test; `fulfillment.e2e-spec.ts` › refuses a second start with the current preparer, and a start on a waiting order |
| Through the screens | browser | `ready-list-picking.spec.ts` › an employee starts and picks, a short line is held, and the owner takes over |

## 7. Stock discrepancy

| Sentence | Layer | File › test |
|---|---|---|
| Line `Held`, order `InFulfillment`, reservation stays, no adjustment | **database** | `scenario-07-stock-discrepancy.db-spec.ts` › holds the short line, keeps the reservation, adjusts nothing on its own, and refuses an adjustment below reserved |
| Through the API and the screens | API, browser | `fulfillment.e2e-spec.ts` › records a full pick, then a short pick that holds the line, with no stock change; `fulfillment-close.spec.ts` |

## 8. Partial shipment

| Sentence | Layer | File › test |
|---|---|---|
| After agreement, some lines leave; stock changes only for them; the rest stays reserved; order `InFulfillment` | **database**, API | `scenario-08-partial-shipment.db-spec.ts` › ships one line with agreement and leaves the other open and reserved; `shipments.e2e-spec.ts` › hands over a partial shipment with the agreement and answers with the fresh view |
| The customer sees the shipped and remaining parts | API, **browser** | `tracking.e2e-spec.ts` › answers each §6.6 label; `shipping-and-tracking.spec.ts`; `full-order-cycle.spec.ts` steps 5–6 (physical and reserved for the shipped line only) |

## 9. Handover, then cancellation

| Sentence | Layer | File › test |
|---|---|---|
| Cancel after handover: no restock, shipment flagged cancellation requested | **database**, API | `scenario-09-handover-then-cancel.db-spec.ts` › cancels after handover without restocking and flags the shipment; `order-confirmation.e2e-spec.ts` › cancels after handover without restocking, and refuses once a shipment is delivered |
| `Failed` leaves stock; later `Delivered` moves nothing | **database**, API | `scenario-09-handover-then-cancel.db-spec.ts` › moves no stock when a shipment fails and is later delivered; `shipments.e2e-spec.ts` › moves HandedOver → Failed → Delivered with no stock change, and the order to Delivered |
| After `Delivered`, cancel is unavailable | API, **browser** | `shipments.e2e-spec.ts` (same test, added in week 12: no `cancel` action, POST cancel → 409, stock unchanged); `shipping-and-tracking.spec.ts` and `full-order-cycle.spec.ts` (no `إلغاء الطلب` button) |

## 10. Review

| Sentence | Layer | File › test |
|---|---|---|
| Without the permission: rejected and logged | API | `fulfillment.e2e-spec.ts` › refuses review without fulfillment.review with 403 and a denial row |
| With it, the preparer can review | **database**, API | `scenario-10-review.db-spec.ts` › lets the preparer review a picked line as passed; `fulfillment.e2e-spec.ts` › lets a member with only fulfillment.review open the view and review, then refuses a second review |
| Different-reviewer on → same person rejected | **database**, API, browser | `scenario-10-review.db-spec.ts` › refuses the preparer when the store asks for a different reviewer, and accepts a colleague; `settings.e2e-spec.ts` › lets the preparer review while off, refuses them while on, …; `daily-dashboard.spec.ts` |

## 11. Edit around confirmation

| Sentence | Layer | File › test |
|---|---|---|
| While awaiting: remove a line, correct phone and address | **database**, API | `scenario-11-edit-around-confirmation.db-spec.ts` › lets an order awaiting confirmation change its phone and address, and cancel a line; `admin-orders.e2e-spec.ts` › corrects phone, street, and lines; the store reprices and writes a row per change |
| After `Ready`: address, quantity, variant refused | **database**, API | `scenario-11-…db-spec.ts` › refuses changing … once the order is Ready (each field, each line field, adding a line); `admin-orders.e2e-spec.ts` › refuses any edit once the order is Ready, in the service and in the database |
| A new order is a separate path | browser | `manual-order-draft.spec.ts` |

## 12. Tenant isolation

| Sentence | Layer | File › test |
|---|---|---|
| Denied through the database with known ids | **database** | `scenario-12-tenant-isolation.db-spec.ts` (every operational table); `row-level-security.db-spec.ts` (FORCE RLS, one policy shape, cross-store SELECT/UPDATE see nothing, week 12) |
| Denied through the API with known ids, nothing written | **API** | `scenario-12-tenant-isolation.e2e-spec.ts` (weeks 3–11); `scenario-12-route-isolation.e2e-spec.ts` › … keeps store B out of reach (store B fingerprint before and after, week 12) |
| Every route has a case; a disabled member is refused everywhere | **API** | `route-inventory.e2e-spec.ts` (week 12) |

## 13. Phone and order number

| Sentence | Layer | File › test |
|---|---|---|
| Two phone forms → one customer | **API** | `scenario-13-phone-and-order-number.e2e-spec.ts` › matches 01012345678, +20 10 1234 5678, and Arabic-Indic digits to one customer, keeping its name |
| Concurrent orders get different numbers | **database**, API | `scenario-13-order-number.db-spec.ts` › gives 1,000 concurrent allocations 1,000 distinct consecutive numbers; API › gives 50 concurrent orders 50 distinct consecutive numbers |
| A cancelled number does not come back | **database** | `scenario-13-order-number.db-spec.ts` › never reuses the number of a cancelled order |

## 14. Merchant creates a store

| Sentence | Layer | File › test |
|---|---|---|
| Register, create with slug and code, land as owner | **API**, browser | `scenario-14-merchant-creates-store.e2e-spec.ts` › register, confirm the email, create the store, land as owner; `scenario-14-merchant-creates-store.spec.ts` › registers, confirms the email, creates the store and lands in its admin |
| Same slug or code refused | API, browser | API › a second account cannot take the same slug or the same code; browser › a second merchant asking for a taken slug sees it under the slug field |
| No seed, no approval | API | the same tests start from an empty database |

## 15. Contact attempts

| Sentence | Layer | File › test |
|---|---|---|
| No answer / wrong number: still awaiting, attempt written | **database**, API | `scenario-15-contact-attempts.db-spec.ts` › records unanswered calls without reserving, then reserves on a confirmed one; `order-confirmation.e2e-spec.ts` › records the call, keeps the order waiting, and shows it as the latest |
| A later confirmed attempt reserves | **database**, browser | same db test; `order-confirmation.spec.ts` |

## Gaps (T037)

| Scenario | Provisional gap (R13) | Result |
|---|---|---|
| 6 | API: second start without takeover | Already asserted: `fulfillment.e2e-spec.ts` › refuses a second start with the current preparer, … No test added. |
| 9 | Cancel action gone after `Delivered`; no restock after handover | API case added to `shipments.e2e-spec.ts` (week 12). Browser: `full-order-cycle.spec.ts` and `shipping-and-tracking.spec.ts` assert the button is gone. Cancel after handover without restock is a stock rule, owned by the database and asserted by the API; no browser test added. |
| 11 | API: edit after `Ready` refused | Already asserted: `admin-orders.e2e-spec.ts` › refuses any edit once the order is Ready, in the service and in the database. No test added. |
| 12 | Weeks 9–11 routes, route inventory | The existing API file already covered weeks 3–11 (the spec's premise was wrong). Week 12 adds the route inventory, the fingerprinted run, and the RLS policy checks. |

Every sentence of scenarios 1–15 has at least one assertion at the layer that owns it.
