# Implementation Plan: Shipping and Customer Tracking

**Branch**: `010-shipping-tracking` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/010-shipping-tracking/spec.md`

## Summary

Week 9 left lines reviewed and packed; nothing has left the store and physical stock has never
decreased. This week the goods leave:

- **Handover** (`shipping.handover`): one action creates the shipment and hands it to the
  courier (E-21).
  - In one transaction: reservations are consumed, `ShipmentIssue` movements lower physical
    stock, and lines become `Shipped`.
  - The order becomes `OutForDelivery` once no `Open` or `Held` line remains.
  - A partial shipment needs the customer's agreement note. Lines ship whole.
- **Delivered or failed** (`shipping.update`): no stock moves. The order becomes `Delivered` when
  every shipment is.
- **Cancellation until delivery** (`orders.cancel`):
  - after handover, the unshipped reservations are released, the shipments are flagged
    "cancellation requested", and nothing is restocked;
  - cancellation is refused once any shipment is delivered;
  - any unshipped line can now be cancelled on its own.
- **Customer tracking**: number plus phone on the storefront.
  - Labels come from the shared `customerLabel`, with two lists during a partial shipment.
  - The phone is masked, and only the governorate is shown.
  - Two request limits.

The rules sit in PL/pgSQL functions in the week-7 shape: `orderflow_app` under RLS, the order
locked first through `order_for_action`. That is three new public functions, two internal ones,
and two replaced (`cancel_order_steps`, `cancel_held_line`).

The database guards the records on its own:

- one shipment item per line (unique index);
- item quantity equal to the line quantity;
- shipment status moves, and frozen handover facts (a trigger);
- no UPDATE on shipment items.

A new `shipments` module holds the admin shipping routes and the public tracking route. The admin
gets a shipping page per order and line cancellation on the order detail. The storefront gets a
tracking page. Scenarios 8 and 9 run with their expectations unchanged.

## Technical Context

**Language/Version**: TypeScript 6, Node 24. PL/pgSQL on PostgreSQL 17.

**Primary Dependencies**:

- Backend: NestJS 12, Prisma 7.10, Zod 4 through Standard Schema, `@nestjs/throttler`
  (already used).
- Frontend: React 19, React Router, TanStack Query 5, React Hook Form, Zod, Tailwind, and
  shadcn/ui (existing components only).
- **No new dependency.**

**Storage**: PostgreSQL 17.

- Two migrations:
  - `shipment_item_one_per_line`: Prisma, a unique index;
  - `shipping`: hand-written, with 3 CHECKs, 2 triggers, 1 revoked grant, 5 new and 2 replaced
    functions.
- No new table or column (E-01).
- Writes go to `shipments`, `shipment_items`, `inventory_reservations`, `stock_movements`,
  `order_items`, `stock_discrepancies` (line cancel), `orders`, and `order_status_history`.
- Redis is not used.

**Testing**:

- Vitest:
  - shared: the four schemas, `maskPhone`, `agreementNeeded`, `shipmentStatusActions`,
    `orderActions`, `lineCancellable`;
  - frontend: shipping page, tracking page, line cancel on the order detail.
- Jest unit: `shipments.errors.spec.ts`; the `trackingNumber` tracker.
- `test:db`:
  - scenarios 8 and 9: `.skip` removed, helpers wired (research.md R2);
  - new `shipping-rules.db-spec.ts`;
  - `append-only.db-spec.ts` extended;
  - scenario 5 stays green.
- API e2e as `orderflow_api`:
  - `shipments.e2e-spec.ts`, `tracking.e2e-spec.ts`;
  - `scenario-12-tenant-isolation.e2e-spec.ts` extended.
- Playwright: `e2e/shipping-and-tracking.spec.ts`.

**Target Platform**: Linux containers behind Nginx and Cloudflare. Staff use the admin on a phone
at the packing table; customers use the storefront on a phone.

**Project Type**: web application. A pnpm monorepo: `apps/backend`, `apps/frontend`,
`packages/shared`.

**Performance Goals**:

- SC-003: a handover in under a minute from the screen.
- SC-004: tracking readable in under 30 seconds.
- A handover is one transaction: one order row lock, plus one `inventory` row lock per shipped
  variant, taken in variant order.

**Constraints**:

- The tracking body carries the phone (POST), never a URL.
- Courier, tracking number, and agreement note are free text. The agreement note is scrubbed like
  the week-9 notes.
- Every answer is `Cache-Control: no-store`.

**Scale/Scope**:

- 6 user stories and 26 functional requirements.
- 5 new routes (4 admin, 1 public); 3 changed answers.
- 2 migrations and 7 functions.
- 2 new pages (admin shipping, storefront tracking); the order detail extended.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Server-authoritative | Shipment and line status, stock, reservations, and order status are decided in the functions. Tracking reads stored totals; the label comes from the shared rule over stored statuses. The screen helpers only hide buttons | Pass |
| I. One transaction + history | Handover (partial shipment and courier handover), status update, line and order cancellation: one function each, history rows in the same transaction | Pass |
| II. `store_id` + FK + index | No new table. The new unique index includes `store_id` | Pass |
| II. Scoped; slug not authorization | Admin: store from `@Member()`. Tracking: the slug resolves the store, but the match needs the order number **and** the phone, inside `withTenant` | Pass |
| II. RLS | `SECURITY INVOKER`; existing policies on `shipments` and `shipment_items`. No `SECURITY DEFINER` | Pass |
| II. Disabled member | `ActiveMemberGuard` on every admin route | Pass |
| III. Inventory integrity | Physical decreases only at handover, through `ShipmentIssue`, after the reservation is consumed (`physical ≥ reserved` holds). Cancellation, failure, and late delivery move nothing. A reservation is consumed or released once (week-1 trigger) | Pass |
| IV. Append-only | Movements and history stay insert-only. Shipment items lose UPDATE. A trigger freezes handover facts and limits status and flag moves. Orders and shipments are never deleted | Pass |
| V. Scenarios | 8 and 9 un-skipped with expectations unchanged (E-06). Races (double handover, cancel against handover) tested on a real PostgreSQL | Pass |
| VI. Narrow scope | No courier integration, waybill PDF, in-transit state, combined waybill, return flow, or collection screen. No courier table (E-21) | Pass |
| VII. Privacy | The phone stays out of URLs. Tracking shows the governorate and a masked phone only. Free text is scrubbed before Sentry | Pass |
| VII. Locale | Tracking is Arabic RTL by default with Arabic errors; admin text in `messages.ts`; logical classes only | Pass |
| Stack | Locked stack only | Pass |
| No empty folders | `modules/shipments`, `features/admin/shipments`, and `features/storefront/tracking` arrive with their feature (AGENTS.md lists them) | Pass |

**Post-design re-check (after Phase 1)**: the checks still pass. Four design points were tested
against the principles:

- **The test helpers split one action in two** (research.md R2). `handOver` only checks the
  shipment exists as `HandedOver`. The scenario expectations are untouched, which is what E-06
  binds.
- **`cancel_order_steps` is replaced, not wrapped.** Week 7's lock order and disposition rules
  stay in one place. Its `order_handed_over` refusal is the placeholder this week removes.
- **`settle_order` derives the order status** from lines and shipments in one function. Handover,
  delivery, and line cancellation cannot disagree about `OutForDelivery` and `Delivered`.
- **`orders` does not import `shipments`.** The order detail reads shipment rows through its own
  query in `OrderRegisterService`, as it already did, so there is no module cycle. `shipments`
  reads orders through the exported register.

## Project Structure

### Documentation (this feature)

```text
specs/010-shipping-tracking/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R17
├── data-model.md        # migrations, entities touched, transitions, stock arithmetic
├── quickstart.md        # validation guide
├── contracts/
│   ├── database.md      # function steps and refusal codes
│   ├── http-api.md      # new and changed routes
│   └── shared.md        # schemas, views, helpers
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── shipments.ts (+ .test.ts)                 # handOverSchema, shipmentStatusUpdateSchema, views, agreementNeeded, shipmentStatusActions
├── tracking.ts (+ .test.ts)                  # trackingLookupSchema, TrackingView
├── phone.ts (+ .test.ts)                     # maskPhone
├── orders.ts                                 # ShipmentView on the detail, cancellable lines, cancelLineSchema, timeline events
├── fulfillment.ts                            # InProgressOrderRow.toShip
├── status/actions.ts (+ .test.ts)            # cancel until delivery; lineCancellable
└── index.ts

