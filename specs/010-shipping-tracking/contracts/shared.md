# Shared Contract: `@orderflow/shared` Changes

## `shipments.ts` (new)

```ts
export const handOverSchema = z.object({
  courier: requiredText(1, 80),
  trackingNumber: optionalText(80),
  lines: z.array(z.object({ orderItemId: z.uuid(), quantity: z.number().int().positive() })).min(1).max(100),
  customerAgreementNote: optionalText(300),
  expectedUpdatedAt: z.iso.datetime().optional(),
});

export const shipmentStatusUpdateSchema = z.object({
  status: z.enum(['Delivered', 'Failed']),
  expectedUpdatedAt: z.iso.datetime().optional(),
});

export interface CourierRecord {
  recipientName: string;
  phone: string;               // +20 E.164
  governorate: string;
  area: string;
  street: string;
  landmark: string | null;
}

export interface ShipmentLineView {
  orderItemId: string;
  productName: string; size: string | null; color: string | null; sku: string;
  quantity: number;
}

export interface ShipmentView {
  id: string;
  status: ShipmentStatus;
  courier: string;
  trackingNumber: string | null;
  handedOverBy: { email: string };
  handedOverAt: string;
  statusUpdatedBy: { email: string } | null;
  statusUpdatedAt: string | null;
  customerAgreement: { by: { email: string }; at: string; note: string } | null;
  cancellationRequested: boolean;
  recipient: CourierRecord;
  lines: ShipmentLineView[];
}

export interface ShippingLineView extends ShipmentLineView {
  lineStatus: LineStatus;
  reviewed: boolean;
  packed: boolean;
  /** Packed, Open: may go on a shipment now. */
  shippable: boolean;
  /** A week-9 partial-shipment agreement on this line's case, to pre-fill the note. */
  partialAgreementNote: string | null;
}

export interface ShippingView {
  orderId: string; orderNumber: string; orderStatus: OrderStatus; badge: StaffBadge; updatedAt: string;
  lines: ShippingLineView[];
  shipments: ShipmentView[];
}

export type ShipmentOutcome = 'handed_over' | 'delivered' | 'failed';
export interface ShipmentActionResult { outcome: ShipmentOutcome; shipmentId: string; shipping: ShippingView }

/** Shipping-page helpers: the screen hides what the database would refuse. */
export function agreementNeeded(lines: readonly ShippingLineView[], chosen: ReadonlySet<string>): boolean;
export function shipmentStatusActions(status: ShipmentStatus): readonly ('Delivered' | 'Failed')[];
```

## `tracking.ts` (new)

```ts
/** Shape only: the phone is normalised in the service so a bad phone is the same 404. */
export const trackingLookupSchema = z.object({
  orderNumber: z.string().trim().min(1).max(40).transform((s) => s.replace(/\s+/g, '').toUpperCase()),
  phone: z.string().trim().min(1).max(40),
});

export interface TrackingLineView {
  productName: string; size: string | null; color: string | null;
  quantity: number; unitPrice: string;
}

export interface TrackingView {
  orderNumber: string;
  createdAt: string;
  label: CustomerLabel;
  governorate: string | null;
  maskedPhone: string;
  total: string;
  deposit: string | null;       // amount when requested
  balanceDue: string;
  preparing: TrackingLineView[];                         // Open or Held, no status
  shipments: { courier: string; trackingNumber: string | null; lines: TrackingLineView[] }[];
}
```

## `phone.ts`

`maskPhone('+201012345678') === '+20 10•• ••• 678'`: country code, the first two national digits,
the last three.

## `orders.ts`

- `OrderDetail.shipments: ShipmentView[]` (was `{ id, status, createdAt }[]`).
- `OrderLineView.cancellable: boolean` (`Open` or `Held` on a `Ready` or `InFulfillment` order).
- `cancelLineSchema = z.object({ reason: requiredText(1, 200), disposition:
  z.enum(DEPOSIT_DISPOSITIONS).nullable().default(null), dispositionNote: optionalText(200) })`.
- `TimelineEvent` gains `'handed_over' | 'line_shipped' | 'shipment_delivered' |
  'shipment_failed' | 'cancellation_requested'`. A line cancellation stays `status_changed`
  (to `Cancelled`), as weeks 7 and 9 show it.
- `OrderActionOutcome` gains `'line_cancelled' | 'order_cancelled'` (the answers of
  `POST /admin/orders/:id/lines/:lineId/cancel`).
- `OrderDetail.hasDeliveredShipment: boolean`.
- `InProgressOrderRow.toShip: number` (`fulfillment.ts`).

## `status/actions.ts`

- `CANCELLABLE` gains `OutForDelivery`; the `!hasShipment` condition becomes
  `!hasDeliveredShipment` (`OrderActionState.hasShipment` → `hasDeliveredShipment`).
- `lineCancellable(orderStatus, lineStatus)`.

## `status/display.ts`

Unchanged: `staffBadge` and `customerLabel` already cover every week-10 state (week 1, E-09).
