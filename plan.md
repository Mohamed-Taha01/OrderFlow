# OrderFlow
## Master Product & Execution Plan

| | |
|---|---|
| Version | 1.4 |
| Date | 12 December 2026 |
| Initial market | Egypt |
| Later market | GCC |
| Product type | Multi-tenant commerce and order-operations platform |
| Delivery status | Weeks 0–5 done (foundation; data model, statuses, order-number counter, database tests; auth, store creation, permissions, RLS; product catalog, variants, photos, stock ledger; storefront browsing, first milestone reached; cart and guest checkout). Weeks 6–10 done (admin orders and manual orders; confirmation, deposit, and reservation; ready list and picking; fulfillment close; shipping and customer tracking). Week 11 (daily dashboard and store settings) is implemented on `011-daily-dashboard`, awaiting review |
| Initial delivery | Pilot for one store |
| Capacity | One developer, 3–4 hours per day |
| Requirements source | `OrderFlow_BRD_AR_v1` (25 November 2026) |

This file is the execution source of truth. Where it conflicts with the earlier English draft or with the BRD, this file wins. The BRD remains the detail reference for features this file does not change.

Version 1.2 simplifies the order cycle. One order status replaces the separate fulfillment, shipping, and payment machines. Review and packing are actions on the line. Named batches and an in-transit status are outside the pilot.

Version 1.3 puts store creation in the merchant's hands. The merchant registers and creates the store. There is no seed script and no platform-admin approval in the pilot.

Version 1.4 closes the open execution rules. The delivery address is governorate, area, street, and an optional landmark. A phone-call order has its own source. Contact results, edits before reservation, a failed shipment, and preparation takeover each have one outcome.

BRD section 4.1 describes the target product, not the MVP. The locked decisions in this file close the items that were still open.

---

# 1. Executive Summary

OrderFlow combines a storefront and order operations for one store in the pilot, then expands to many stores.

Target order cycle:

1. Product discovery on the storefront, or a manual order from a messaging channel.
2. Cart and guest checkout.
3. Order creation with no inventory reservation. An incomplete manual order stays a draft.
4. Customer confirmation. An optional deposit blocks the next step until it is marked received.
5. Inventory reservation when confirmation is complete. The order becomes ready for fulfillment.
6. An employee works the ready list, and picking is recorded per line.
7. Hold the affected line on a shortage, with no automatic stock change. Other lines and other orders continue.
8. Review, then packing, as actions on the line.
9. Full or partial handover to the courier. Physical quantity decreases here.
10. The customer sees that the order, or part of it, has shipped.
11. Staff can cancel until the customer receives the goods.
12. When every line has shipped or been cancelled, the order is out for delivery. Final delivery is recorded after that.

The first goal is to run an existing sportswear store at about 30–50 orders per day. Those orders currently arrive through WhatsApp, Facebook, and Instagram. The first release is not a full Shopify replacement.

## Vision

One platform where the merchant sells, receives orders, manages inventory, prepares orders, and coordinates shipping without disconnected tools.

## Value

- Fewer missed and duplicated orders.
- One order record regardless of channel.
- More accurate size and color stock.
- Fewer picking mistakes.
- A clearer end-of-day preparation flow.
- Operational visibility for the store owner.
- An independent branded storefront for each store.

---

# 2. Locked Decisions

Accepted by the product owner on 12 December 2026.

| # | Topic | Decision |
|---|---|---|
| 1 | Payment | Cash on delivery. At confirmation, staff can record a deposit the customer sends. The remainder is collected on delivery. No payment gateway in the MVP. |
| 2 | Shipment notice | The tracking page tells the customer that the order, or part of it, has shipped. Courier integration comes later. |
| 3 | Cancellation window | Staff can cancel until delivery to the customer is recorded. |
| 4 | Partial shipment | Allowed. A shipment contains some lines. The rest stay open. |
| 5 | Permissions | The store owner grants each person's permissions. Review is its own permission, for the preparer or for someone else. |
| 6 | Edits | No edits after the order is `Ready`. Before that, staff can correct the customer, the delivery address, and the lines. A later release may allow selected lines to change after `Ready`. Lines are stored as snapshots so history stays intact. |
| 7 | Reservation lifetime | No expiry. A reservation lasts until the line ships or is cancelled. |
| 8 | Address | Subdomain only. Example: `runx.orderflow.com`. |
| 9 | Waybill | Postponed. The tracking number is optional text. No PDF generation. |
| 10 | Phone | Stored with country code `+20` in E.164 form. |
| 11 | Order number | Public number shaped like `RUNX-2612-0042`. Internal id is a UUID. |
| 12 | Order cycle | One order status, a four-value line status, deposit and collection fields, and shipment records. Review and packing are line actions. Named batches and an in-transit status are postponed. |
| 13 | Store creation | The merchant registers and creates the store. No seed script and no approval step in the pilot. Another merchant can use the same screens. |
| 14 | Delivery address | Governorate, area, and street are required before confirmation. Landmark is optional. Name, phone, and these fields are what staff hand to the courier. |
| 15 | Order source | `Storefront`, `WhatsApp`, `Instagram`, `Facebook`, `Phone`, or `Other`. `Phone` means the order arrived by a phone call. |

## Execution reading of decisions 1, 3, 4, and 6

These rules are the accepted behavior, so the decision sentences have an implementation:

- If staff request a deposit, preparation does not start until the deposit is marked received. If no deposit is requested, confirmation makes the order ready for fulfillment immediately.
- Until the order is `Ready`, staff can correct the customer, the delivery address, and the lines. After `Ready`, those values stay stored. A correction is a cancellation plus a new order.
- A shipment that leaves lines behind is created only after staff record that the customer agreed. The tracking page lists shipped lines and remaining lines.
- Cancellation after the goods have left with the courier records the cancellation, leaves quantity off the shelf, and does not call the courier. Stock returns through an adjustment after inspection, when the goods come back.
- Cancelling an order with a received deposit does not refund it automatically. Staff record the disposition: returned manually, kept by the store, or moved to a new order.

---

# 3. Business Context

## 3.1 Current workflow

An online sportswear store:

1. The customer contacts the store through WhatsApp, Facebook, or Instagram.
2. A moderator collects the order details.
3. Orders are shared manually in a WhatsApp group.
4. Preparation starts near the end of the day, one order at a time.
5. Availability usually depends on employees knowing where items sit on the shelves.
6. Shipping papers are prepared manually.

Estimated volume: 30–50 orders per day.

## 3.2 Problems

| Problem | Impact |
|---|---|
| Orders spread across channels | Hard to see every order |
| Manual collection | Missed or duplicated orders |
| WhatsApp coordination | No shared order status |
| Unreliable stock | Wrong availability |
| Size and color | Picking mistakes |
| One-by-one preparation | Slow fulfillment |
| No structured exception handling | Delays |
| Fully manual shipping | Operational load |

## 3.3 Opportunity

The differentiation is the link between selling, inventory, preparation, and shipping. A storefront alone does not solve the daily problem.

---

# 4. Users

| Role | Responsibility in the pilot |
|---|---|
| Store owner | Store setup, permission grants, products, inventory, and operational visibility. All permissions. |
| Manager | Daily operations within the permissions the owner grants. |
| Moderator | Manual orders, confirmation, deposits, and cancellation, within granted permissions. No stock adjustment without that permission. |
| Fulfillment employee | Picking, shortages, and preparation. Review only when that permission is granted. |
| Shipping operator | Courier, optional tracking number, handover, and shipment status updates. |
| Customer | Browse, guest checkout, and tracking by order number plus phone. No account. |
| Platform administrator | Out of the pilot. There is no staff screen for creating or approving stores. |

