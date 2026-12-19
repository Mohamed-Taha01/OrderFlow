import type { PermissionKey } from '../permissions';
import type { DepositStatus, OrderStatus } from './values';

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
  hasShipment: boolean;
}

/** Before courier handover; week 10 widens cancellation past it. */
const CANCELLABLE: readonly OrderStatus[] = ['Draft', 'AwaitingConfirmation', 'Ready', 'InFulfillment'];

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
    !state.hasShipment &&
    has('orders.cancel') &&
    (state.depositStatus !== 'Received' || has('orders.deposit'))
  ) {
    actions.add('cancel');
  }
  return actions;
}
