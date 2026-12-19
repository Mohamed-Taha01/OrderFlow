import { describe, expect, it } from 'vitest';
import type { PermissionKey } from '../permissions';
import {
  type LineAction,
  type LineActionLine,
  type LineActionOrder,
  lineActions,
  type PreparationAction,
  preparationActions,
} from './preparation';
import { LINE_STATUSES, ORDER_STATUSES, type OrderStatus } from './values';

/** specs/008-ready-list-picking contracts/shared.md § status/preparation.ts. */

const ME = 'me';
const PICK: PermissionKey[] = ['fulfillment.pick'];

const list = (
  orderStatus: OrderStatus,
  preparerId: string | null,
  permissions: PermissionKey[] = PICK,
): PreparationAction[] => [...preparationActions({ orderStatus, preparerId }, ME, permissions)].sort();

describe('preparationActions', () => {
  it('offers start on a Ready order', () => {
    expect(list('Ready', null)).toEqual(['start']);
  });

  it('offers pick to the current preparer', () => {
    expect(list('InFulfillment', ME)).toEqual(['pick']);
  });

  it('offers takeover to anyone else on an order in fulfillment', () => {
    expect(list('InFulfillment', 'someone')).toEqual(['takeOver']);
  });

  it.each(ORDER_STATUSES.filter((s) => s !== 'Ready' && s !== 'InFulfillment'))(
    'offers nothing on %s',
    (status) => {
      expect(list(status, ME)).toEqual([]);
    },
  );

  it('offers nothing without fulfillment.pick', () => {
    expect(list('Ready', null, ['orders.confirm'])).toEqual([]);
    expect(list('InFulfillment', ME, [])).toEqual([]);
  });
});

/** specs/009-fulfillment-close research.md R3, R5. */
describe('lineActions', () => {
  const ALL: PermissionKey[] = [
    'fulfillment.pick',
    'fulfillment.review',
    'fulfillment.pack',
    'inventory.resolve_discrepancy',
    'inventory.adjust',
    'orders.cancel',
    'orders.deposit',
  ];
  const order = (over: Partial<LineActionOrder> = {}): LineActionOrder => ({
    orderStatus: 'InFulfillment',
    preparerId: ME,
    depositStatus: 'NotRequested',
    ...over,
  });
  const line = (over: Partial<LineActionLine> = {}): LineActionLine => ({
    lineStatus: 'Open',
    picked: false,
    reviewed: false,
    packed: false,
    caseStatus: null,
    otherActiveLines: 1,
    ...over,
  });
  const of = (
    o: LineActionOrder,
    l: LineActionLine,
    permissions: PermissionKey[] = ALL,
    reviewerMustDiffer = false,
  ): LineAction[] => [...lineActions(o, l, ME, permissions, reviewerMustDiffer)].sort();

  it('walks an open line through pick, review, and pack', () => {
    expect(of(order(), line())).toEqual(['pick']);
    expect(of(order(), line({ picked: true }))).toEqual(['review']);
    expect(of(order(), line({ picked: true, reviewed: true }))).toEqual(['pack']);
    expect(of(order(), line({ picked: true, reviewed: true, packed: true }))).toEqual([]);
  });

  it('offers pick only to the current preparer, and review and pack to anyone with the box', () => {
    const other = order({ preparerId: 'someone' });
    expect(of(other, line())).toEqual([]);
    expect(of(other, line({ picked: true }), ['fulfillment.review'])).toEqual(['review']);
    expect(of(other, line({ picked: true, reviewed: true }), ['fulfillment.pack'])).toEqual(['pack']);
    expect(of(order(), line({ picked: true }), ['fulfillment.pick'])).toEqual([]);
  });

  it('hides review from the preparer when the store wants a different reviewer', () => {
    expect(of(order(), line({ picked: true }), ALL, true)).toEqual([]);
    expect(of(order({ preparerId: 'someone' }), line({ picked: true }), ALL, true)).toEqual(['review']);
  });

  it.each(ORDER_STATUSES.filter((s) => s !== 'InFulfillment'))('offers no line work on %s', (orderStatus) => {
    expect(of(order({ orderStatus }), line({ picked: true }))).toEqual([]);
  });

  it.each(LINE_STATUSES.filter((s) => s !== 'Open'))('offers no pick, review, or pack on a %s line', (lineStatus) => {
    const actions = of(order(), line({ lineStatus, picked: true, reviewed: true, caseStatus: null }));
    expect(actions.filter((a) => a === 'pick' || a === 'review' || a === 'pack')).toEqual([]);
  });

  it('offers the four resolutions on a held line with an open case', () => {
    expect(of(order(), line({ lineStatus: 'Held', caseStatus: 'Open' }))).toEqual([
      'adjust',
      'agreePartial',
      'cancelLine',
      'return',
    ]);
  });

  it('needs the second box for adjust and cancel', () => {
    expect(of(order(), line({ lineStatus: 'Held', caseStatus: 'Open' }), ['inventory.resolve_discrepancy'])).toEqual([
      'agreePartial',
      'return',
    ]);
    expect(of(order(), line({ lineStatus: 'Held', caseStatus: 'Open' }), ['inventory.adjust', 'orders.cancel'])).toEqual(
      [],
    );
  });

  it('refuses a partial shipment when nothing else would leave', () => {
    expect(of(order(), line({ lineStatus: 'Held', caseStatus: 'Open', otherActiveLines: 0 }))).toEqual([
      'adjust',
      'cancelLine',
      'return',
    ]);
  });

  it('needs orders.deposit to cancel the last line of an order with a received deposit', () => {
    const last = line({ lineStatus: 'Held', caseStatus: 'Open', otherActiveLines: 0 });
    const paid = order({ depositStatus: 'Received' });
    const noDeposit = ALL.filter((k) => k !== 'orders.deposit');
    expect(of(paid, last, noDeposit)).toEqual(['adjust', 'return']);
    expect(of(paid, last)).toEqual(['adjust', 'cancelLine', 'return']);
    expect(of(paid, line({ lineStatus: 'Held', caseStatus: 'Open' }), noDeposit)).toContain('cancelLine');
  });

  it('offers return and cancel on a line held after a partial shipment', () => {
    expect(of(order(), line({ lineStatus: 'Held', caseStatus: 'Resolved' }))).toEqual(['cancelLine', 'return']);
  });

  it('closes an open case on a cancelled order only by adjust or cancel', () => {
    const cancelled = order({ orderStatus: 'Cancelled' });
    expect(of(cancelled, line({ lineStatus: 'Cancelled', caseStatus: 'Open' }))).toEqual(['adjust', 'cancelLine']);
    expect(of(cancelled, line({ lineStatus: 'Cancelled', caseStatus: 'Resolved' }))).toEqual([]);
  });

  it('offers nothing to resolve without inventory.resolve_discrepancy', () => {
    expect(of(order(), line({ lineStatus: 'Held', caseStatus: 'Open' }), ['inventory.adjust', 'orders.cancel'])).toEqual(
      [],
    );
  });
});
