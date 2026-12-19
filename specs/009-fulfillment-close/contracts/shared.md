# Shared Contract: `@orderflow/shared` Changes

## `fulfillment.ts`

```ts
export const adjustHeldLineSchema = z.object({
  quantity: z.number().int().refine((q) => q !== 0).min(-STOCK_QUANTITY_MAX).max(STOCK_QUANTITY_MAX), // 'invalid'
  reason: requiredText(1, 200),
});

export const partialShipmentSchema = z.object({ note: requiredText(1, 200) });

export const cancelHeldLineSchema = z.object({
  reason: requiredText(1, 200),
  disposition: z.enum(DEPOSIT_DISPOSITIONS).nullable().default(null),
  dispositionNote: optionalText(200),
});

export interface StockView { physical: number; reserved: number; available: number }

export interface DiscrepancyView {
  status: DiscrepancyStatus;                       // 'Open' | 'Resolved'
  expectedQuantity: number;
  actualQuantity: number;
  reason: string;
  reportedBy: { email: string };
  reportedAt: string;
  resolution: DiscrepancyResolution | null;
  resolvedBy: { email: string } | null;
  resolvedAt: string | null;
  note: string | null;                             // partial-shipment agreement
}

export interface LineProgressView { by: { email: string }; at: string }

export interface PreparationLineView {
  orderItemId: string;
  latestPick: PickingView | null;
  picked: boolean;
  case: DiscrepancyView | null;                    // replaces openDiscrepancy: the open case, else the latest resolved
  review: LineProgressView | null;
  packing: LineProgressView | null;
  stock: StockView | null;                         // only while the case is open
}

export interface PreparationView {
  order: OrderDetail;
  lines: PreparationLineView[];
  reviewerMustDiffer: boolean;
}

export type PreparationOutcome =
  | 'started' | 'taken_over' | 'picked' | 'held'
  | 'reviewed' | 'packed' | 'returned' | 'adjusted' | 'partial_agreed'
  | 'line_cancelled' | 'order_cancelled' | 'case_closed';
```

`requiredText(min, max)` and `optionalText(max)` are the existing helpers in `text.ts`. `DISCREPANCY_STATUSES`
and `DISCREPANCY_RESOLUTIONS` join `status/values.ts` (they are absent today), with the Prisma-parity test.

## `status/preparation.ts`

```ts
export type LineAction = 'pick' | 'review' | 'pack' | 'return' | 'adjust' | 'agreePartial' | 'cancelLine';

export function lineActions(
  order: { orderStatus: OrderStatus; preparerId: string | null },
  line: {
    lineStatus: LineStatus;
    picked: boolean;
    reviewed: boolean;
    packed: boolean;
    caseStatus: DiscrepancyStatus | null;
    otherActiveLines: number;                      // other lines Open or Held
  },
  me: string,
  permissions: readonly PermissionKey[],
  reviewerMustDiffer: boolean,
): ReadonlySet<LineAction>;
```

Rules mirror research.md R3 and R5. `linePickable` is replaced by `lineActions(...).has('pick')`.
`preparationActions` keeps `start` and `takeOver`.

## `orders.ts`

- `OrderLineView` gains `reviewed: boolean`, `packed: boolean`.
- `TimelineEvent` gains `'line_reviewed' | 'line_packed' | 'discrepancy_resolved' | 'stock_adjusted'`.
