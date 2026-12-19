import { describe, expect, it } from 'vitest';
import type { PermissionKey } from '../permissions';
import { linePickable, type PreparationAction, preparationActions } from './preparation';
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

describe('linePickable', () => {
  it('allows only an open line with no picked record', () => {
    for (const lineStatus of LINE_STATUSES) {
      expect(linePickable({ lineStatus, picked: false })).toBe(lineStatus === 'Open');
      expect(linePickable({ lineStatus, picked: true })).toBe(false);
    }
  });
});
