---

description: "Task list for week 10: shipping and customer tracking"
---

# Tasks: Shipping and Customer Tracking

**Input**: Design documents from `/specs/010-shipping-tracking/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required. FR-026 and constitution V make tests part of the feature. Within each story,
write the test first and watch it fail before the code makes it pass. Scenarios 8 and 9 lose
their `.skip` this week with their expectations unchanged (E-06). Scenarios 2–7 and 10–15 stay
green.

**Organization**: Tasks are grouped by user story. The functions share `settle_order`, the stock
lock order, and the replaced cancellation, so the `shipping` migration is written whole in
Phase 2. The stories then wire, test, and show each operation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1–US6 from spec.md)

## Path and command conventions

- **Paths**: backend paths start at `apps/backend/`, frontend at `apps/frontend/`, shared at
  `packages/shared/`.
- **Two migrations** this week:
  - `shipment_item_one_per_line`: change `ShipmentItem`'s `@@index([storeId, orderItemId])` to
    `@@unique([storeId, orderItemId])` in `prisma/schema.prisma`, then run
    `pnpm --filter @orderflow/api exec prisma migrate dev --name shipment_item_one_per_line`. If
    it refuses to run non-interactively, write the SQL from `prisma migrate diff
    --from-config-datasource --to-schema prisma/schema.prisma --script` into the folder and run
    `pnpm --filter @orderflow/api db:deploy` (AGENTS.md).
  - `shipping`: hand-written. Create it with
    `pnpm --filter @orderflow/api exec prisma migrate dev --create-only --name shipping` and apply
    it with `pnpm --filter @orderflow/api db:migrate`.
  - While unmerged, correct either migration in place and reset the dev database; never add a
    third migration to fix one. `pnpm --filter @orderflow/api db:drift` must report no
    difference.
- **Citations**:
  - `data-model.md Shipment.field`, `ShipmentItem.field`, `OrderItem.field`, `Reservation.field`,
    `StockMovement.field`, and `Order.field` refer to [data-model.md](./data-model.md)
    § Entities touched; migration objects are in its § Migrations tables.
  - `DB §fn` refers to [contracts/database.md](./contracts/database.md), `API §route` to
    [contracts/http-api.md](./contracts/http-api.md), `Shared §` to
    [contracts/shared.md](./contracts/shared.md), and `R<n>` to [research.md](./research.md).
- **Database functions**: `LANGUAGE plpgsql SECURITY INVOKER SET search_path = public`. A refusal
  goes through week 9's `raise_refusal(code, message)`. Each public function locks the order
  first (`order_for_action` or `line_for_action`) and sets `orders.updated_at = now()` on success.
- **Admin routes**: the store comes from `@Member()` only, with keys per handler. Every call runs
  inside `TenantService.withTenant(member.storeId, …)` and answers `Cache-Control: no-store`.
- **Text**: in each feature's `messages.ts` (ar and en). Logical Tailwind classes only. Order
  numbers, tracking numbers, phones, and quantities are `dir="ltr"` content.
- **Commits**: none during implementation. The user reviews and commits.

---

## Phase 1: Setup (Shared contract)

**Purpose**: the types and rules both sides import.

- [X] T001 [P] Create `packages/shared/src/shipments.ts` per Shared § shipments.ts: `handOverSchema`, `shipmentStatusUpdateSchema`, `CourierRecord`, `ShipmentLineView`, `ShipmentView`, `ShippingLineView`, `ShippingView`, `ShipmentOutcome`, `ShipmentActionResult`, `agreementNeeded`, `shipmentStatusActions` (`HandedOver` → both, `Failed` → `Delivered`, `Delivered` → none). Export it from `packages/shared/src/index.ts`. Test the schemas (data-model.md Shipment.shipping_company, Shipment.tracking_number, Shipment.customer_agreement_note, ShipmentItem.quantity) and both helpers in `packages/shared/src/shipments.test.ts`
- [X] T002 [P] Create `packages/shared/src/tracking.ts` per Shared § tracking.ts (`trackingLookupSchema` with number trimming, removed spaces, and upper case; `TrackingLineView`; `TrackingView`), export it, and test the schema in `packages/shared/src/tracking.test.ts`
- [X] T003 [P] Add `maskPhone` per Shared § phone.ts to `packages/shared/src/phone.ts`, with tests in `packages/shared/src/phone.test.ts` (the example, and a non-`+20` input returned fully masked)
- [X] T004 [P] In `packages/shared/src/orders.ts`:
  - `OrderDetail.shipments` becomes `ShipmentView[]`;
  - add `OrderLineView.cancellable`, `cancelLineSchema`, and the timeline events `handed_over`, `line_shipped`, `shipment_delivered`, `shipment_failed`, `cancellation_requested` (R15; a line cancellation stays `status_changed`).

  Also add `InProgressOrderRow.toShip` to `packages/shared/src/fulfillment.ts`.
- [X] T005 [P] In `packages/shared/src/status/actions.ts`:
  - `CANCELLABLE` gains `OutForDelivery`;
  - `OrderActionState.hasShipment` becomes `hasDeliveredShipment` and gates `cancel`;
  - add `lineCancellable(orderStatus, lineStatus)` (Shared § status/actions.ts).

  Update the table tests in `packages/shared/src/status/actions.test.ts`.

---

## Phase 2: Foundational (Blocking prerequisites)

**Purpose**: the migrations, the helpers, the error mapping, the module, and the views every story uses.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T006 Change `ShipmentItem` to `@@unique([storeId, orderItemId])` in `apps/backend/prisma/schema.prisma` and create migration `shipment_item_one_per_line` (data-model.md § Migrations 1, ShipmentItem.order_item_id)
- [X] T007 Create migration `shipping` in `apps/backend/prisma/migrations/<timestamp>_shipping/migration.sql` with the rules of data-model.md § Migrations 2 (R4, R7):
  - `shipments_courier_check` (Shipment.shipping_company);
  - `shipments_tracking_number_check` (Shipment.tracking_number);
  - `shipments_status_update_check` (Shipment.status, Shipment.status_updated_by, Shipment.status_updated_at);
  - trigger `shipments_record_rules` (frozen data-model.md Shipment.id, Shipment.store_id, Shipment.order_id, Shipment.shipping_company, Shipment.tracking_number, Shipment.handed_over_by, Shipment.handed_over_at, and the agreement fields; Shipment.status moves; Shipment.cancellation_requested false → true only);
  - trigger `shipment_items_line_quantity` (data-model.md ShipmentItem.quantity equals OrderItem.quantity, and the line named by ShipmentItem.order_item_id belongs to the order of the shipment named by ShipmentItem.shipment_id);
  - `REVOKE UPDATE ON shipment_items FROM orderflow_app`.
- [X] T008 In the same migration, add the internal `settle_order` per DB §settle_order (R6), which sets data-model.md Order.order_status `OutForDelivery` or `Delivered` per § State transitions › Order and never touches Order.collection_status, and `cancel_line_steps` per DB §cancel_line_steps (Reservation.status `Released`, Reservation.released_at; OrderItem.line_status `Cancelled`; an open case resolved `LineCancelled` through week 9's `resolve_case`)
- [X] T009 In the same migration, add `hand_over_shipment` per DB §hand_over_shipment and R3–R5. Its steps, in order:
  - the checks, then the variant-ordered `inventory` lock;
  - insert the shipment (data-model.md Shipment.order_id, Shipment.shipping_company, Shipment.tracking_number, Shipment.status, Shipment.handed_over_by, Shipment.handed_over_at, Shipment.customer_agreed_by, Shipment.customer_agreed_at, Shipment.customer_agreement_note);
  - insert the items (data-model.md ShipmentItem.shipment_id, ShipmentItem.order_item_id, ShipmentItem.quantity);
  - consume each reservation (Reservation.status `Consumed`, Reservation.released_at) **before**
    the movement (StockMovement.movement_type, StockMovement.quantity, StockMovement.reason,
    StockMovement.reference_type, StockMovement.reference_id, StockMovement.created_by);
  - `move_line` to `Shipped`;
  - write the R15 history rows;
  - `settle_order`.
- [X] T010 In the same migration:
  - add `set_shipment_status` per DB §set_shipment_status (R7) and `cancel_line` per DB §cancel_line (R9);
  - `CREATE OR REPLACE` `cancel_order_steps` per DB §cancel_order_steps (R8): the `order_delivered` refusal, and Shipment.cancellation_requested with its history row;
  - `CREATE OR REPLACE` `cancel_held_line` per DB §cancel_held_line, keeping week 9's checks.

  `cancel_order_steps` and `cancel_line` set data-model.md Order.order_status `Cancelled` per § State transitions › Order. Every public function of T009–T010 sets data-model.md Order.updated_at on success.

  Then add `REVOKE … FROM PUBLIC` and `GRANT EXECUTE … TO orderflow_app` on the five new functions. Apply with `db:migrate` and run `db:drift`.
- [X] T011 Wire the helpers in `apps/backend/test/db/support/operations.ts` per R2, with the savepoint `call`:
  - `createShipment`: `hand_over_shipment` with courier `'Scenario courier'`, returning the id;
  - `handOver`: checks the shipment is `HandedOver` and throws otherwise;
  - `setShipmentStatus`: `set_shipment_status`;
  - new `handOverShipment(client, actor, orderId, { courier, trackingNumber, lines, customerAgreementNote })`;
  - new `cancelLine(client, actor, orderItemId, { reason, disposition? })`.

  Remove `notYet` and update the file comment (week 10 wired).
- [X] T012 Remove `.skip` and the "(due week 10)" suffix from `apps/backend/test/db/scenario-08-partial-shipment.db-spec.ts` and `apps/backend/test/db/scenario-09-handover-then-cancel.db-spec.ts`, changing no expectation. Run `pnpm test:db`: both pass, and scenarios 2–7, 10, 11, 13, and 15 stay green (scenario 5 exercises the replaced `cancel_order_steps`)
- [X] T013 [P] Create `apps/backend/src/modules/shipments/shipments.errors.ts` mapping every code of DB § Refusal codes to its answer per R16: 400 `invalid_input` with `fields`, 404, and 409. Include the `shipments_record_rules` trigger and the unique index `shipment_items_store_id_order_item_id_key`. Add a spec per code in `apps/backend/src/modules/shipments/shipments.errors.spec.ts`
- [X] T014 [P] Add `order_delivered`, `line_cancel_not_allowed`, and `reason_required` to `apps/backend/src/modules/orders/order-confirmation.errors.ts` (replacing `order_handed_over`), with specs in `order-confirmation.errors.spec.ts`
- [X] T015 In `apps/backend/src/modules/orders/order-register.service.ts`, read the order's shipments as `ShipmentView[]`:
  - the courier record from the order's stored customer and address fields;
  - each shipment's own lines with their snapshots;
  - member emails through `MembersService`.

  Add `lines[].cancellable` from `lineCancellable`, `hasDeliveredShipment` for `orderActions`, and expose two reads for the `shipments` module (R10):

  - `shipmentsIn(tx, storeId, orderId)`;
  - `findForTracking(tx, storeId, orderNumber)`: the order by `(store_id, order_number)` with data-model.md Order.customer_phone, its statuses, money, governorate, lines, and shipment lines, or null. It reads nothing else (R13).
- [X] T016 Create `apps/backend/src/modules/shipments/shipments.module.ts`, importing `OrdersModule`, `MembersModule`, and `StoresModule`, and register it in `apps/backend/src/app.module.ts`. It gets no controller until its story

**Checkpoint**: migrations applied, `db:drift` clean, scenarios 8 and 9 pass, every week-9 test still passes.

---

## Phase 3: User Story 1 - Staff hand a shipment to the courier (Priority: P1) 🎯 MVP

**Goal**: full and partial handover with the physical deduction (FR-001–FR-008, scenario 8).

**Independent Test**: two lines, one packed (2 pieces) and one `Open` (1 piece), on variants with
5 each. Hand over the packed line with an agreement note: 3/0/3 and 5/1/4, the shipped
reservation is `Consumed`, there is a −2 `ShipmentIssue`, lines are `Shipped` and `Open`, and
the order is `InFulfillment`.

### Tests for User Story 1 ⚠️

- [X] T017 [P] [US1] Handover cases in a new `apps/backend/test/db/shipping-rules.db-spec.ts`, through `operations.ts`:
  - every refusal of DB §hand_over_shipment (`order_not_in_fulfillment`, `courier_required`, `shipment_lines_invalid`, `line_not_found` for a line of another order, `line_not_open` on `Held`, `Cancelled`, and `Shipped`, `line_not_reviewed`, `line_not_packed`, `shipment_quantity_mismatch`, `agreement_required`, `agreement_not_needed`), each with nothing written;
  - a full handover moves the order to `OutForDelivery` with history;
  - a second shipment needs no note and moves the order to `OutForDelivery`;
  - a held line left behind needs the note;
  - tracking number blank → null; the courier is trimmed;
  - two concurrent handovers of one line on two connections: one wins, physical falls once;
  - a direct `INSERT` into `shipment_items` with a wrong quantity, or a second item for a line, is refused as `orderflow_app`;
  - `UPDATE shipment_items` is refused, and `UPDATE shipments SET shipping_company` is refused by the trigger.
- [X] T018 [P] [US1] Extend `apps/backend/test/db/append-only.db-spec.ts`: `orderflow_app` cannot update `shipment_items` or delete from `shipments` and `shipment_items`
- [X] T019 [P] [US1] E2E in a new `apps/backend/test/shipments.e2e-spec.ts` for `POST /api/admin/shipments/orders/:orderId` and `GET /api/admin/shipments/couriers`:
  - 200 with `ShipmentActionResult`;
  - 403 with one denial row without `shipping.handover`;
  - 403 `member_disabled` for a disabled member holding `shipping.handover`, with no stock change (FR-024);
  - 400 field codes;
  - 409 codes;
  - 404 for a foreign order;
  - courier suggestions are distinct, most recent first, and this store's only.
- [X] T020 [P] [US1] Shipping page test in `apps/frontend/src/features/admin/shipments/shipping-page.test.tsx`:
  - shippable lines ticked by default;
  - the agreement note appears only when `agreementNeeded`, pre-filled from a partial-shipment case;
  - the courier datalist;
  - the server's `agreement_required` shown on the field;
  - the hand-over button hidden without `shipping.handover`.

### Implementation for User Story 1

- [X] T021 [US1] In `apps/backend/src/modules/shipments/shipments.service.ts`, add:
  - `shippingView(member, orderId)`: lines with `shippable` and `partialAgreementNote`, and shipments through `OrderRegisterService.shipmentsIn`;
  - `handOver(member, orderId, body)`: calls `hand_over_shipment` inside `withTenant`, maps refusals with `shipments.errors.ts`, and answers with a fresh view;
  - `couriers(member)` (R14).
- [X] T022 [US1] Create `apps/backend/src/modules/shipments/shipments.admin.controller.ts` with `GET orders/:orderId` (`@RequireAnyPermission('shipping.handover', 'shipping.update')`), `POST orders/:orderId` (`shipping.handover`, `handOverSchema`), and `GET couriers` (`shipping.handover`) per API § ShipmentsAdminController. Register it in `shipments.module.ts`
- [X] T023 [P] [US1] Add `useShipping`, `useHandOver`, and `useCouriers` to `apps/frontend/src/features/admin/shipments/api.ts`. A handover invalidates the shipping view, the order detail, the register, and the in-progress list
- [X] T024 [P] [US1] Write `apps/frontend/src/features/admin/shipments/messages.ts` (ar, en): line states, the agreement prompt, every refusal code of R16, and the shipment statuses
- [X] T025 [US1] Build `apps/frontend/src/features/admin/shipments/components/hand-over-form.tsx` (React Hook Form with `handOverSchema`, line checkboxes, a courier `<datalist>`, an optional tracking number, and a conditional agreement note) and `apps/frontend/src/features/admin/shipments/shipping-page.tsx`. Add the route `shipments/orders/:id` in `apps/frontend/src/app/admin-routes.tsx`, open to either shipping key
- [X] T026 [US1] Link to the shipping page from `apps/frontend/src/features/admin/fulfillment/preparation-page.tsx` when a line is packed. Add `toShip` to the in-progress query in `apps/backend/src/modules/fulfillment/fulfillment.service.ts` and show it in `apps/frontend/src/features/admin/fulfillment/in-progress-page.tsx`

**Checkpoint**: scenario 8 passes; a packed order can be handed over from the admin.

---

## Phase 4: User Story 2 - Staff see the courier record (Priority: P1)

**Goal**: each shipment shows what the courier needs (FR-009).

**Independent Test**: after a handover, the shipment shows the recipient, the `+20` phone, the
address fields, and only the lines that left.

### Tests for User Story 2 ⚠️

- [X] T027 [P] [US2] Courier record test in `apps/frontend/src/components/courier-record.test.tsx`: every field; landmark omitted when null; tracking number shown when present; the "cancellation requested" mark; phone `dir="ltr"`
- [X] T028 [P] [US2] Extend `apps/backend/test/scenario-12-tenant-isolation.e2e-spec.ts`: a member of store B gets 404 for store A's `GET /api/admin/shipments/orders/:orderId`, `POST /api/admin/shipments/:id/status`, and `POST /api/admin/orders/:id/lines/:lineId/cancel`; store B's courier suggestions never include store A's names

### Implementation for User Story 2

- [X] T029 [US2] Build `apps/frontend/src/components/courier-record.tsx` (shared by the shipping page and the order detail; text passed in as props so `components/` imports no feature's messages). Render it per shipment in `shipping-page.tsx`, with a print-friendly layout (`print:` classes) and no generated document

**Checkpoint**: the courier record shows on the shipping page; isolation holds.

---

## Phase 5: User Story 3 - Staff record delivery or failure (Priority: P1)

**Goal**: `Delivered` and `Failed` with no stock change, and the order `Delivered` when every shipment is (FR-010–FR-013, scenario 9 second half).

**Independent Test**: hand over a single-line order (3 → 2), mark it `Failed`, then `Delivered`. Stock is 2/0 throughout, the order is `Delivered`, and cancel is refused.

### Tests for User Story 3 ⚠️

- [X] T030 [P] [US3] Status cases in `apps/backend/test/db/shipping-rules.db-spec.ts`:
  - each allowed move with Shipment.status_updated_by and Shipment.status_updated_at, plus history;
  - each refused move (`Delivered` → anything, `Failed` → `Failed`, `HandedOver` → `HandedOver`) as `shipment_status_not_allowed`;
  - no row in `stock_movements` and no change to `inventory` after any move;
  - an `InFulfillment` order with a delivered shipment and an `Open` line stays `InFulfillment`;
  - the order becomes `Delivered` only after its last shipment;
  - Order.collection_status stays `Pending`;
  - a direct `UPDATE shipments SET status` that skips a move is refused by the trigger.
- [X] T031 [P] [US3] E2E in `apps/backend/test/shipments.e2e-spec.ts` for `POST /api/admin/shipments/:id/status`: 200 outcomes; 403 with one denial row without `shipping.update`; 409 `shipment_status_not_allowed`; 404 `shipment_not_found` for a foreign id
- [X] T032 [P] [US3] In `shipping-page.test.tsx`: the "Delivered" and "Failed" buttons follow `shipmentStatusActions` and `shipping.update`; a `Delivered` shipment offers none

### Implementation for User Story 3

- [X] T033 [US3] Add `setStatus(member, shipmentId, body)` to `apps/backend/src/modules/shipments/shipments.service.ts` and `POST :shipmentId/status` (`shipping.update`, `shipmentStatusUpdateSchema`) to `shipments.admin.controller.ts`
- [X] T034 [US3] Add `useShipmentStatus` to `apps/frontend/src/features/admin/shipments/api.ts`, and the status buttons with a confirmation step to each shipment on `shipping-page.tsx`

**Checkpoint**: scenario 9's second test passes from the screen as well as `test:db`.

---

## Phase 6: User Story 4 - Cancellation until delivery (Priority: P1)

**Goal**: cancel after handover without restocking, refuse after any delivery, and cancel any unshipped line (FR-014–FR-017, scenario 9 first half).

**Independent Test**: hand over a single-line order (3 → 2), cancel it: 2/0, shipment flagged, order `Cancelled`.

### Tests for User Story 4 ⚠️

- [X] T035 [P] [US4] Cancellation cases in `apps/backend/test/db/shipping-rules.db-spec.ts`:
  - cancel an `InFulfillment` order with a shipped line and an `Open` line: the unshipped reservation is released once, the shipped line stays `Shipped`, the shipment is flagged (Shipment.cancellation_requested) with history, and no movement is written;
  - cancel an `OutForDelivery` order with a `Failed` shipment;
  - `order_delivered` when a shipment is `Delivered` and when the order is `Delivered`;
  - a second cancel → `order_already_cancelled`, with no second release;
  - a cancelled order's shipment can still be marked `Failed` or `Delivered`, and the order stays `Cancelled`;
  - `cancel_line` on an `Open` line of a `Ready` order: released, and the order stays `Ready`;
  - the last unshipped line after a shipment → `OutForDelivery`; after every shipment is delivered → `Delivered`;
  - the last line with nothing shipped → order `Cancelled` with the disposition rules;
  - `line_cancel_not_allowed` on `AwaitingConfirmation` and `OutForDelivery`;
  - `reason_required`;
  - week 9's `cancel_held_line` after a partial shipment → `OutForDelivery`;
  - a cancel and a handover of the same order on two connections serialise, and stock ends consistent.
- [X] T036 [P] [US4] E2E in `apps/backend/test/order-confirmation.e2e-spec.ts` (or the existing cancel e2e file):
  - `POST /api/admin/orders/:id/cancel` after handover returns 200, and 409 `order_delivered` after a delivery;
  - `POST /api/admin/orders/:id/lines/:lineId/cancel` returns 200 with `outcome`;
  - 403 with one denial row without `orders.cancel`;
  - 403 for a disposition without `orders.deposit`.
- [X] T037 [P] [US4] In `apps/frontend/src/features/admin/orders/order-detail-page.test.tsx`: "Cancel" is offered on `OutForDelivery` and hidden once a shipment is `Delivered`; "Cancel line" appears only on cancellable lines with `orders.cancel` and asks for a reason; shipments render with the courier record and the cancellation-requested mark

### Implementation for User Story 4

- [X] T038 [US4] Add `cancelLine(member, orderId, lineId, body)` to `apps/backend/src/modules/orders/order-confirmation.service.ts`. It prechecks that the line belongs to the order (404 `line_not_found`), requires `orders.deposit` when a disposition is sent (as week 7's cancel), and calls `cancel_line`. Add `POST :id/lines/:lineId/cancel` (`orders.cancel`, `cancelLineSchema`) to `apps/backend/src/modules/orders/orders.admin.controller.ts`
- [X] T039 [US4] In `apps/frontend/src/features/admin/orders/`:
  - add `useCancelLine` to `api.ts`;
  - add a cancel-line dialog (reason, and the disposition on the last line with a received deposit) in `components/`;
  - show shipments with `courier-record.tsx` and a link to the shipping page on `order-detail-page.tsx`;
  - feed `hasDeliveredShipment` to `orderActions`;
  - map `order_delivered` and `line_cancel_not_allowed` in `action-errors.ts` and `messages.ts`.

**Checkpoint**: scenario 9 passes fully; cancellation works until delivery from the admin.

---

## Phase 7: User Story 5 - The customer tracks the order (Priority: P2)

**Goal**: lookup by number and phone with the §6.6 labels, two lists during a partial shipment, a masked phone, and request limits (FR-018–FR-023).

**Independent Test**: look up a partially shipped order with the phone written `01012345678`: "تم شحن جزء من الطلب", the shipped list with its tracking number, and the remaining list. A wrong phone gives the same Arabic not-found as an unknown number.

### Tests for User Story 5 ⚠️

- [X] T040 [P] [US5] E2E in a new `apps/backend/test/tracking.e2e-spec.ts`:
  - a match in both phone forms and a lower-case number with spaces;
  - each §6.6 label (awaiting deposit, confirmed, partial with both lists, shipped with a `Failed` shipment, delivered, cancelled);
  - the answer has no `area`, `street`, `landmark`, staff email, note, or unmasked phone;
  - an unknown number, another store's number, a wrong phone, and a malformed phone give byte-identical 404 bodies;
  - 429 after the `tracking` limit and after the `trackingNumber` limit from different addresses;
  - `Cache-Control: no-store`.
- [X] T041 [P] [US5] Unit test for the `trackingNumber` tracker (normalised number from the body; a missing body counts under one key) in `apps/backend/src/common/throttle/throttled.decorator.spec.ts`
- [X] T042 [P] [US5] Tracking page test in `apps/frontend/src/features/storefront/tracking/tracking-page.test.tsx`:
  - the form validates;
  - each label renders its Arabic text;
  - the two lists show during a partial shipment;
  - held lines appear without a hold word;
  - the tracking number and masked phone are `dir="ltr"`;
  - the not-found and too-many messages are in Arabic;
  - English and LTR after switching;
  - the number is pre-filled from `?number=`.

### Implementation for User Story 5

- [X] T043 [US5] Add the `tracking` (10/min per address) and `trackingNumber` (20 per 15 min per normalised number) limits and `@TrackingThrottled()` to `apps/backend/src/common/throttle/throttled.decorator.ts` (R12), skipping them in the other decorators as they skip each other's
- [X] T044 [US5] Create `apps/backend/src/modules/shipments/tracking.service.ts` per R11 and R13:
  - resolve the store from the slug as the storefront does;
  - normalise the phone with the shared schema (failure → the same 404);
  - inside `withTenant`, read the order with `OrderRegisterService.findForTracking` (T015) and compare data-model.md Order.customer_phone;
  - build `TrackingView` with `customerLabel`, `maskPhone`, the `preparing` lines, and the shipments with their lines.

  Read nothing else.
- [X] T045 [US5] Create `apps/backend/src/modules/shipments/tracking.public.controller.ts` (`POST public/stores/:slug/tracking`, `@PublicRoute()`, `@TrackingThrottled()`, `trackingLookupSchema`, `Cache-Control: no-store`) per API § TrackingPublicController. Register it in `shipments.module.ts`
- [X] T046 [US5] In `apps/frontend/src/features/storefront/tracking/`, add:
  - `api.ts` (`useTrackOrder`, a mutation, so the phone never enters a query key or URL);
  - `messages.ts` (the §6.6 labels in Arabic, English, the not-found and limit messages);
  - `tracking-page.tsx` (React Hook Form with `trackingLookupSchema`, the result with both lists).

  Add `${prefix}/track` (lazy) in `apps/frontend/src/app/storefront-routes.tsx`.
- [X] T047 [US5] Link to the tracking page with `?number=` from `apps/frontend/src/features/storefront/checkout/order-placed-page.tsx`, and add a "track your order" link to the storefront layout in `apps/frontend/src/app/layouts/`; update `order-placed-page.test.tsx`

**Checkpoint**: a customer finds their order in Arabic on a phone; misses are indistinguishable.

---

## Phase 8: User Story 6 - Staff see shipping state at a glance (Priority: P3)

**Goal**: badges, filters, and timeline events for the new states (FR-025).

**Independent Test**: filter the order list to `OutForDelivery`, then open an order with a failed shipment and a cancellation request: both marks show.

### Tests for User Story 6 ⚠️

- [X] T048 [P] [US6] Timeline cases in `apps/backend/test/admin-orders.e2e-spec.ts` (the existing order detail e2e): the detail after handover, failure, delivery, and cancellation carries `handed_over`, `line_shipped`, `shipment_failed`, `shipment_delivered`, and `cancellation_requested` with actor and time, and a line cancellation as `status_changed` to `Cancelled`
- [X] T049 [P] [US6] In `apps/frontend/src/features/admin/orders/orders-page.test.tsx` and `order-detail-page.test.tsx`: the `OutForDelivery`, `Delivered`, partially shipped, and delivery-failed badges in both languages; the new timeline events render

### Implementation for User Story 6

- [X] T050 [US6] Map the R15 history rows to the new timeline events in `apps/backend/src/modules/orders/order-register.service.ts`
- [X] T051 [US6] Add the timeline texts and any missing badge texts (ar, en) to `apps/frontend/src/features/admin/orders/messages.ts` and render them in `components/order-timeline.tsx`. Confirm the order list's status filter offers `OutForDelivery` and `Delivered`

**Checkpoint**: staff read the shipping state from the list and the detail.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T052 [P] Playwright `e2e/shipping-and-tracking.spec.ts` (quickstart steps 1–5 and 7):
  - pack one line and hand it over with agreement;
  - the storefront shows both lists;
  - hand over the rest, mark one shipment failed then delivered, and the other delivered;
  - the order is `Delivered` and cancel is gone.
- [X] T053 [P] Add the agreement note and the tracking lookup body (`phone`) to the scrubbed keys in `packages/shared/src/scrub.ts` if not already covered, with a test in `scrub.test.ts` (constitution VII)
- [X] T054 [P] Update the scenario comments in `apps/backend/test/db/support/operations.ts` and the "week 10 widens" comment in `packages/shared/src/status/actions.ts`. Confirm `grep -rn "due week 10" apps/backend/test/db` prints nothing
- [X] T055 Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:db`, `pnpm --filter @orderflow/api test:e2e`, and `pnpm test:e2e`, plus `pnpm --filter @orderflow/api db:drift`. Walk quickstart.md steps 1–10 by hand
  - Run 2026-12-19: all green (shared 393, backend unit 213, frontend 277, db 346, API e2e 224, Playwright 12; lint clean; no drift).
  - Quickstart steps by automated test, not walked by hand: 1–5 and 7 in `e2e/shipping-and-tracking.spec.ts`; 6 in `apps/backend/test/order-confirmation.e2e-spec.ts`; 8 in `apps/backend/test/shipments.e2e-spec.ts`; 9 in `apps/backend/test/tracking.e2e-spec.ts`. A by-hand pass in the browser, including the step-10 timings (SC-003, SC-004), is left to the reviewer.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none. T001–T005 are separate files.