apps/backend/
├── prisma/schema.prisma                      # ShipmentItem @@unique([storeId, orderItemId])
├── prisma/migrations/…_shipment_item_one_per_line/
├── prisma/migrations/…_shipping/             # rules, triggers, revoke, 7 functions
├── src/app.module.ts                         # + ShipmentsModule
├── src/common/throttle/throttled.decorator.ts   # tracking, trackingNumber; TrackingThrottled
├── src/modules/shipments/
│   ├── shipments.module.ts
│   ├── shipments.admin.controller.ts         # GET/POST orders/:orderId, POST :id/status, GET couriers
│   ├── tracking.public.controller.ts         # POST public/stores/:slug/tracking
│   ├── shipments.service.ts                  # shipping view, handover, status, couriers
│   ├── tracking.service.ts                   # lookup and TrackingView
│   └── shipments.errors.ts (+ .spec.ts)
├── src/modules/orders/
│   ├── orders.admin.controller.ts            # POST :id/lines/:lineId/cancel
│   ├── order-confirmation.service.ts         # cancelLine; order_delivered mapping
│   ├── order-confirmation.errors.ts          # new codes
│   └── order-register.service.ts             # ShipmentView on the detail; cancellable; timeline; tracking read for shipments module
├── src/modules/fulfillment/fulfillment.service.ts   # toShip; shipment statuses for the badge; exports partialAgreementNotes (R10)
└── test/
    ├── shipments.e2e-spec.ts
    ├── tracking.e2e-spec.ts
    ├── scenario-12-tenant-isolation.e2e-spec.ts
    └── db/
        ├── support/operations.ts             # createShipment, handOver, setShipmentStatus wired; cancelLine
        ├── scenario-08-partial-shipment.db-spec.ts          # .skip removed
        ├── scenario-09-handover-then-cancel.db-spec.ts      # .skip removed
        ├── shipping-rules.db-spec.ts
        └── append-only.db-spec.ts            # + shipment_items

