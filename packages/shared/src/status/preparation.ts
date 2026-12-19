import type { PermissionKey } from '../permissions';
import type { DepositStatus, DiscrepancyStatus, LineStatus, OrderStatus } from './values';

/**
 * The preparation actions a screen offers (specs/008-ready-list-picking
 * research.md R11). The database functions stay the authority: a hidden
 * action asked directly is refused there or by the permission guard.
 */

export type PreparationAction = 'start' | 'takeOver' | 'pick';

export interface PreparationState {
  orderStatus: OrderStatus;
  /** The current preparer's user id, or null before the first start. */
  preparerId: string | null;
}

export function preparationActions(
  state: PreparationState,
  me: string,
  permissions: readonly PermissionKey[],
): ReadonlySet<PreparationAction> {
  const actions = new Set<PreparationAction>();
  if (!permissions.includes('fulfillment.pick')) return actions;
  if (state.orderStatus === 'Ready') actions.add('start');
  if (state.orderStatus === 'InFulfillment') {
    actions.add(state.preparerId === me ? 'pick' : 'takeOver');
  }
  return actions;
}

/**
 * What a member may do on one line (specs/009-fulfillment-close research.md
 * R3, R5, contracts/shared.md). Mirrors the week-9 database functions, which
 * stay the authority.
 */
export type LineAction = 'pick' | 'review' | 'pack' | 'return' | 'adjust' | 'agreePartial' | 'cancelLine';

export interface LineActionOrder extends PreparationState {
  depositStatus: DepositStatus;
}

export interface LineActionLine {
  lineStatus: LineStatus;
  /** A `Picked` record exists. */
  picked: boolean;
  reviewed: boolean;
  packed: boolean;
  /** The line's open case, else its latest resolved one; null without a case. */
  caseStatus: DiscrepancyStatus | null;
  /** The order's other lines that are `Open` or `Held`. */
  otherActiveLines: number;
}

export function lineActions(
  order: LineActionOrder,
  line: LineActionLine,
  me: string,
  permissions: readonly PermissionKey[],
  reviewerMustDiffer: boolean,
): ReadonlySet<LineAction> {
  const has = (key: PermissionKey) => permissions.includes(key);
  const actions = new Set<LineAction>();
  const preparing = order.orderStatus === 'InFulfillment';
  const open = line.lineStatus === 'Open';
  const held = line.lineStatus === 'Held';
  const caseOpen = line.caseStatus === 'Open';

  if (preparing && open) {
    if (!line.picked && has('fulfillment.pick') && order.preparerId === me) actions.add('pick');
    if (
      line.picked &&
      !line.reviewed &&
      has('fulfillment.review') &&
      !(reviewerMustDiffer && order.preparerId === me)
    ) {
      actions.add('review');
    }
    if (line.reviewed && !line.packed && has('fulfillment.pack')) actions.add('pack');
  }

  if (!has('inventory.resolve_discrepancy')) return actions;

  // The last line cancels the order; a received deposit then needs its disposition.
  const cancelAllowed =
    has('orders.cancel') &&
    (line.otherActiveLines > 0 || order.depositStatus !== 'Received' || has('orders.deposit'));

  if (preparing && held) {
    actions.add('return');
    if (cancelAllowed) actions.add('cancelLine');
    if (caseOpen) {
      if (has('inventory.adjust')) actions.add('adjust');
      if (line.otherActiveLines > 0) actions.add('agreePartial');
    }
  }
  // A case outlives its order's cancellation (week 8 R10): it closes as
  // "adjusted" or "line cancelled", and the line stays as it is.
  if (order.orderStatus === 'Cancelled' && line.lineStatus === 'Cancelled' && caseOpen) {
    if (has('inventory.adjust')) actions.add('adjust');
    if (has('orders.cancel')) actions.add('cancelLine');
  }
  return actions;
}