The merchant creates the store after registering. A platform-admin portal, billing, and an approval queue are not part of the pilot.

---

# 5. MVP Scope

## 5.1 In the MVP

- Merchant registration and store creation. The person who creates the store is its owner.
- Store isolation from day one: `store_id` and database policies, even while one store is live.
- Employee login, password reset, and rejection of a disabled member on every request.
- Permissions granted by the store owner, with editable presets.
- Store identity: name, logo, colors, description, contact details, currency `EGP`, timezone `Africa/Cairo`.
- Subdomain. A custom-domain mapping column may exist empty, with no screen.
- One responsive storefront. Arabic RTL by default. English LTR.
- Simple categories, a product grid, text search, and pagination.
- Products with size/color variants, a SKU unique inside the store, and at least one image per color.
- A separate balance per variant: physical, reserved, and available.
- A cart that does not reserve stock. Guest checkout. Cash on delivery. A flat store shipping fee, which may be zero.
- Phone normalization to `+20`. A public order number. Price and variant snapshots on each order line.
- Manual orders from WhatsApp, Instagram, Facebook, phone, or another source. Source is required.
- An incomplete manual order is saved as `Draft` with the missing fields. A storefront order is created only when it is complete.
- Confirmation records the employee, the time, the contact result, and notes.
- An optional deposit blocks preparation until it is marked received.
- Atomic reservation when confirmation is complete, once per line, with no expiry. The order becomes `Ready`.
- A ready list and picking per line. A named batch is postponed until more than one person prepares at the same time.
- Shortage and stock discrepancy: hold the line, keep the reservation, and leave stock unchanged. Other lines and other orders continue.
- Review and packing as actions on the line. Review is its own permission. Courier handover decreases physical quantity.
- Partial shipment after the customer's agreement is recorded.
- A customer tracking page.
- Cancellation until delivery to the customer, using the stock rules in section 8.
- An operational counter dashboard.
- Append-only stock movements and status history. Ordinary users cannot update or delete them.

## 5.2 Out of the MVP

- Payment gateways, cards, and automatic refunds.
- WhatsApp, Instagram, and Facebook integrations, and a unified inbox.
- Courier integrations, live shipping rates, courier booking, and waybill PDFs.
- Custom domains.
- Customer accounts and a customer-managed address book.
- Email invitations as a separate product. Creating the employee and granting permissions is enough for the pilot.
- Multi-warehouse screens. One default warehouse row per store exists in the data only.
- Order edits after the order is `Ready`.
- Named fulfillment batches.
- An in-transit shipping status. The pilot records handover, then delivered or failed.
- A returns workflow. Putting goods back on the shelf is a manual adjustment after inspection.
- Automatic reservation expiry.
- Employee performance reports, courier cash reconciliation, and stage-duration analytics.
- CSV export of customer data.
- CSV import, unless the SKU count is too large to enter by hand during the catalog week.
- SMS and email notifications. During the pilot the moderator still updates the customer on WhatsApp.
- Subscriptions and billing.
- A platform-admin portal and an approval queue for new stores.
- AI, a workflow builder, demand forecasting, and accounting.

## 5.3 After the pilot

| Phase | Goal | Examples |
|---|---|---|
| Multi-store operations | A second store on the same account, and richer store setup | Employee email invitations, custom domain, wider settings, a broader activity log |
| Integrations | Less manual entry | One payment gateway after a provider is chosen, one courier, customer notification, waybill |
| Expansion | After the pilot proves the workflow | Edits to selected lines after `Ready`, returns, warehouses, named batches, an in-transit status, GCC, analytics |

Another merchant can already register and create a store during the pilot. The later phase adds a second store on the same account, invitations, and a custom domain. Each phase is reviewed against real merchant demand. A later-roadmap item is not a build commitment.

---

# 6. State Machines

One order status. Each line has its own status. Deposit, collection, review, and packing are recorded fields. A shipment records what left and has its own status. The employee badge is derived for display. Every order, line, and shipment transition runs in a database function inside a transaction and writes a history row.

## 6.1 Order `order_status`

`Draft` → `AwaitingConfirmation` → `Ready` → `InFulfillment` → `OutForDelivery` → `Delivered`

From any state before `Delivered`, the order can move to `Cancelled` under section 8.

- A storefront order is created as `AwaitingConfirmation` only when the required fields are present.
- A manual order may be saved as `Draft` with the list of missing fields. A draft is not on the ready list.
- Confirmation and preparation are rejected on `Draft`.
- `Ready` means the customer agreed, a requested deposit has been received, and every line is reserved. It is not only a stock check.
- `InFulfillment` starts when an employee begins the order. Other orders stay on the ready list.
- `OutForDelivery` starts when every line is `Shipped` or `Cancelled` and at least one line is `Shipped`.
- `Delivered` starts when every shipment is `Delivered`.
- If every line is `Cancelled` and nothing has shipped, the order becomes `Cancelled`.

## 6.2 Line status

`Open` → `Shipped`

Side paths:

- `Held`: a shortage or stock discrepancy on that line. Other lines on the same order continue. Other orders continue.
- `Cancelled`: the line is closed without leaving.

Review and packing are actions on an `Open` line. Each stores the employee and the time. Packing is rejected before that line is reviewed. A `Held` line is not reviewed, packed, or shipped until it returns to `Open`.

## 6.3 Shipment status

`HandedOver` → `Delivered`

Or `Failed` when delivery cannot be completed.

There is no "label created" state and no in-transit state in the pilot. Status updates are manual.

A shipment belongs to one order and lists the lines and quantities that left. The order has no separate shipping status. Customer tracking is derived from the lines and the shipments.

## 6.4 Deposit and collection

These are fields on the order, not a status machine.

`deposit_status`: `NotRequested`, `AwaitingTransfer`, or `Received`. The rules are in section 7.4.

`collection_status`: `Pending`, `Collected`, or `Failed`.

A cash-on-delivery order stays `Pending` until staff record collection. Delivery to the customer does not mark the money collected, because the courier usually remits later. There is no automatic refund state.

## 6.5 Employee badge

Computed for display. It is not the stored source of truth. The first matching row below is the badge.

| Badge | Condition |
|---|---|
| Cancelled | `Cancelled` |
| Delivered | `Delivered` |
| On hold | A line is `Held` |
| Delivery failed | A shipment is `Failed` and the order is not `Delivered` |
| Partially shipped | Some lines are `Shipped` and some are still `Open` |
| Out for delivery | `OutForDelivery` |
| In fulfillment | `InFulfillment` |
| Ready for fulfillment | `Ready` |
| Awaiting deposit | `AwaitingConfirmation`, and a deposit was requested and is not received |
| Awaiting confirmation | `AwaitingConfirmation` |
| Draft | `Draft` |

## 6.6 What the customer sees

Lookup uses the public order number plus the phone in `+20` form. Lookup attempts are rate-limited.

The storefront default language is Arabic, so the tracking page shows these labels. When more than one row matches, the partial-shipment label wins over "جاري التجهيز".

| Customer label | When |
|---|---|
| قيد التأكيد | `Draft` or `AwaitingConfirmation`, and no deposit is waiting |
| بانتظار العربون | A deposit was requested and is not received |
| مؤكد | `Ready` |
| جاري التجهيز | `InFulfillment`, and no line has shipped |
| تم شحن جزء من الطلب | Some lines are `Shipped` and some are `Open` or `Held`, with both lists shown |
| تم الشحن | `OutForDelivery` |
| تم التسليم | `Delivered` |
| ملغي | `Cancelled` |