- **Foundational (Phase 2)**: after Setup. BLOCKS every story.
  - T006 before T007; T007–T010 in order (one migration file);
  - T011 after T010; T012 after T011;
  - T013 and T014 in parallel any time in Phase 2;
  - T015 after T004 and T005; T016 after T015.
- **US1 (Phase 3)**: after Foundational.
- **US2 (Phase 4)**: after US1 (the shipping page exists to render the record).
- **US3 (Phase 5)**: after US1 (needs the controller and page); independent of US2.
- **US4 (Phase 6)**: backend after Foundational (independent of US1–US3); its frontend uses US2's `courier-record.tsx`.
- **US5 (Phase 7)**: after Foundational; independent of US1–US4 (its tests hand over through `operations.ts`-style e2e setup or the US1 route).
- **US6 (Phase 8)**: after US1, US3, and US4 have written their history rows.
- **Polish (Phase 9)**: after all stories.

### Within Each Story

- Tests first, failing, then service → route → hook → component → page.

### Parallel Opportunities

- T001–T005 in parallel.
- T013, T014 beside the migration work.
- In each story, the [P] tests are in different files. The `shipping-rules.db-spec.ts` cases of
  US1, US3, and US4 share one file, so write them one story at a time.
- After Phase 2: US1 → (US2 ∥ US3), US4 backend, and US5 can proceed in parallel.

---

## Parallel Example: User Story 1

```bash
# Tests together (different files):
Task: "T017 handover cases in shipping-rules.db-spec.ts"
Task: "T019 shipments.e2e-spec.ts handover and couriers"
Task: "T020 shipping-page.test.tsx"
```

## Parallel Example: User Stories 4 and 5

```bash
Task: "T036 cancel e2e after handover"
Task: "T040 tracking.e2e-spec.ts"
Task: "T042 tracking-page.test.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2. Scenarios 8 and 9 already pass at the database level.
2. Phase 3 (US1): hand over from the admin.
3. **Stop and validate**: a packed order leaves; stock falls once, and only for what left.

### Incremental Delivery

1. US1 → handover and partial shipment; scenario 8 from the screen.
2. US2 → courier record.
3. US3 → delivered or failed; scenario 9's second half from the screen.
4. US4 → cancellation until delivery and line cancel; scenario 9 complete.
5. US5 → customer tracking.
6. US6 → badges and timeline.
7. Polish → Playwright, privacy, full checks.

If the week slips, plan.md §18 keeps partial shipment and the handover deduction in the release;
US6 and the Playwright flow move to week 11 in the open.
