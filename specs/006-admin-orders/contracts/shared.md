# Shared Contract: `@orderflow/shared`

What the API and the admin both import (frontend AGENTS.md: never redeclared). Messages are codes
the admin translates in `features/admin/orders/messages.ts`.

## `orders.ts` (new)

```ts
export const MANUAL_ORDER_MAX_LINES = 50
export const MANUAL_LINE_MAX_QUANTITY = 999

export const MANUAL_SOURCES = ['WhatsApp', 'Instagram', 'Facebook', 'Phone', 'Other'] as const
export type ManualSource = (typeof MANUAL_SOURCES)[number]

export const MISSING_FIELDS = ['full_name', 'phone', 'governorate', 'area', 'street', 'lines'] as const
export type MissingField = (typeof MISSING_FIELDS)[number]

// Every field nullable; validated only when present (research.md R3).
export const manualCustomerSchema       // fullName 2–100, phone egyptianPhoneSchema, governorate, area/street 1–200, landmark ≤ 200
export const manualLineSchema           // variantId uuid, quantity 1–999, unitPrice? two-decimal ≥ 0, priceReason? 1–200 (required with unitPrice)
export const orderQuoteRequestSchema    // { lines: manualLineSchema[] ≤ 50 }
export const createManualOrderSchema    // { creationKey, source: ManualSource, customer, notes ≤ 500, lines }
export const editOrderSchema            // { expectedUpdatedAt, customer, notes, lines: (manualLineSchema & { id? })[] }
export const orderListQuerySchema       // { q?, status?: OrderStatus[], source?: OrderSource[], from?, to?, page }

export function missingFields(order: {
  customer: Partial<Record<'fullName' | 'phone' | 'governorate' | 'area' | 'street', string | null>>
  activeLineCount: number
}): MissingField[]
```

Rules held by the schemas: `source` is never `Storefront`; a `unitPrice` needs `priceReason`; two
lines with the same `variantId` and the same price (or both without one) are `duplicate_line`.

### Answers

```ts
export interface OrderRow {
  id: string; orderNumber: string; createdAt: string
  customerName: string | null; customerPhone: string | null
  source: OrderSource; orderStatus: OrderStatus; badge: StaffBadge
  activeLineCount: number; total: string
}

export interface OrderLineView {
  id: string; variantId: string; imageUrl: string | null
  productName: string; sku: string; size: string | null; color: string | null
  quantity: number; catalogUnitPrice: string; unitPrice: string; priceReason: string | null
  lineTotal: string; lineStatus: LineStatus; forSale: boolean
}

export type TimelineEvent =
  | 'created' | 'status_changed' | 'customer_edited' | 'address_edited' | 'notes_edited'
  | 'line_added' | 'line_removed' | 'line_quantity_changed' | 'line_price_changed'

export interface TimelineEntry {
  at: string
  actor: { kind: 'member'; email: string } | { kind: 'customer' }
  event: TimelineEvent
  lineId: string | null
  from: string | null; to: string | null; reason: string | null
}

export interface OrderDetail {
  id: string; orderNumber: string; source: OrderSource
  orderStatus: OrderStatus; badge: StaffBadge; missingFields: MissingField[]
  createdAt: string; updatedAt: string; createdBy: { email: string } | null
  customer: { fullName: string | null; phone: string | null; governorate: string | null
              area: string | null; street: string | null; landmark: string | null }
  notes: string | null
  lines: OrderLineView[]
  subtotal: string; shippingFee: string; total: string; balanceDue: string
  deposit: { status: DepositStatus; amount: string | null }
  collection: { status: CollectionStatus }
  shipments: { id: string; status: ShipmentStatus; createdAt: string }[]
  timeline: TimelineEntry[]
  editable: boolean            // Draft or AwaitingConfirmation
}

export interface ManualOrderQuote {
  lines: { variantId: string; quantity: number; catalogUnitPrice: string | null
           unitPrice: string | null; lineTotal: string | null; available: number | null
           problem: 'not_for_sale' | null }[]
  subtotal: string; shippingFee: string; total: string
}

export type CustomerLookup = { found: false } | { found: true; fullName: string; orderCount: number }
```

## `catalog.ts` (changed)

`VariantPick` gains `unitPrice: string` and `available: number`. The variant search query gains
`forSale?: boolean`.

## `scrub.ts` (changed)

`SENSITIVE_KEY` adds `customerphone`.

## `index.ts`

Exports `orders.ts`.