apps/frontend/src/
├── app/admin-routes.tsx                      # shipments/orders/:id
├── app/storefront-routes.tsx                 # track
├── features/admin/
│   ├── shipments/
│   │   ├── api.ts                            # useShipping, useHandOver, useShipmentStatus, useCouriers
│   │   ├── messages.ts
│   │   ├── shipping-page.tsx (+ .test.tsx)
│   │   └── components/
│   │       ├── hand-over-form.tsx
│   │       └── courier-record.tsx
│   ├── orders/                               # shipments section, line cancel, timeline events, cancel until delivery
│   └── fulfillment/                          # link to shipping; toShip count
└── features/storefront/
    ├── tracking/
    │   ├── api.ts
    │   ├── messages.ts                       # Arabic labels of §6.6, English
    │   └── tracking-page.tsx (+ .test.tsx)
    └── checkout/order-placed-page.tsx        # link to tracking with the number

e2e/
└── shipping-and-tracking.spec.ts
```

**Structure Decision**: a new `shipments` module owns the shipment tables and both shipping
surfaces: admin, and public tracking. It reads orders through the exported
`OrderRegisterService`, as `fulfillment` does, and the week-9 agreement notes through the exported
`FulfillmentService` (R10). Line and order cancellation stay in `orders`,
beside week 7's cancellation. The frontend gets two features, `admin/shipments` and
`storefront/tracking`. Neither imports another feature, and the courier record component used by
both the shipping page and the order detail moves to `components/`.

## Complexity Tracking

No constitution violation needs justification. The points below are choices to revisit.

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| `settle_order` internal function (R6) | Three actions decide `OutForDelivery`/`Delivered`; one rule keeps them equal | Inline checks in each function drift; the last-line-after-delivery corner is easy to miss |
| `shipments_record_rules` trigger (R7) | Constitution IV: handover facts are evidence; §6.3 limits status moves | Column grants cannot express transitions; the functions alone do not stop a direct `UPDATE` |
| Unique line index and quantity trigger on items (R4) | E-21 enforced by the database, not only the function | A function-only check leaves a direct insert open |
| Two tracking limits (R12) | A known order number must not allow a phone search from many addresses | One per-address limit is bypassed by rotating addresses |