Held lines, stock discrepancies, and failed shipments stay on the employee screens. The customer label follows the table. A partial shipment shows "تم شحن جزء من الطلب". `OutForDelivery` shows "تم الشحن" until the order is `Delivered` or `Cancelled`.

---

# 7. Order Cycle

## 7.1 Creation

Sources: the storefront, or staff entry.

Required before confirmation:

- Full name.
- A phone that is valid after normalization.
- Governorate, from the Egypt list. Area and street. Landmark is optional.
- At least one line: a published variant and a quantity greater than zero.
- Source: `Storefront`, `WhatsApp`, `Instagram`, `Facebook`, `Phone`, or `Other`. `Phone` means the order arrived by a phone call.

Order notes are optional.

The delivery address is stored on the order: governorate, area, street, and landmark. The fields stay text so a GCC governorate list can be added later without a new field. These fields, with the customer name and phone, are what staff hand to the courier.

While the order is `Draft` or `AwaitingConfirmation`, a member with `orders.create_manual` can correct the name, phone, delivery address, and lines. A line can be removed or its quantity lowered. A new line uses a published variant. Prices are recalculated on the server. A manual unit price still requires a reason. The customer cannot edit a storefront order after submitting it.

An incomplete storefront submission is rejected and no order is created. An incomplete manual order is saved as `Draft` with the missing reasons.

Price is calculated on the server. The storefront uses the variant price when set, otherwise the product base price. A manual order may record a different unit price with a reason, and keeps the catalog price on the snapshot. The storefront does not accept a customer-entered price.

Shipping fee equals the flat amount in store settings. Total equals the sum of lines plus that fee. Both are copied onto the order.

The public order number is assigned at creation.

## 7.2 Cart

- Show the item, size, color, quantity, and price.
- Update quantity and remove lines.
- Revalidate availability when the cart opens and when checkout is submitted.
- Available stock equals physical stock minus reserved stock.
- The cart writes neither physical nor reserved quantity.
- Two orders awaiting confirmation may exist for the last unit. Atomic confirmation decides which one reserves it.

## 7.3 Confirmation

Each contact result is an append-only attempt: result, employee, time, and notes. The order screen shows the latest attempt.

| Result | Effect |
|---|---|
| Confirmed | The confirmation steps below |
| Refused | The cancellation path, with no reservation |
| No answer | The order stays `AwaitingConfirmation`. No reservation. Another attempt can be recorded |
| Wrong number | The order stays `AwaitingConfirmation`. No reservation. Staff can correct the phone before the order is `Ready` |

When the result is "confirmed", staff also record whether a deposit is requested, its amount, and its channel:

1. Reject the action when the order is `Draft`, `Cancelled`, or already `Ready` or later.
2. Revalidate that the variant is published and the quantity is valid.
3. If a deposit was requested and is not received: the order stays `AwaitingConfirmation`, with no reservation and no place on the ready list.
4. When confirmation is allowed: reserve every line in one transaction. Failure of one line rolls back the whole reservation attempt.
5. A repeated confirmation does not create a second reservation.
6. After the reservation succeeds: `Ready`.

When quantity is insufficient, the order stays `AwaitingConfirmation` with a stock-shortage reason. It is not cancelled automatically. Staff remove or reduce the short line, then confirm again.

## 7.4 Deposit

| Field | Rule |
|---|---|
| `deposit_status` | `NotRequested`, `AwaitingTransfer`, or `Received` |
| Amount | Greater than zero when a deposit is requested, and less than or equal to the order total |
| Channel | Free text: Vodafone Cash, InstaPay, bank transfer, or whatever staff type |
| Reference | Transfer reference, optional |
| Received by | Employee and time when status becomes `Received` |

Balance due equals order total minus the received deposit.

Marking the deposit received is what starts reservation and moves the order to `Ready`, once the commercial confirmation exists. There is no gateway, no webhook, and no trust in a bank return page.

Deposit disposition on cancellation: `ReturnedManually`, `Kept`, or `MovedToNewOrder`. No automatic money movement.

## 7.5 Fulfillment

An order appears on the ready list when its status is `Ready`.

- The ready list is the pilot work list. An employee starts one order from it. A named batch, with its own number and assignee, is postponed until more than one person prepares at the same time.
- Picking and exceptions are recorded on the order line, not on a quantity pooled across orders.
- A held line does not stop the other lines on that order, and it does not stop any other order.
- The first start sets `InFulfillment`, records the employee and the time, and a second start is rejected.
- A member with `fulfillment.pick` can take over an order that is already `InFulfillment`. Takeover updates the current preparer and the time, writes a history row, and leaves picked lines as they are.
- After the order is `Ready`, name, phone, delivery address, lines, quantities, and prices stay as stored. A correction is a cancellation plus a new order.
- Review requires the `fulfillment.review` permission and a recorded result on the line. The same person is allowed when they hold the permission. When the store setting "reviewer must be a different person" is on, the reviewer cannot be the current preparer.
- Packing requires `fulfillment.pack` and is rejected before that line is reviewed.
- A `Held` line cannot be reviewed, packed, or shipped until it returns to `Open`.

## 7.6 Shortage and stock discrepancy

When the shelf quantity differs from the recorded quantity:

1. The affected line becomes `Held`. The order stays `InFulfillment`. Other lines can continue.
2. The reservation stays.
3. The case records expected quantity, actual quantity, reason, and the reporting employee.
4. No automatic stock adjustment is written.
5. An employee with adjustment permission records a separate stock movement with a reason and a user, continues the line by returning it to `Open`, chooses a partial shipment after customer agreement, or cancels the line.
6. An adjustment that would drop physical quantity below reserved quantity is rejected.

A commercial shortage and a physical discrepancy differ in how they are resolved. They share the starting point: the line is held, and a short line is not shipped silently.

## 7.7 Partial shipment

- Customer agreement is stored on the shipment when it leaves at least one non-cancelled line behind: employee, time, and a short note. A shipment of every remaining `Open` line does not require that agreement.
- The shipment is linked to lines and quantities.
- Shipped quantity cannot exceed packed quantity that has not already shipped.
- Creating the shipment is rejected before the included lines are reviewed and packed.
- Lines outside the shipment keep their status and stay reserved.
- The customer sees "تم شحن جزء من الطلب" with both lists while any line is still `Open` or `Held`.
- A later shipment, or cancellation of the remaining lines, moves the order to `OutForDelivery` once every line is `Shipped` or `Cancelled` and at least one line is `Shipped`.
- The order becomes `Delivered` only when every shipment is `Delivered`.
- One shipment per dispatch. Combining several orders on one waybill is postponed.

## 7.8 Courier handover

In one transaction, for each line on the shipment:

- Physical quantity decreases by the shipped quantity.
- The reservation for that quantity is consumed.
- A stock movement of type `ShipmentIssue` is written.
- The line becomes `Shipped`.
- Courier, employee, time, and the tracking number when present are stored.
- If no `Open` or `Held` line remains, the order becomes `OutForDelivery`.

The courier record is the recipient name, the phone in `+20` form, governorate, area, street, the landmark when present, and the lines on this shipment. The order source stays on the order. It is the channel the order came from, including `Phone` when it arrived by a phone call.

