import type { PermissionKey } from '../permissions';
import type { LineStatus, OrderStatus } from './values';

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

/** An `Open` line with no `Picked` record can be picked (Clarifications Q2). */
export function linePickable(line: { lineStatus: LineStatus; picked: boolean }): boolean {
  return line.lineStatus === 'Open' && !line.picked;
}
