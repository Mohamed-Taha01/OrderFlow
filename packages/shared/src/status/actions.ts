import type { PermissionKey } from '../permissions';
import type { DepositStatus, LineStatus, OrderStatus } from './values';

/**
 * The actions the order detail offers (specs/007-order-confirmation
 * research.md R11, contracts/shared.md § status/actions.ts). The database
 * functions stay the authority: a hidden action asked directly is refused
 * there or by the permission guard.
 */

export type OrderAction =
  | 'recordAttempt'
  | 'retryReservation'
  | 'requestDeposit'
  | 'correctDeposit'
  | 'withdrawDeposit'
  | 'receiveDeposit'
  | 'cancel';

export interface OrderActionState {
  orderStatus: OrderStatus;
  depositStatus: DepositStatus;
  /** A `Confirmed` call exists. */
  confirmed: boolean;
  /** A shipment of the order is `Delivered`: the whole order can no longer be cancelled (E-21). */
  hasDeliveredShipment: boolean;
}

/** Until delivery (§8); refused once any shipment is delivered (E-21). */
const CANCELLABLE: readonly OrderStatus[] = [
  'Draft',
  'AwaitingConfirmation',
  'Ready',
  'InFulfillment',
  'OutForDelivery',
];

export function orderActions(
  state: OrderActionState,
  permissions: readonly PermissionKey[],
): ReadonlySet<OrderAction> {
  const has = (key: PermissionKey) => permissions.includes(key);
  const actions = new Set<OrderAction>();
  const waiting = state.orderStatus === 'AwaitingConfirmation';
  const awaitingTransfer = state.depositStatus === 'AwaitingTransfer';

  if (waiting && has('orders.confirm')) {
    actions.add('recordAttempt');
    if (state.confirmed && !awaitingTransfer) actions.add('retryReservation');
  }
  if (waiting && has('orders.deposit')) {
    if (state.confirmed && state.depositStatus === 'NotRequested') actions.add('requestDeposit');
    if (awaitingTransfer) {
      actions.add('correctDeposit');
      actions.add('withdrawDeposit');
      actions.add('receiveDeposit');
    }
  }
  if (
    CANCELLABLE.includes(state.orderStatus) &&
    !state.hasDeliveredShipment &&
    has('orders.cancel') &&
    (state.depositStatus !== 'Received' || has('orders.deposit'))
  ) {
    actions.add('cancel');
  }
  return actions;
}

/**
 * Whether one unshipped line may be cancelled on its own under
 * `orders.cancel` (specs/010-shipping-tracking research.md R9). Before
 * `Ready`, a line is removed through the order edit instead.
 */
export function lineCancellable(orderStatus: OrderStatus, lineStatus: LineStatus): boolean {
  return (
    (orderStatus === 'Ready' || orderStatus === 'InFulfillment') &&
    (lineStatus === 'Open' || lineStatus === 'Held')
  );
}