Shipping staff can then set that shipment to `Delivered` or `Failed`. Each update stores its source and time. `Failed` does not increase stock. If the courier later completes delivery, staff set that same shipment to `Delivered`. That change does not move stock again. If the goods will not be delivered, staff cancel the order under section 8. Cancellation does not restock. Goods that come back return through an adjustment after inspection. The order becomes `Delivered` only when every shipment is `Delivered`.

---

# 8. Cancellation

A member with `orders.cancel` can cancel until `Delivered` is recorded for the customer.

| When | Stock | Deposit | Shipping |
|---|---|---|---|
| Before any courier handover | Release the line reservations once. Physical quantity stays unchanged | Manual disposition of a received deposit | No shipment |
| After some lines have left, before the customer receives them | Lines that left do not return on their own. Lines that have not left release their reservation | Manual disposition | The outbound shipment is marked cancellation requested. The system does not call the courier |
| After `Delivered` | The action is unavailable. A later return is an adjustment after inspection | Outside the automatic path | Status stays delivered |

A cancelled order is not deleted. Its number is not reused. A second reservation release is rejected. Cancelling one line releases only that line's quantity. When the last remaining line is cancelled and nothing has shipped, the order becomes `Cancelled`. When the last remaining line is cancelled after something has shipped, the order becomes `OutForDelivery`.

A fulfillment employee without cancel permission cannot cancel.

---

# 9. Inventory

These rules live in the database, not only in the frontend.

1. Balance is tracked per variant, and each variant has a SKU unique inside the store.
2. Available stock equals physical stock minus reserved stock, and available stock cannot be negative.
3. The cart does not reserve.
4. Reservation happens when confirmation is complete, including deposit receipt when a deposit was requested, in one transaction, once per line.
5. A repeated confirmation does not reserve twice. One active reservation is allowed per order line.
6. Reservations do not expire.
7. Cancellation before the line leaves releases that reservation once.
8. Courier handover of the line decreases physical quantity and consumes the reservation together.
9. A picking discrepancy does not change the balance.
10. Every movement has a type, a quantity, a reason, a user, a reference, and a time.
11. Adjustments require permission, and are rejected when physical quantity would fall below reserved quantity.
12. Archiving a variant hides it from the storefront and blocks new orders. Existing lines keep their snapshots. Deletion is forbidden when order history exists.
13. One default warehouse row exists per store, with no warehouse screens.

| Event | Physical | Reserved |
|---|---|---|
| Opening balance or goods receipt | Increases | Unchanged |
| Confirm a line | Unchanged | Increases once |
| Cancel a line before it leaves | Unchanged | Decreases once |
| Picking discrepancy | Unchanged | Unchanged; the line becomes `Held` |
| Authorized adjustment | Increases or decreases | Unchanged |
| Hand the line to the courier | Decreases | Consumed |
| Return after inspection | Increases by an adjustment with reason "return" | Unchanged |

The low-stock threshold is a store setting, default 3, and it appears on the counter dashboard. There is no external alert.

---

# 10. Permissions

The store owner has every permission and is the person who ticks the boxes for others. Presets fill the boxes, and the owner can change them afterward.

| Key | Effect |
|---|---|
| `orders.create_manual` | Create a manual order, and edit customer details, the delivery address, and lines while the order is `Draft` or `AwaitingConfirmation` |
| `orders.confirm` | Record a contact attempt, and confirm when the result is confirmed |
| `orders.deposit` | Request a deposit, mark it received, and record its disposition |
| `payments.collect` | Record cash collection, or record that collection failed |
| `orders.cancel` | Cancel within the window in section 8 |
| `catalog.manage` | Products, categories, variants, images, and archiving |
| `inventory.receive` | Opening balance and goods receipt |
| `inventory.adjust` | Adjustment with a reason |
| `inventory.resolve_discrepancy` | Close a discrepancy case |
| `fulfillment.pick` | Start preparation, take it over, pick, and report a shortage |
| `fulfillment.review` | Final review |
| `fulfillment.pack` | Packing |
| `shipping.handover` | Create the shipment and record courier handover |
| `shipping.update` | Mark a shipment delivered or failed. A later change from failed to delivered does not move stock |
| `customers.read` | Search by phone inside the store |
| `settings.manage` | Store identity, shipping fee, low-stock threshold, and the reviewer setting |
| `members.manage` | Create an employee, change permissions, and disable the member. Rejected unless `is_owner` is set |

A disabled member is rejected on every API request, not only at login.

The store setting `require_different_reviewer` is off by default. When it is on, review is rejected if the reviewer is the current preparer.

Every permission denial is written to an append-only log.

Password reset goes through the auth provider. Advanced session management comes later.

---

# 11. Phone, Order Number, and URL

## 11.1 Phone

Stored form: `+201012345678`.

Normalize before save and before search:

1. Remove spaces and dashes.
2. A leading `00` becomes `+`.
3. An 11-digit `01XXXXXXXXX` replaces the leading zero with `+20`.
4. `20` followed by 10 digits is prefixed with `+`.
5. The result must be `+20`, then `10`, `11`, `12`, or `15`, then 8 digits.

One customer per normalized phone inside a store. Storefront and manual orders attach to that customer or create them. Phones from different stores are never mixed.

The column stays E.164 so a GCC country code can be accepted later without a new field. Pilot validation accepts `+20` only.

## 11.2 Order number

Example: `RUNX-2612-0042`.

| Part | Rule |
|---|---|
| `RUNX` | A 4-letter uppercase store code. Set when the store is created and unchanged if the slug changes |
| `2612` | Year and month in `Africa/Cairo` at creation time |
| `0042` | Monthly sequence from one counter row per store and month, locked inside the insert transaction |

- Assigned when the order is created, including a manual order that is not confirmed yet.
- Unique on `(store_id, order_number)`.
- Foreign keys use the UUID.
- A cancelled number is not reused.
- After 9,999 orders in one month, the sequence grows to five digits and the full string stays unique.
- `MAX(order_number) + 1` against the orders table is forbidden, because concurrent creates will collide.

## 11.3 URL

Format: `{slug}.orderflow.com`.

The server resolves the store from the slug. The slug is not an authorization mechanism. Custom domains are postponed, and a mapping table can be added later without changing the store entity. Local development may use `/s/{slug}` so subdomain setup does not consume the week.

---

# 12. Storefront

## 12.1 Identity

Name, logo, colors, description, contact details, the store catalog, and the store URL.

## 12.2 Home

Logo, navigation, categories, product grid, search entry, cart, and language switch. One optional promotional banner if the week has room. The banner is the first item to drop if the schedule slips.

## 12.3 Listing and details

Grid: image, name, price, and availability. Filter by category. Text search. Pagination.

Product page: images, name, description, price, sizes, colors, availability of each variant, quantity, and add to cart. An unavailable variant cannot be added. The displayed image follows the selected color when a color image exists.

## 12.4 Cart and checkout

Behavior is defined in section 7. Guest checkout collects name, phone, governorate, area, street, an optional landmark, notes, a summary, cash on delivery, and the flat shipping fee, then confirms order creation.

Policy and contact content is a simple text setting on the store, with no content-management system.

## 12.5 Tracking

Public order number plus phone. Labels are in section 6.6. A partial shipment shows both lists. The tracking number is shown when staff recorded one.

---

# 13. Admin

## 13.1 Authentication and store creation

Email and password, store membership, logout, and protected admin pages. Password reset is in scope.

