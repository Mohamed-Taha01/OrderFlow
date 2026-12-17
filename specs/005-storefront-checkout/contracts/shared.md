# Shared Contract: `@orderflow/shared`

What the storefront and the API both use this week. The API decides every value, and the browser
only validates input early and renders the result.

## `governorates.ts` (new)

```ts
export interface Governorate { key: string; ar: string; en: string }
export const EGYPT_GOVERNORATES: readonly Governorate[] // 27 entries, key = English name
export const governorateSchema: z.ZodType<string>       // one of the keys; message 'invalid_governorate'
export function governorateName(key: string, locale: 'ar' | 'en'): string | null
```

## `checkout.ts` (new)

```ts
export const CART_MAX_LINES = 20
export const LINE_MAX_QUANTITY = 10

export const cartLineSchema                   // { variantId: uuid, quantity: int 1..10 }
export const cartQuoteRequestSchema           // { lines: cartLineSchema[] 1..20, no duplicate variantId }

export const checkoutCustomerSchema           // fullName 2..100, phone egyptianPhoneSchema,
                                              // governorate governorateSchema, area 1..200,
                                              // street 1..200, landmark 0..200 → string | null
export const checkoutSchema                   // { checkoutKey: uuid,
                                              //   lines: (cartLineSchema & { unitPrice: money })[] 1..20,
                                              //   shippingFee: money,
                                              //   customer: checkoutCustomerSchema,
                                              //   notes: 0..500 → string | null }
export type CheckoutInput = z.input<typeof checkoutSchema>
export type Checkout = z.output<typeof checkoutSchema>

export type CartLineProblem = 'unavailable' | 'sold_out' | 'not_enough'
export interface CartQuoteLine {
  variantId: string
  productId: string | null
  name: string | null
  size: string | null
  color: string | null
  imageUrl: string | null
  quantity: number
  unitPrice: string | null
  lineTotal: string | null
  stock: StorefrontStock | null     // from storefront.ts
  problem: CartLineProblem | null
}
export interface CartQuote {
  lines: CartQuoteLine[]
  subtotal: string
  shippingFee: string
  total: string
  ready: boolean
}

export type CartChangeReason = CartLineProblem | 'price_changed' | 'fee_changed'
export interface CartChangedBody { code: 'cart_changed'; message: string; reasons: CartChangeReason[]; quote: CartQuote }

export interface OrderConfirmationLine {
  name: string; size: string | null; color: string | null
  quantity: number; unitPrice: string; lineTotal: string
}
export interface OrderConfirmation {
  orderNumber: string
  createdAt: string
  lines: OrderConfirmationLine[]
  subtotal: string
  shippingFee: string
  total: string
  paymentMethod: 'Cod'
}
```

The text rules, applied the same way on both sides:

- Every text field is trimmed.
- A required field that is empty after trimming gives `required`.
- An optional field that is empty becomes `null`.
- Lengths are counted after trimming.
- Error messages are codes (`required`, `too_short`, `too_long`, `invalid_phone`, …). The
  storefront translates them in `messages.ts`, as the admin forms do.

## `phone.ts` (changed)

`normalizeEgyptianPhone` maps `٠`–`٩` and `۰`–`۹` to `0`–`9` before its existing steps
(research.md R10). Nothing else changes, and every week-2 test still passes.

## `scrub.ts` (changed)

`SENSITIVE_KEY` adds `notes`. `customer` is already redacted as a whole key (research.md R12).

## `index.ts`

Adds `export * from './governorates'` and `export * from './checkout'`.
