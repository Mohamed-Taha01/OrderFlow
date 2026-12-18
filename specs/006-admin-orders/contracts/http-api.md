# HTTP API: Admin Orders

New routes under `/api/admin`. Every route needs a signed-in, active member (`ActiveMemberGuard`);
the store comes from `@Member()`, never from the path, query, or body. Errors use the week-2 shape
`{ code, message, fields? }`. Shared types are in [shared.md](./shared.md).

Common rules:

- **Isolation**: every read and write runs in `withTenant(member.storeId)`. An id that is not a
  uuid, an unknown id, and another store's id all answer **404 `order_not_found`** (or
  `variant_not_found`).
- **Permissions**: a route with a permission box refuses without it with **403
  `permission_denied`** and writes one `permission_denials` row (week 2).
- **Validation**: a body or query that fails its schema answers **400 `invalid_input`** with
  `fields` keyed by path (`customer.phone`, `lines.1.priceReason`).
- **Cache**: every answer carries `Cache-Control: no-store`.

## `GET /api/admin/orders`: the register

Active member. Query, `orderListQuerySchema`:

| Param | Meaning |
|---|---|
| `q` | order number part, a phone in any accepted form, or a SKU part (research.md R11) |
| `status` | repeatable `OrderStatus` |
| `source` | repeatable `OrderSource` |
| `from`, `to` | `YYYY-MM-DD`, inclusive, in the store's timezone |
| `page` | from 1; 25 a page |

**200 `Page<OrderRow>`**, newest first.

```json
{
  "items": [{
    "id": "…uuid", "orderNumber": "RUNX-2612-0042", "createdAt": "2026-12-18T09:12:00.000Z",
    "customerName": "منى علي", "customerPhone": "+201012345678",
    "source": "WhatsApp", "orderStatus": "Draft", "badge": "draft",
    "activeLineCount": 2, "total": "1250.00"
  }],
  "page": 1, "pageSize": 25, "total": 1
}
```

`customerName` and `customerPhone` are null on a draft that has none.

## `GET /api/admin/orders/:id`: the detail

Active member. **200 `OrderDetail`** (shared.md). **404 `order_not_found`**.

## `POST /api/admin/orders/quote`: the totals preview

`orders.create_manual`. Writes nothing. Body `orderQuoteRequestSchema`:

```json
{ "lines": [
  { "variantId": "…", "quantity": 2 },
  { "variantId": "…", "quantity": 1, "unitPrice": "300.00", "priceReason": "عميلة دائمة" }
] }
```

**200 `ManualOrderQuote`**: per line `catalogUnitPrice`, `unitPrice`, `lineTotal`, `available`,
and `problem` (`not_for_sale` or null); then `subtotal`, `shippingFee`, `total`. A line that is not
for sale is priced null and does not count.

## `POST /api/admin/orders`: create a manual order

`orders.create_manual`. Body `createManualOrderSchema`:

```json
{
  "creationKey": "…uuid",
  "source": "WhatsApp",
  "customer": {
    "fullName": "منى علي", "phone": "01012345678",
    "governorate": "cairo", "area": "مدينة نصر", "street": "شارع عباس العقاد", "landmark": null
  },
  "notes": null,
  "lines": [{ "variantId": "…", "quantity": 2 }]
}
```

Every `customer` field may be null or absent; `lines` may be empty. `source` is required and is not
`Storefront`.

**201 `OrderDetail`**: status `AwaitingConfirmation`, or `Draft` with `missingFields`.
**200 `OrderDetail`** when `creationKey` already made an order (replay).

Refusals:

- **400 `invalid_input`**: a present field is invalid, `source` is missing or `Storefront`, more
  than 50 lines, a quantity outside 1–999, a manual price without a reason, a duplicate variant at
  the same price.
- **404 `variant_not_found`** with `fields["lines.N.variantId"]`: a line names a variant that is
  not for sale, unknown, or of another store.

## `PATCH /api/admin/orders/:id`: correct an order before confirmation

`orders.create_manual`. Body `editOrderSchema`: the whole editable document, as the form holds it.

```json
{
  "expectedUpdatedAt": "2026-12-18T09:12:00.000Z",
  "customer": { "fullName": "…", "phone": "…", "governorate": "…", "area": "…", "street": "…", "landmark": null },
  "notes": null,
  "lines": [
    { "id": "…existing line", "variantId": "…", "quantity": 1 },
    { "variantId": "…new", "quantity": 1, "unitPrice": "300.00", "priceReason": "…" }
  ]
}
```

- A line with `id` updates that line (quantity, manual price). Its `variantId` must equal the
  stored one; changing the variant is removing a line and adding another.
- A line without `id` is added.
- An active line of the order absent from `lines` is removed (`Cancelled`).
- Source, number, and cancelled lines cannot be changed.

**200 `OrderDetail`**. A completed draft comes back `AwaitingConfirmation`.

Refusals (nothing is written):

| Status | Code | When |
|---|---|---|
| 400 | `invalid_input` | as for create; or a line `id` with a different `variantId` |
| 404 | `order_not_found` | unknown or another store's order |
| 404 | `line_not_found` | a line `id` not active on this order |
| 404 | `variant_not_found` | an added line not for sale |
| 409 | `order_locked` | the order is not `Draft` or `AwaitingConfirmation` (also raised by the triggers) |
| 409 | `order_stale` | `expectedUpdatedAt` differs; body carries `order: OrderDetail` |
| 409 | `order_incomplete` | an `AwaitingConfirmation` order would miss a field; `fields` lists them |
| 409 | `last_line` | removing the last active line of an `AwaitingConfirmation` order |

## `GET /api/admin/customers/lookup?phone=…`

`customers.read`. The phone is normalized by the shared rule.

- **200** `{ "found": false }` or `{ "found": true, "fullName": "منى علي", "orderCount": 3 }`.
- **400 `invalid_input`**: the phone does not normalize.

No customer id or other customer data is returned.

## `GET /api/admin/variants?q=…&forSale=true` (changed)

Week 3's picker. `forSale=true` returns only published variants of published products. Each
`VariantPick` gains `unitPrice` (catalog price) and `available` (physical − reserved).