A new merchant registers, then creates a store. The form collects the store name, the slug, and a 4-letter store code. Currency `EGP`, timezone `Africa/Cairo`, Arabic as the default language, a zero shipping fee, and a low-stock threshold of 3 are filled in and can be changed later in settings.

Creating the store runs in one transaction:

- Insert the store. `slug` and `store_code` are unique across all stores. The store code does not change if the slug changes later.
- Insert the one default warehouse.
- Insert an active membership for the creator with `is_owner` set, and with every permission.
- Leave the monthly order counter to be created on the first order.

The creator lands in that store's admin. There is no approval step and no seed script. Billing is out of the pilot. A platform administrator does not participate.

In the pilot, one account creates one store. A second store for the same account waits until more than one merchant is in operation. Another person can register and create their own store through the same screens.

## 13.2 Dashboard

Counters for the current store only:

- New orders awaiting confirmation.
- Awaiting a deposit.
- Ready for fulfillment.
- In fulfillment.
- On hold.
- Out for delivery.
- Variants under the low-stock threshold.

No business-intelligence dashboards.

## 13.3 Products

Create, edit, archive, images, category, price, variants, SKU, stock, and availability. Archiving blocks new sales.

## 13.4 Orders

List and detail, search by order number, phone, and SKU, and filters for status, channel, and date. Detail shows the customer, lines, source, the order status, deposit, collection, shipments, and the timeline.

## 13.5 Shipping in the MVP

Staff pick the courier from text or from a list the store maintains, enter an optional tracking number, and record handover. The courier record shows the recipient name, phone, governorate, area, street, landmark when present, and the lines on the shipment. Staff then mark the shipment delivered or failed. A failed shipment can later be marked delivered if the courier completes delivery, and that does not move stock. There is no in-transit step. A shipment is rejected before its lines are reviewed and packed.

---

# 14. Data Model

This is the starting point for implementation and is reviewed in the week-1 schema. The outcome of that review is decision E-08 in section 24; `specs/001-data-model/data-model.md` holds the full column list. Every operational table carries `store_id`. Use foreign keys. Index `store_id` and the fields used in filters. Inventory and order operations run in transactions. The frontend is not the source of truth.

## Store

`id`, `name`, `slug`, `store_code`, `logo_url`, `primary_color`, `default_language`, `currency`, `timezone`, `shipping_fee`, `low_stock_threshold`, `require_different_reviewer`, `status`, `created_at`.

`slug` and `store_code` are unique across all stores.

## User

`id`, `email`, authentication reference, `created_at`.

## Store membership

`id`, `store_id`, `user_id`, `is_owner`, `status` (`Active` / `Disabled`), and the set of permission keys.

The creator's membership has `is_owner` set. One owner per store in the pilot. The owner cannot be disabled. Transferring ownership is postponed.

## Category

`id`, `store_id`, `name`, `description`, `status`, display order.

## Product

`id`, `store_id`, `category_id`, `name`, `description`, `base_price`, `status` (`Published` / `Archived`).

## Product variant

`id`, `store_id`, `product_id`, `sku`, `size`, `color`, `price_override`, `status`.

Unique constraint: `(store_id, sku)`.

## Product image

`id`, `store_id`, `product_id`, optional `color` so an image can belong to a color, `url`, sort order.

## Inventory

`id`, `store_id`, `variant_id`, `warehouse_id`, `physical_quantity`, `reserved_quantity`.

Constraints: `physical_quantity >= reserved_quantity` and `reserved_quantity >= 0`.

## Warehouse

One default row per store in the pilot. `id`, `store_id`, `name`, `is_default`.

## Stock movement

`id`, `store_id`, `variant_id`, `movement_type` (`Opening` / `Receipt` / `Adjustment` / `ShipmentIssue` / `ReturnInspection`), signed `quantity`, `reason`, `reference_type`, `reference_id`, `created_by`, `created_at`.

Append-only.

## Customer

`id`, `store_id`, `full_name`, `phone_e164`.

Unique constraint: `(store_id, phone_e164)`.

## Order

`id` UUID, `store_id`, `order_number`, `customer_id`, `source` (`Storefront` / `WhatsApp` / `Instagram` / `Facebook` / `Phone` / `Other`), `order_status` (`Draft` / `AwaitingConfirmation` / `Ready` / `InFulfillment` / `OutForDelivery` / `Delivered` / `Cancelled`), `payment_method` (`Cod` / `CodWithDeposit`), the deposit fields in section 7.4, `collection_status` (`Pending` / `Collected` / `Failed`), `collected_by`, `collected_at`, `subtotal`, `shipping_fee`, `total`, `balance_due`, `notes`, snapshots of name, phone, `governorate`, `area`, `street`, and optional `landmark` taken at creation, `preparation_started_by`, `preparation_started_at`, `created_at`.

Unique constraint: `(store_id, order_number)`.

## Order item

`id`, `store_id`, `order_id`, `variant_id`, snapshots of name, SKU, size, and color, `catalog_unit_price`, `unit_price`, `price_override_reason`, `quantity`, `line_total`, `line_status` (`Open` / `Held` / `Shipped` / `Cancelled`), `reviewed_by`, `reviewed_at`, `review_result`, `packed_by`, `packed_at`.

## Order counter

`store_id`, `year_month`, `last_value`. The row is locked when the number is allocated.

## Inventory reservation

`id`, `store_id`, `order_item_id`, `variant_id`, `quantity`, `status` (`Active` / `Released` / `Consumed`), `created_at`, `released_at`.

One `Active` reservation per order line.

Named fulfillment batches are postponed. The ready list is the set of orders in `Ready`. An order in `InFulfillment` stays with the current preparer until another picker takes it over.

## Contact attempt

`id`, `store_id`, `order_id`, `result` (`Confirmed` / `Refused` / `NoAnswer` / `WrongNumber`), `notes`, `created_by`, `created_at`.

Append-only. The order screen shows the latest row.

## Picking record

`id`, `store_id`, `order_item_id`, `expected_quantity`, `picked_quantity`, `status`, `picked_by`, `created_at`.

## Stock discrepancy

`id`, `store_id`, `order_item_id`, `variant_id`, `expected_quantity`, `actual_quantity`, `reason`, `status`, `reported_by`, `resolved_by`, `resolution`.

## Shipment

`id`, `store_id`, `order_id`, `shipping_company`, optional `tracking_number`, `status` (`HandedOver` / `Delivered` / `Failed`), `customer_agreed_by`, `customer_agreed_at`, `handed_over_at`, `handed_over_by`, `cancellation_requested`.

## Shipment item

`id`, `store_id`, `shipment_id`, `order_item_id`, `quantity`.

## Order status history

`id`, `store_id`, `order_id`, subject (`Order` / `Line` / `Shipment`), `subject_id`, `old_status`, `new_status`, `changed_by`, `reason`, `created_at`.

Deposit and collection changes write a row on the order.

Append-only.

## Permission denial log

`id`, `store_id`, `user_id`, `permission_key`, `created_at`. Append-only.

---

# 15. Critical Business Rules

