# Contract: `@orderflow/shared` Status Module

The public exports added to `packages/shared/src/index.ts`. The backend and the frontend
import these, and never redeclare them (apps/frontend/AGENTS.md).

## Value sets

For each set in [data-model.md § Enums](../data-model.md#enums) that the apps need:

```ts
export const ORDER_STATUSES = ['Draft', 'AwaitingConfirmation', /* ... */] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const orderStatusSchema: z.ZodEnum<...>;
```

Exported sets: `ORDER_STATUSES`, `LINE_STATUSES`, `SHIPMENT_STATUSES`, `DEPOSIT_STATUSES`,
`DEPOSIT_DISPOSITIONS`, `COLLECTION_STATUSES`, `RESERVATION_STATUSES`, `ORDER_SOURCES`,
`PAYMENT_METHODS`, `CONTACT_RESULTS`, `STOCK_MOVEMENT_TYPES`, `MEMBERSHIP_STATUSES`,
`HISTORY_SUBJECTS`. Each has a type and a Zod schema with the matching names.

**Guarantee**: each list equals the values of the Prisma enum with the same name. A backend
unit test fails if they differ.

## Transitions

```ts
export type StatusKind = 'order' | 'line' | 'shipment';

export function canTransition(kind: 'order', from: OrderStatus, to: OrderStatus): boolean;
export function canTransition(kind: 'line', from: LineStatus, to: LineStatus): boolean;
export function canTransition(kind: 'shipment', from: ShipmentStatus, to: ShipmentStatus): boolean;

export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>>;
export const LINE_TRANSITIONS: Readonly<Record<LineStatus, readonly LineStatus[]>>;
export const SHIPMENT_TRANSITIONS: Readonly<Record<ShipmentStatus, readonly ShipmentStatus[]>>;
```

- The tables are in [data-model.md § State transitions](../data-model.md#state-transitions-shared-rule-table).
- `canTransition` returns `false` when `from === to`.
- These functions do not check guards that need data, such as "a deposit was received" or
  "every line is reserved". The operation that changes the status checks those.

## Derived displays

```ts
export interface OrderStatusSnapshot {
  orderStatus: OrderStatus;
  depositStatus: DepositStatus;
  lineStatuses: readonly LineStatus[];
  shipmentStatuses: readonly ShipmentStatus[];
}

export type StaffBadge =
  | 'cancelled' | 'delivered' | 'on_hold' | 'delivery_failed' | 'partially_shipped'
  | 'out_for_delivery' | 'in_fulfillment' | 'ready' | 'awaiting_deposit'
  | 'awaiting_confirmation' | 'draft';

export type CustomerLabel =
  | 'cancelled' | 'delivered' | 'awaiting_deposit' | 'pending_confirmation'
  | 'confirmed' | 'partially_shipped' | 'preparing' | 'shipped';

export function staffBadge(snapshot: OrderStatusSnapshot): StaffBadge;
export function customerLabel(snapshot: OrderStatusSnapshot): CustomerLabel;
```

The functions are pure and total: every snapshot returns exactly one key. The precedence is in
[data-model.md § Derived displays](../data-model.md#derived-displays-shared-never-stored).
They return keys, and the text is in the frontend's `messages.ts`.
