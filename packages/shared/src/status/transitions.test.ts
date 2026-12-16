import { describe, expect, it } from 'vitest';
import { canTransition } from './transitions';
import {
  LINE_STATUSES,
  ORDER_STATUSES,
  SHIPMENT_STATUSES,
  type LineStatus,
  type OrderStatus,
  type ShipmentStatus,
} from './values';

/**
 * Every (from, to) pair for the three machines, checked against the tables in
 * specs/001-data-model/data-model.md § State transitions (SC-003: 49 + 16 + 9).
 * The allowed lists are written out here on purpose, independent of the code.
 */

const ORDER_ALLOWED = new Set([
  'Draft>AwaitingConfirmation',
  'Draft>Cancelled',
  'AwaitingConfirmation>Ready',
  'AwaitingConfirmation>Cancelled',
  'Ready>InFulfillment',
  'Ready>Cancelled',
  'InFulfillment>OutForDelivery',
  'InFulfillment>Cancelled',
  'OutForDelivery>Delivered',
  'OutForDelivery>Cancelled',
]);

const LINE_ALLOWED = new Set([
  'Open>Held',
  'Open>Shipped',
  'Open>Cancelled',
  'Held>Open',
  'Held>Cancelled',
]);

const SHIPMENT_ALLOWED = new Set([
  'HandedOver>Delivered',
  'HandedOver>Failed',
  'Failed>Delivered',
]);

function pairs<T extends string>(values: readonly T[], allowed: Set<string>) {
  return values.flatMap((from) =>
    values.map((to) => [from, to, allowed.has(`${from}>${to}`)] as const),
  );
}

describe('order transitions', () => {
  const cases = pairs(ORDER_STATUSES, ORDER_ALLOWED);

  it('covers all 49 pairs', () => {
    expect(cases).toHaveLength(49);
  });

  it.each(cases)('%s -> %s is %s', (from, to, expected) => {
    expect(canTransition('order', from as OrderStatus, to as OrderStatus)).toBe(
      expected,
    );
  });

  it('refuses Draft -> Ready and allows Draft -> AwaitingConfirmation (US3 scenario 1)', () => {
    expect(canTransition('order', 'Draft', 'Ready')).toBe(false);
    expect(canTransition('order', 'Draft', 'AwaitingConfirmation')).toBe(true);
  });

  it('allows cancelling before Delivered, never after (US3 scenario 2)', () => {
    for (const from of ORDER_STATUSES) {
      const expected = from !== 'Delivered' && from !== 'Cancelled';
      expect(canTransition('order', from, 'Cancelled')).toBe(expected);
    }
  });
});

describe('line transitions', () => {
  const cases = pairs(LINE_STATUSES, LINE_ALLOWED);

  it('covers all 16 pairs', () => {
    expect(cases).toHaveLength(16);
  });

  it.each(cases)('%s -> %s is %s', (from, to, expected) => {
    expect(canTransition('line', from as LineStatus, to as LineStatus)).toBe(
      expected,
    );
  });

  it('refuses Held -> Shipped and allows Held -> Open (US3 scenario 3)', () => {
    expect(canTransition('line', 'Held', 'Shipped')).toBe(false);
    expect(canTransition('line', 'Held', 'Open')).toBe(true);
  });
});

describe('shipment transitions', () => {
  const cases = pairs(SHIPMENT_STATUSES, SHIPMENT_ALLOWED);

  it('covers all 9 pairs', () => {
    expect(cases).toHaveLength(9);
  });

  it.each(cases)('%s -> %s is %s', (from, to, expected) => {
    expect(
      canTransition('shipment', from as ShipmentStatus, to as ShipmentStatus),
    ).toBe(expected);
  });

  it('allows Failed -> Delivered and nothing out of Delivered (US3 scenario 4)', () => {
    expect(canTransition('shipment', 'Failed', 'Delivered')).toBe(true);
    for (const to of SHIPMENT_STATUSES) {
      expect(canTransition('shipment', 'Delivered', to)).toBe(false);
    }
  });
});