| ID | Rule |
|---|---|
| BR-01 | Preparation starts only after confirmation, and only after a requested deposit is received |
| BR-02 | Reservation happens when that confirmation is complete, once per line, with no expiry |
| BR-03 | Cancelling a line before it leaves releases its reservation. A discrepancy under investigation does not release it |
| BR-04 | A `Draft` or `AwaitingConfirmation` order is not prepared |
| BR-05 | A physical shortage holds the affected line and keeps the reservation |
| BR-06 | Stock is not adjusted automatically. An adjustment is documented and permissioned |
| BR-07 | After the order is `Ready`, customer details, the delivery address, and lines stay unchanged in the pilot |
| BR-08 | Review is a permission. The same person is allowed unless the different-reviewer setting is on |
| BR-09 | A line is not shipped before it is reviewed and packed. A partial shipment cannot include an ineligible line |
| BR-10 | Every status change, stock movement, reservation change, and permission denial is auditable and is not deleted |
| BR-11 | Stores are isolated in data, files, and functions |
| BR-12 | Every order has a source |
| BR-13 | The cart does not reserve. Price and availability are calculated on the server |
| BR-14 | Courier handover decreases physical quantity and consumes the reservation in one transaction |
| BR-15 | Cancellation stays available until delivery to the customer. After courier handover, stock does not return on its own |
| BR-16 | A partial shipment requires recorded customer agreement, and the remaining lines stay reserved |
| BR-17 | Phones are stored as normalized `+20`, and a public order number is never reused |

---

# 16. Technical Approach

This stack is locked. One developer runs it locally with Docker and ships it behind Nginx and Cloudflare. Critical operations are not executed from the browser.

## Frontend

React, TypeScript in strict mode, Vite, React Router, TanStack Query, Zustand, React Hook Form, Zod, Tailwind, and shadcn/ui. Vitest and React Testing Library cover units and forms.

Feature-based structure. One API client. RTL from the first screen, with no hardcoded direction. Arabic is the default locale and English is the other.

## Backend and data

NestJS and TypeScript. PostgreSQL through Prisma. Redis is the cache. BullMQ, on the same Redis, is the job queue. Socket.IO is the real-time channel. Jest covers the API.

Order confirmation, deposits, reservation, cancellation, adjustments, picking exceptions, partial shipment, and courier handover run inside database transactions on the server. Every operational table carries `store_id`. Row Level Security is a second defense. It is added in week 2 with the per-request store context, on top of the week-1 `store_id` columns, foreign keys, and indexes (decision E-02). Secrets live in environment variables. The service never ships them to the browser.

Zod validates input on the API and in forms. The same phone schema is shared by both.

## Testing

Vitest for frontend units and the shared schema. Jest for the API. Playwright for the flows in section 17. Database tests for scenarios 2–5 and 8–9 are written in week 1 and marked pending, so CI stays green. Scenarios 2–5 must pass when reservation exists in week 7. Scenarios 8 and 9 must pass when the shipment functions exist in week 10 (decision E-06).

## Deployment

Docker images for the API and the web app. Nginx serves the storefront and proxies `/api` and Socket.IO. Cloudflare terminates TLS and proxies to that origin. GitHub Actions runs typecheck, tests, and image builds. Sentry receives errors. Phone numbers, addresses, and auth headers are stripped before an event is sent.

## Practices

Zod validation on input. User-facing errors in Arabic on the storefront. No secrets in the client. No phone numbers or addresses in error-monitoring tools.

---

# 17. Acceptance Scenarios

The MVP is not complete because the screens exist.

## 1. Successful storefront order

The customer opens the subdomain, selects a size and color, adds the variant to the cart, and checks out as a guest. The phone is stored as `+20`. The order appears in admin with its public number and the variant snapshot. No reservation exists yet.

## 2. Confirmation and reservation

The moderator confirms with no deposit. Reserved quantity increases once and available quantity decreases. The order becomes `Ready`. A second confirmation does not reserve again.

## 3. Deposit

The moderator requests a deposit. The order stays `AwaitingConfirmation` and stock is not reserved. After the deposit is marked received, reservation runs and the order becomes `Ready`. Balance due equals total minus deposit.

## 4. Race on the last unit

One unit is available. Two orders are awaiting confirmation. Two confirmations run at the same time. One reservation succeeds. Physical quantity does not fall below reserved quantity, and reserved quantity does not make available stock negative.

## 5. Cancellation before handover

A reservation is active. An employee with permission cancels. The reservation is released once. A repeated cancel does not release it again. The order remains in history.

## 6. Ready list

Several orders are `Ready`. A shortage on one order holds that line and does not stop the other orders. A second employee takes over an order already in `InFulfillment`. Picked lines stay. A second start without takeover is rejected.

## 7. Stock discrepancy

The employee reports that the shelf holds less than the record. The line becomes `Held`. The order stays `InFulfillment`. The reservation stays. No automatic adjustment is written.

## 8. Partial shipment

After agreement is recorded, some lines leave. Physical and reserved quantities change only for those lines. The customer sees the shipped part and the remaining part. The remaining lines keep their status and stay reserved. The order stays `InFulfillment` until every line is `Shipped` or `Cancelled`.

## 9. Handover, then cancellation before the customer receives the goods

After courier handover, the order is cancelled. Stock does not increase. The shipment is marked cancellation requested. Setting a shipment to `Failed` also leaves stock unchanged. If that shipment is later marked `Delivered`, stock does not move again. Cancelling an order that will not be delivered is the close path, and it does not restock. After `Delivered`, the cancel action is unavailable.

## 10. Review

Review without the review permission is rejected and logged. With the permission, the preparer can review. When the different-reviewer setting is on, that same person is rejected.

## 11. Edit around confirmation

While the order is `AwaitingConfirmation`, staff remove a short line and correct the phone and delivery address. After `Ready`, changing the address, quantity, or variant is rejected. Creating a new order is a separate path.

## 12. Tenant isolation

A user of store A requests a record of store B through the API or the database. The request is denied even when the identifiers are known.

## 13. Phone and order number

`01012345678` and `+20 10 1234 5678` match the same customer. Two orders created at the same time receive different numbers. A cancelled number does not come back.

## 14. Merchant creates a store

A new person registers, creates a store with a slug and a store code, and lands in the admin as the owner. A second registration cannot take the same slug or the same store code. No seed script and no approval step are involved.

## 15. Contact attempts

No answer and a wrong number each leave the order in `AwaitingConfirmation` and write an attempt. A later confirmed attempt can still reserve the lines.

---

# 18. Week Plan

Capacity: 5 days × 3–4 hours, about 15–20 hours a week. Fourteen weeks is an estimate, not a committed date. Each week ends with something that can be exercised. Inventory and status operations stay on the server and are not postponed until after the screens.

| Week | Focus | Output |
|---|---|---|
| 1 | Data model, order status, line status, shipment status, order-number counter, and database tests for scenarios 2–5 and 8–9 as the contract | Schema foundation. Scenarios 2–5 pending until week 7, 8 and 9 until week 10 |
| 2 | Auth, merchant signup, store creation, owner membership, permission checkboxes, RLS, subdomain, and the local dev path | Merchant creates a store |
| 3 | Category, product, variant, color image, opening balance, and goods receipt | Product management |
| 4 | Storefront, RTL and LTR, available quantity on display | Branded browsing |
| 5 | Cart, guest checkout, `+20` phone, order number, flat fee, no reservation | Storefront order creation |
| 6 | Admin orders, manual order, `Draft`, customer lookup by phone, source | Order register |
| 7 | Confirmation, deposit, atomic reservation, cancellation before handover | Core stock ledger |
| 8 | Ready list and picking per line | Safe preparation |
| 9 | Hold, discrepancy, review, packing, and the edit block after `Ready` | Fulfillment close |
| 10 | Partial shipment, courier handover with the physical deduction, delivered or failed, customer tracking, cancellation until delivery | Shipping as the customer sees it |
| 11 | Counters, shipping fee, reviewer setting, low-stock threshold | Daily dashboard |
| 12 | Isolation security, fixes, acceptance scenarios, store identity settings (name, logo, colors, default language, description, contact details; moved from week 11, `specs/011-daily-dashboard`) | Release candidate |
| 13 | Pilot on the real store | Live operation |
| 14 | Stabilization | MVP v1.0 |

