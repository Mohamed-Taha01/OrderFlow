# HTTP API: Cart and Checkout

Two new routes under `/api/public/stores/:slug`. Both carry no session, and a session cookie, if
one is sent, changes nothing. Errors use the week-2 shape `{ code, message, fields? }`. The
week-4 rules for every storefront route still apply (`specs/004-storefront`
contracts/http-api.md):

- **The slug**: malformed, unknown, or `Disabled` gives **404 `store_not_found`**.
- **Isolation**: every read and write runs in `withTenant(store.id)`.
- **What a body may carry**: no physical or reserved quantity, no SKU, no status, no store id,
  and no customer id. A stock number appears only at or below the low-stock threshold.

Both routes are `POST`. The storefront calls them from its own origin, so they pass the week-2
origin check (`enableCsrfProtection`).

Both answer with `Cache-Control: no-store`.

## `POST /api/public/stores/:slug/cart`: the quote

Prices a cart. It writes nothing (research.md R3, R4). The `public` throttler allows 300 a minute
per IP.

Request body, `cartQuoteRequestSchema` (contracts/shared.md):

```json
{ "lines": [{ "variantId": "…uuid", "quantity": 2 }] }
```

- **400 `invalid_input`**: no lines, more than 20 lines, a duplicate variant, a quantity outside
  1–10, or an id that is not a uuid.

**200 `CartQuote`**:

```json
{
  "lines": [
    {
      "variantId": "…uuid",
      "productId": "…uuid",
      "name": "قميص كتان",
      "size": "M",
      "color": "أسود",
      "imageUrl": "/files/…",
      "quantity": 2,
      "unitPrice": "450.00",
      "lineTotal": "900.00",
      "stock": { "state": "in_stock" },
      "problem": null
    },
    {
      "variantId": "…uuid",
      "productId": null,
      "name": null,
      "size": null,
      "color": null,
      "imageUrl": null,
      "quantity": 1,
      "unitPrice": null,
      "lineTotal": null,
      "stock": null,
      "problem": "unavailable"
    }
  ],
  "subtotal": "900.00",
  "shippingFee": "50.00",
  "total": "950.00",
  "ready": false
}
```

The rules for each line:

| `problem` | When | Fields |
|---|---|---|
| `null` | for sale, and `quantity ≤ available` | all set |
| `unavailable` | unknown id, another store's variant, an archived variant or product | only `variantId`, `quantity`, `problem` |
| `sold_out` | for sale, `available = 0` | all set, `stock.state = sold_out`, `lineTotal` null |
| `not_enough` | for sale, `0 < available < quantity` | all set, `lineTotal` null. `stock.left` only when the state is `low` |

The totals:

- `subtotal` is the sum of `lineTotal` over the lines with no problem.
- `shippingFee` is the store's flat fee.
- `total` is `subtotal + shippingFee`.
- `ready` is true when every line has `problem: null`.
- Amounts are two-decimal strings, summed in piastres.

## `POST /api/public/stores/:slug/orders`: send the order

Creates a storefront order (research.md R2, R5–R8). The `checkout` throttler allows 30 per 10
minutes per IP.

Request body, `checkoutSchema` (contracts/shared.md):

```json
{
  "checkoutKey": "…uuid",
  "lines": [{ "variantId": "…uuid", "quantity": 2, "unitPrice": "450.00" }],
  "shippingFee": "50.00",
  "customer": {
    "fullName": "منى أحمد",
    "phone": "01012345678",
    "governorate": "Cairo",
    "area": "مدينة نصر",
    "street": "١٢ شارع مكرم عبيد",
    "landmark": "بجوار البنك"
  },
  "notes": "الاتصال بعد الخامسة"
}
```

Any other key, such as `total`, `status`, `source`, `storeId`, or `price`, is stripped by the
schema and never read (FR-015, US3-7).

### Answers

**201 `OrderConfirmation`**: the order was created.

**200 `OrderConfirmation`**: this `checkoutKey` already made an order in this store. The answer is
that order's confirmation, the same body as its 201 (R6).

```json
{
  "orderNumber": "RUNX-2612-0042",
  "createdAt": "2026-12-17T13:05:00.000Z",
  "lines": [
    {
      "name": "قميص كتان",
      "size": "M",
      "color": "أسود",
      "quantity": 2,
      "unitPrice": "450.00",
      "lineTotal": "900.00"
    }
  ],
  "subtotal": "900.00",
  "shippingFee": "50.00",
  "total": "950.00",
  "paymentMethod": "Cod"
}
```

The confirmation carries no name, phone, address, or id (FR-031).

### Refusals

Every refusal writes nothing: no customer, order, line, or history row, and no counter increment.

| Status | `code` | When | Body beyond `code` and `message` |
|---|---|---|---|
| 400 | `invalid_input` | the schema fails | `fields`, e.g. `{ "customer.phone": "invalid_phone", "customer.street": "required" }` |
| 404 | `store_not_found` | the slug | none |
| 409 | `cart_changed` | any line `problem`, a unit price or the fee different from the expected one | `reasons: ("unavailable" \| "sold_out" \| "not_enough" \| "price_changed" \| "fee_changed")[]` and `quote: CartQuote` |
| 429 | `too_many_orders` | 3 storefront orders in the last hour from this phone in this store (R7) | none |
| 429 | `too_many_requests` | the `checkout` throttler: 30 per 10 minutes per IP | `Retry-After` header |

The 400 field codes are:

- `required`;
- `too_short`;
- `too_long`;
- `invalid_phone`;
- `invalid_governorate`;
- `duplicate_line`;
- `too_many_lines`;
- `invalid_quantity`.

Another store's variant is refused with 409 `cart_changed`, its line marked `unavailable`. This is
the same answer as for an unknown id (FR-029, FR-035).
