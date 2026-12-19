# Shared Contract: `@orderflow/shared` Additions

## `fulfillment.ts`

```ts
export const recordPickSchema = z.object({
  pickedQuantity: z.number().int().min(0).max(MANUAL_LINE_MAX_QUANTITY), // message 'invalid'
  reason: optionalText(200),
});

export interface ReadyOrderRow {
  id: string;
  orderNumber: string;
  customerName: string | null;
  activeLineCount: number;
  pieceCount: number;
  depositStatus: DepositStatus;
  readyAt: string;
}

export interface PickingView {
  status: PickingStatus;          // 'Picked' | 'Short'
  expectedQuantity: number;
  pickedQuantity: number;
  by: { email: string };
  at: string;
}

export interface DiscrepancyView {
  expectedQuantity: number;
  actualQuantity: number;
  reason: string;
  reportedBy: { email: string };
  reportedAt: string;
}

export interface PreparationLineView {
  orderItemId: string;
  latestPick: PickingView | null;
  picked: boolean;                // a Picked record exists
  openDiscrepancy: DiscrepancyView | null;
}

export interface PreparationView {
  order: OrderDetail;
  lines: PreparationLineView[];
}

export type PreparationOutcome = 'started' | 'taken_over' | 'picked' | 'held';

export interface PreparationActionResult {
  outcome: PreparationOutcome;
  preparation: PreparationView;
}
```

`PICKING_STATUSES = ['Picked', 'Short']` joins `status/values.ts` if it is not already there,
with the Prisma-parity test.

## `status/preparation.ts`

```ts
export type PreparationAction = 'start' | 'takeOver' | 'pick';

export function preparationActions(
  state: { orderStatus: OrderStatus; preparerId: string | null },
  me: string,
  permissions: readonly PermissionKey[],
): ReadonlySet<PreparationAction>;

export function linePickable(line: { lineStatus: LineStatus; picked: boolean }): boolean;
```

Rules in research.md R11. `OrderDetail.preparation` therefore carries the preparer's user id
too: `{ by: { id, email }, since }`.

## `orders.ts`

- `OrderDetail.preparation: { by: { id: string; email: string }; since: string } | null`.
- `TimelineEvent` gains `'preparation_taken_over' | 'line_picked' | 'line_short' | 'line_held'`.