Database tests for scenarios 2–5 and 8–9 are written in week 1 as the contract and marked pending with their due week. Scenarios 2–5 must pass when confirmation and reservation exist in week 7. Scenarios 8 and 9 must pass in week 10.

If week 9 or 10 slips, postpone the banner, CSV import, and any report beyond the counters. Confirmation, reservation, hold, partial shipment, and the handover deduction stay in the release.

First milestone: the merchant creates a product with variants and stock, and the customer sees it on the Arabic storefront with the store's identity. Available quantity equals physical minus reserved. Checkout is the next slice.

## Daily routine

| Activity | Duration |
|---|---:|
| Understand the task and its acceptance check | 15 min |
| Implementation | 2 hours |
| Testing and debugging | 45 min |
| Review and cleanup | 30 min |
| Notes and next-day planning | 15 min |

Four days of implementation and one day of integration and fixes. Unfinished work moves to the next week in the open. It is not covered by starting another feature.

---

# 19. Risks

| Risk | Impact | Handling in this plan |
|---|---|---|
| Scope growth | Delay | Section 5.2 is binding. Deposit and partial shipment stay in scope as manual records only |
| Solo development | Limited time | The locked stack in section 16, and no gateway or courier API in the pilot |
| Inventory races | Overselling | The reservation transaction and scenario 4 |
| Physical deduction at the wrong moment | Stock looks available after it has shipped | Deduct only at courier handover, scenario 8 |
| Weak isolation | Data leakage | RLS and scenario 12 |
| Deposit with no gateway | Staff forget to mark it received | Preparation stays blocked until it is marked received |
| Partial shipment without agreement | Customer dispute | Agreement is recorded before a shipment that leaves lines behind |
| Cancellation or failed delivery after the goods have left | Stock returns by mistake | No automatic restock. Scenario 9 |
| Bad opening stock | False shortages | A physical count before go-live, then adjustments with a reason |
| Unnormalized phones | Duplicate customers | Section 11.1 |
| Colliding order numbers | Confusion on WhatsApp | A locked counter, never `MAX+1` |
| Open store signup | Stores created by people outside the pilot | Same screens for every merchant. Billing and an approval queue stay postponed. The production address stays unlisted until the pilot merchant is ready |
| Pressure to edit lines during the pilot | Scope slip | Forbidden for now. The correction path is cancel and create again |

---

# 20. Pilot Metrics

Measure these after the store's current baseline is recorded. Do not invent improvement percentages before that measurement.

- Orders created in OrderFlow compared with orders that stayed outside it.
- Orders that reached `Ready` and never entered `InFulfillment`.
- Time from creation to confirmation.
- Stock discrepancies and oversells.
- Reservation release errors and duplicate reservations.
- Preparation time, orders prepared per employee per day, and hold count.
- Partial shipments, and time from confirmation to courier handover.
- Orders missing a tracking number when the courier provided one.
- Employees active per day.

---

# 21. Definition of Done

1. The business rule is written in this file or in a later decision appended to it.
2. The UI exists.
3. The operation works on the server, inside a transaction where this plan requires one.
4. Input validation exists.
5. Permission and tenant isolation are enforced.
6. Loading and error states exist.
7. The critical path is covered by a test from section 17.
8. RTL and LTR were checked on the storefront.
9. No cross-store data exposure exists.
10. The feature was tried in a flow close to the store's day.

A visually finished screen is not a finished feature.

---

# 22. Execution Principles

1. Build for a real store at 30–50 orders a day.
2. Finish the order cycle before isolated features.
3. Keep the first release narrow, and keep the deposit, partial shipment, and cancellation-until-delivery inside it because they are product decisions.
4. Use a managed service where it saves time without weakening store isolation.
5. Keep status, inventory, and money rules on the server.
6. Treat inventory as an operational and financial record. Goods leave stock at courier handover.
7. One order's exception does not stop another order.
8. Important actions are recorded and are not deleted.
9. Test with the real store's employees.
10. Expand after the pilot.

---

# 23. Next Step

1. Adopt this file as execution reference v1.4.
2. Create the development repository. Run PostgreSQL and Redis with Docker for local work, and keep a separate production environment.
3. Freeze the section 14 schema, the order, line, and shipment statuses, and the critical scenario tests.
4. Implement registration, store creation, and store context.
5. First vertical slice: create a product with variants and stock, and show it on the storefront.
6. Then cart and order creation, then confirmation, deposit, and reservation, then fulfillment, then partial shipment and tracking.

