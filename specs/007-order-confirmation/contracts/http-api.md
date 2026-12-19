# HTTP API: Confirmation, Deposit, Reservation, and Cancellation

Six new routes under `/api/admin/orders/:id`, in `OrdersAdminController`, plus additions to the
detail. Common rules are those of `specs/006-admin-orders/contracts/http-api.md`:

- **Membership and store**: an active member, with the store from `@Member()`.
- **Not found**: 404 `order_not_found` for a malformed, unknown, or foreign id.
- **Permissions**: 403 `permission_denied` with a denial row.
- **Validation**: 400 `invalid_input` with `fields`.
- **Caching**: `Cache-Control: no-store`.

Shared types are in [shared.md](./shared.md). Database codes are in
[database.md](./database.md).

## Common to every action

- **Body**: every body carries `expectedUpdatedAt`, the detail's `updatedAt`.
- **Success**: 200 with `OrderActionResult`:

  ```json
  { "outcome": "ready", "lines": [], "order": { "…": "OrderDetail" } }
  ```

  `outcome` is one of `ready`, `awaiting_deposit`, `shortage`, `not_for_sale`, `recorded`,
  `updated`, or `cancelled`. `lines` lists the failing lines for `shortage` and `not_for_sale`:
  `{ orderItemId, wanted, available }`. A shortage is a 200: the call or the receipt was
  recorded, and the order stays `AwaitingConfirmation` (research.md R5).

- **Refusals common to all**:

| Status | Code | When |
|---|---|---|
| 404 | `order_not_found` | unknown, malformed, or another store's id |
| 409 | `order_stale` | `expectedUpdatedAt` differs. The body carries `order: OrderDetail` (research.md R12) |
| 403 | `permission_denied` | the box is missing (table per route) |

## `POST /api/admin/orders/:id/contact-attempts`: record a call

Needs `orders.confirm`. Also needs `orders.deposit` when `deposit` or `disposition` is present,
checked in the service with a denial row (research.md R9).

```json
{
  "expectedUpdatedAt": "2026-12-19T10:00:00.000Z",
  "result": "Confirmed",
  "notes": "اتصلت الساعة ١١",
  "deposit": { "amount": "200.00", "channel": "Vodafone Cash", "reference": null },
  "disposition": null,
  "dispositionNote": null
}
```

| Result | Outcome |
|---|---|
| `NoAnswer`, `WrongNumber` | `recorded` |
| `Confirmed` with `deposit` | `awaiting_deposit` |
| `Confirmed` without `deposit` | `ready`, `shortage`, or `not_for_sale` |
| `Refused` | `cancelled` (E-18). `disposition` is required when the deposit is already `Received` |

| Status | Code | When |
|---|---|---|
| 400 | `invalid_input` | `deposit` with a result other than `Confirmed`. `disposition` with a result other than `Refused`. Field rules in data-model.md § Validation |
| 400 | `invalid_input` (`fields.deposit.amount = 'above_total'`) | amount above the order total |
| 409 | `order_not_awaiting_confirmation` | the order is `Draft`, `Ready` or later, or `Cancelled` |
| 409 | `deposit_already_requested` | `Confirmed` with a `deposit` while one is `AwaitingTransfer` or `Received`. Use the deposit routes |
| 409 | `disposition_required` | `Refused` with a `Received` deposit and no disposition |

A repeated `Confirmed` on a `Ready` order answers 409 `order_not_awaiting_confirmation` and writes
nothing. A `Confirmed` with no deposit on an order whose deposit is already `AwaitingTransfer`
records the attempt and answers `awaiting_deposit`.

## `POST /api/admin/orders/:id/reservation`: reserve again after a shortage

Needs `orders.confirm`. Body: `{ "expectedUpdatedAt" }`.

Outcome: `ready`, `shortage`, or `not_for_sale`.

| Status | Code | When |
|---|---|---|
| 409 | `order_not_awaiting_confirmation` | not `AwaitingConfirmation` |
| 409 | `order_not_confirmed` | no `Confirmed` attempt yet |
| 409 | `deposit_pending` | the deposit is `AwaitingTransfer` |

## `PUT /api/admin/orders/:id/deposit`: request or correct the deposit

Needs `orders.deposit`. Body:

```json
{ "expectedUpdatedAt": "…", "amount": "250.00", "channel": "InstaPay", "reference": "TX-8812" }
```

This requests a deposit when none is requested, and corrects it while `AwaitingTransfer`. The
outcome is `updated`.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_input` (`fields.amount = 'above_total'`) | amount above the total |
| 409 | `order_not_awaiting_confirmation` | not `AwaitingConfirmation` |
| 409 | `order_not_confirmed` | no `Confirmed` attempt yet (spec US3 scenario 8) |
| 409 | `deposit_already_received` | the deposit is `Received` |

## `POST /api/admin/orders/:id/deposit/withdraw`: drop the request

Needs `orders.deposit`. Body: `{ "expectedUpdatedAt" }`.

The deposit becomes `NotRequested`, then the lines are reserved. Outcome: `ready`, `shortage`, or
`not_for_sale`.

| Status | Code | When |
|---|---|---|
| 409 | `order_not_awaiting_confirmation` | not `AwaitingConfirmation` |
| 409 | `deposit_not_awaiting_transfer` | nothing requested, or already `Received` |

## `POST /api/admin/orders/:id/deposit/receive`: the money arrived

Needs `orders.deposit`. Body: `{ "expectedUpdatedAt" }`.

The deposit becomes `Received` with the member and the time, `balance_due` becomes total minus
deposit, and the lines are reserved. Outcome: `ready`, `shortage`, or `not_for_sale`. The receipt
is kept on a shortage.

| Status | Code | When |
|---|---|---|
| 409 | `order_not_awaiting_confirmation` | not `AwaitingConfirmation` |
| 409 | `deposit_not_awaiting_transfer` | nothing requested, or already `Received` |

## `POST /api/admin/orders/:id/cancel`: cancel before handover

Needs `orders.cancel`. Also needs `orders.deposit` when the deposit is `Received`, because the
disposition is required then (research.md R9). Body:

```json
{
  "expectedUpdatedAt": "…",
  "reason": "العميل غيّر رأيه",
  "disposition": "ReturnedManually",
  "dispositionNote": "حوّلنا له على فودافون كاش"
}
```

The outcome is `cancelled`.

| Status | Code | When |
|---|---|---|
| 409 | `order_already_cancelled` | already `Cancelled` |
| 409 | `order_handed_over` | `OutForDelivery` or `Delivered`, a `Shipped` line, or any shipment (week 10) |
| 409 | `disposition_required` | the deposit is `Received` and `disposition` is missing |
| 409 | `disposition_not_allowed` | a `disposition` while the deposit is not `Received` |

## `GET /api/admin/orders/:id` (changed)

`OrderDetail` gains `deposit` (full), `contact`, `lines[].available`, `hasShipment`, and the new
timeline events (shared.md). Nothing is removed.

## `PATCH /api/admin/orders/:id` (changed, week 6)

| Status | Code | When |
|---|---|---|
| 409 | `deposit_above_total` | the edit would lower the total below a requested or received deposit (research.md R13) |

`balance_due` after an edit is total minus a received deposit.
