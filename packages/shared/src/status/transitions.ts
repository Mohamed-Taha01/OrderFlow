import type { LineStatus, OrderStatus, ShipmentStatus } from './values';

/**
 * Allowed status moves (plan.md §6.1–6.3 and §8). A pair not listed is
 * refused, and so is moving to the same status. Guards that need data, such
 * as "a requested deposit was received", are checked by the operation.
 */

export type StatusKind = 'order' | 'line' | 'shipment';

export const ORDER_TRANSITIONS: Readonly<
  Record<OrderStatus, readonly OrderStatus[]>
> = {
  Draft: ['AwaitingConfirmation', 'Cancelled'],
  AwaitingConfirmation: ['Ready', 'Cancelled'],
  Ready: ['InFulfillment', 'Cancelled'],
  InFulfillment: ['OutForDelivery', 'Cancelled'],
  OutForDelivery: ['Delivered', 'Cancelled'],
  Delivered: [],
  Cancelled: [],
};

export const LINE_TRANSITIONS: Readonly<
  Record<LineStatus, readonly LineStatus[]>
> = {
  Open: ['Held', 'Shipped', 'Cancelled'],
  Held: ['Open', 'Cancelled'],
  Shipped: [],
  Cancelled: [],
};

export const SHIPMENT_TRANSITIONS: Readonly<
  Record<ShipmentStatus, readonly ShipmentStatus[]>
> = {
  HandedOver: ['Delivered', 'Failed'],
  Failed: ['Delivered'],
  Delivered: [],
};

export function canTransition(
  kind: 'order',
  from: OrderStatus,
  to: OrderStatus,
): boolean;
export function canTransition(
  kind: 'line',
  from: LineStatus,
  to: LineStatus,
): boolean;
export function canTransition(
  kind: 'shipment',
  from: ShipmentStatus,
  to: ShipmentStatus,
): boolean;
export function canTransition(
  kind: StatusKind,
  from: string,
  to: string,
): boolean {
  const table: Readonly<Record<string, readonly string[]>> =
    kind === 'order'
      ? ORDER_TRANSITIONS
      : kind === 'line'
        ? LINE_TRANSITIONS
        : SHIPMENT_TRANSITIONS;
  return table[from]?.includes(to) ?? false;
}