Steps 1 to 5 are done. The repository, Docker services, CI, and Spec Kit are in place, and the week-1 schema, statuses, and scenario tests are frozen (`specs/001-data-model`). Registration, store creation, permissions, and RLS shipped in week 2 (`specs/002-store-onboarding`). Products with variants, color photos, opening balance, and goods receipt shipped in week 3 (`specs/003-product-catalog`); its manual walk-through and the SC-001 and SC-002 timings are still open. The storefront shipped in week 4 (`specs/004-storefront`): the store's identity, a paged grid with categories and Arabic-aware search, and a product page with per-pair stock labels, in Arabic and English. The first milestone in §18 is reached. Step 6 started in week 5 with the cart and guest checkout (`specs/005-storefront-checkout`): a cart per store on the device, a server-priced quote, guest checkout with a `+20` number and a governorate, the store's flat fee, an order number from the monthly counter, and a confirmation kept on the device, with no stock reserved; the manual walk-through at phone and desktop width and the SC-001 timing are still open. The admin half of scenario 1 (the order in the merchant's list) is due in week 6. Weeks 6 to 10 completed the order cycle (`specs/006-admin-orders` to `specs/010-shipping-tracking`). Week 11 (`specs/011-daily-dashboard`) opens the admin on seven counters of §13.2, each leading to a list of the same length, adds a low-stock variant list, and adds a settings screen under `settings.manage` for the flat shipping fee, the low-stock threshold, and the different-reviewer setting; store identity settings moved to week 12. Week 12 (`specs/012-release-candidate`) adds the store identity to the settings screen (name, logo, color, default language, description, and contact details shown on the storefront), proves isolation on every route with a route inventory, a store-B fingerprint, and the RLS policy checks, maps every sentence of scenarios 1–15 to a test in `specs/012-release-candidate/scenario-coverage.md` with the full order cycle in one browser flow, and leaves the manual walk-throughs of weeks 3, 5, and 12 to the pilot week if they are not run before it.

---

# 24. Engineering Decisions

Appended under the constitution rule that a spec conflicting with this file needs a decision here. Each entry is settled. Reopening one needs a new entry that states why. Details and rejected alternatives are in `specs/001-data-model/research.md`.

| # | Date | Topic | Decision |
|---|---|---|---|
| E-01 | 16 Dec 2026 | Week-1 schema scope | Every entity in section 14 is created in week 1, including those whose operations arrive later. Later weeks add behavior and additive columns, not reshaped tables |
| E-02 | 16 Dec 2026 | RLS timing | RLS policies arrive in week 2 with the store context and the API's login role. Week 1 provides `store_id`, foreign keys, and indexes on every operational table |
| E-03 | 16 Dec 2026 | Same-store links | Every link between store-scoped records is a composite foreign key `(store_id, x_id)`, so the database rejects a cross-store link on its own |
| E-04 | 16 Dec 2026 | Rules Prisma cannot express | CHECK constraints, partial unique indexes, functions, triggers, the role, and grants live in hand-written SQL migrations beside the Prisma-generated one. Verified to cause no migration drift on Prisma 7.10 |
| E-05 | 16 Dec 2026 | Append-only enforcement | Grants on a `NOLOGIN` role `orderflow_app`: no UPDATE or DELETE on stock movements, status history, contact attempts, or permission denials; no DELETE on orders, lines, shipments, or customers; no UPDATE of ids, `store_id`, store code, or order number. A reservation moves once, one way, from `Active` to `Released` or `Consumed`, enforced by a trigger, and each change writes a status-history row with subject `Reservation` (constitution 1.0.1). Week 2 adds the login user that belongs to this role |
| E-06 | 16 Dec 2026 | Contract tests before their week | Scenario tests are written in full now and marked skipped with their due week. Their actions go through one test helper that throws until the operation exists. In the due week the helper is wired and the skip removed, with the expectations unchanged |
| E-07 | 16 Dec 2026 | Order number | `allocate_order_number(store_id, at)` in SQL increments the locked counter row with an upsert, inside the order insert transaction. The month uses the store's `timezone` column, default `Africa/Cairo` |
| E-08 | 16 Dec 2026 | Section 14 review | Additions: `orders.missing_fields`, `created_by`, `updated_at`; `order_status_history.field` so deposit, collection, and takeover changes share the table; shipment `customer_agreement_note` and `status_updated_by/at`; discrepancy `reported_at`, `resolved_at`. Unnamed value sets: store `Active`/`Disabled`, category `Active`/`Hidden`, picking `Picked`/`Short`, discrepancy `Open`/`Resolved` with resolution `Adjusted`/`ReturnedToOpen`/`PartialShipment`/`LineCancelled`. The custom-domain column is not added |
| E-09 | 16 Dec 2026 | Shared status rules | Status value sets, the transition table, the staff badge, and the customer label live in `packages/shared`. Badge and label return keys; Arabic and English text stays in the frontend's `messages.ts`. A backend test keeps the Prisma enums equal to the shared lists |
| E-10 | 16 Dec 2026 | Money | Money is `numeric(12,2)` in pounds. The database also checks `line_total = unit_price × quantity`, `total = subtotal + shipping_fee`, and `0 < deposit ≤ total` when a deposit is requested |
| E-11 | 16 Dec 2026 | Database test runs | `pnpm test:db` recreates a separate `orderflow_test` database on every run and never touches the dev database. CI runs it after `pnpm test` |
| E-12 | 16 Dec 2026 | Employee first access | The owner adds an employee by email and ticks the permissions. The employee receives one email with a single-use link. The link opens the app, confirms the email, and asks the employee to set a password before entering the store. The link expires after 72 hours and the owner can send a new one. This is the minimum path to a first password, not the invitations product that §5.2 leaves out: no invitation list, no invite to a second store, no custom message |
| E-13 | 16 Dec 2026 | Merchant email confirmation | A merchant confirms their email address before creating a store. Registration sends a confirmation link. Store creation is refused until the email is confirmed. This prevents fake accounts from taking slugs and store codes |
| E-14 | 17 Dec 2026 | Storefront order creation | A storefront order is created in one service transaction (`withTenant`), not in a database function: customer upsert, number from `allocate_order_number`, order, lines with snapshots, and the creation history row commit together or not at all. The database still guards totals, line totals, completeness, phone format, same-store links, and the number. Creation is not a transition; the transitions from week 7 (confirmation, reservation, cancellation) stay database functions as §6 states. Details in `specs/005-storefront-checkout/research.md` R2 |
| E-15 | 17 Dec 2026 | Repeated checkout | `orders.checkout_key` (nullable uuid) with `UNIQUE (store_id, checkout_key)`. The storefront sends one key per checkout; a repeat or a retry after a dropped answer returns the first order instead of creating a second. Orders without a key (manual orders) are unaffected. `orderflow_app` cannot update the key. Details in `specs/005-storefront-checkout/research.md` R6 |
| E-16 | 18 Dec 2026 | Line quantity before confirmation | While an order is `Draft` or `AwaitingConfirmation`, staff with `orders.create_manual` may raise a line's quantity as well as lower it (§7.1 named only lowering). Nothing is reserved before confirmation, so raising carries no stock risk; confirmation still decides availability. Details in `specs/006-admin-orders/spec.md` Clarifications |
| E-17 | 18 Dec 2026 | Transitions before confirmation | Completing a draft (`Draft` → `AwaitingConfirmation`) and removing a line before confirmation (`Open` → `Cancelled`) run in the service transaction with the edit that causes them, not in a database function as §6 states for transitions. They happen before any reservation, write their status-history row in the same transaction, and the database guards them: CHECKs on `missing_fields` and triggers that freeze customer, address, and line content once the order is past `AwaitingConfirmation`. Confirmation, reservation, and cancellation from week 7 stay database functions. Details in `specs/006-admin-orders/research.md` R2, R5 |
| E-18 | 19 Dec 2026 | Refused contact cancels | Recording the contact result "Refused" (§7.3) cancels the order in the same transaction as the attempt, under `orders.confirm` alone (§10 names `orders.cancel` for cancellation). The order is still `AwaitingConfirmation`, so nothing is reserved or released. A deposit already received still needs its manual disposition. Every other cancellation needs `orders.cancel`. Single-line cancellation after `Ready` arrives with discrepancy resolution in week 9. Details in `specs/007-order-confirmation/spec.md` Clarifications |
| E-19 | 19 Dec 2026 | Short pick in week 8 | A short pick (picked quantity below the line quantity) moves the line `Open` → `Held` and opens a stock-discrepancy case (expected, actual, reason, reporter) in the same transaction, under `fulfillment.pick`, in week 8 rather than week 9, so scenario 6 closes with its week. The reservation stays and no stock movement is written. Resolving the case (adjustment, return to `Open`, partial shipment, line cancellation) stays in week 9. A "picked" record is final for its line. Details in `specs/008-ready-list-picking/spec.md` Clarifications |
| E-20 | 19 Dec 2026 | Discrepancy outcomes and review result | An "adjusted" resolution writes the adjustment and returns the line `Held` → `Open` in the same transaction, so it is picked again; a new short pick opens a new case. A "partial shipment" resolution records the customer's agreement and leaves the line `Held` with its reservation, outside the week-10 shipment (§7.7); a member with `inventory.resolve_discrepancy` later returns it to `Open`, or a member who also holds `orders.cancel` cancels it. Review records one result, "passed"; a problem found at review goes through a short pick by the current preparer. Details in `specs/009-fulfillment-close/spec.md` Clarifications |
| E-21 | 19 Dec 2026 | Shipping rules in week 10 | A line ships whole: shipped quantity equals the line quantity, because packing is recorded on the whole line and a line has one status (narrows §7.7). Creating a shipment and recording courier handover are one action, since §6.3 has no state before `HandedOver`. The courier is free text with suggestions from names the store used on earlier shipments; no courier table. Whole-order cancellation is refused once any shipment is `Delivered`; the remaining lines are cancelled one by one. Any unshipped line (`Open` or `Held`) can be cancelled on its own under `orders.cancel` alone after `Ready`. Customer tracking shows the governorate only and the phone masked to its last three digits. Details in `specs/010-shipping-tracking/spec.md` Clarifications |
