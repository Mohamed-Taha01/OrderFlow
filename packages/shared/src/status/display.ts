import type {
  DepositStatus,
  LineStatus,
  OrderStatus,
  ShipmentStatus,
} from './values';

/**
 * Derived displays, never stored. Both return keys; the Arabic and English
 * text lives in each frontend feature's messages.ts.
 */

export interface OrderStatusSnapshot {
  orderStatus: OrderStatus;
  depositStatus: DepositStatus;
  lineStatuses: readonly LineStatus[];
  shipmentStatuses: readonly ShipmentStatus[];
}

export type StaffBadge =
  | 'cancelled'
  | 'delivered'
  | 'on_hold'
  | 'delivery_failed'
  | 'partially_shipped'
  | 'out_for_delivery'
  | 'in_fulfillment'
  | 'ready'
  | 'awaiting_deposit'
  | 'awaiting_confirmation'
  | 'draft';

export type CustomerLabel =
  | 'cancelled'
  | 'delivered'
  | 'awaiting_deposit'
  | 'pending_confirmation'
  | 'confirmed'
  | 'partially_shipped'
  | 'preparing'
  | 'shipped';

const isBeforeReady = (status: OrderStatus) =>
  status === 'Draft' || status === 'AwaitingConfirmation';

/** The employee badge: the first matching row of plan.md §6.5. */
export function staffBadge(s: OrderStatusSnapshot): StaffBadge {
  const lines = s.lineStatuses;
  if (s.orderStatus === 'Cancelled') return 'cancelled';
  if (s.orderStatus === 'Delivered') return 'delivered';
  if (lines.includes('Held')) return 'on_hold';
  if (s.shipmentStatuses.includes('Failed')) return 'delivery_failed';
  if (lines.includes('Shipped') && lines.includes('Open'))
    return 'partially_shipped';
  if (s.orderStatus === 'OutForDelivery') return 'out_for_delivery';
  if (s.orderStatus === 'InFulfillment') return 'in_fulfillment';
  if (s.orderStatus === 'Ready') return 'ready';
  if (
    s.orderStatus === 'AwaitingConfirmation' &&
    s.depositStatus === 'AwaitingTransfer'
  ) {
    return 'awaiting_deposit';
  }
  if (s.orderStatus === 'AwaitingConfirmation') return 'awaiting_confirmation';
  return 'draft';
}

/** The tracking-page label: plan.md §6.6, partial shipment ahead of preparing. */
export function customerLabel(s: OrderStatusSnapshot): CustomerLabel {
  const lines = s.lineStatuses;
  if (s.orderStatus === 'Cancelled') return 'cancelled';
  if (s.orderStatus === 'Delivered') return 'delivered';
  if (isBeforeReady(s.orderStatus)) {
    return s.depositStatus === 'AwaitingTransfer'
      ? 'awaiting_deposit'
      : 'pending_confirmation';
  }
  if (s.orderStatus === 'Ready') return 'confirmed';
  if (
    lines.includes('Shipped') &&
    (lines.includes('Open') || lines.includes('Held'))
  ) {
    return 'partially_shipped';
  }
  if (s.orderStatus === 'InFulfillment') return 'preparing';
  return 'shipped';
}
