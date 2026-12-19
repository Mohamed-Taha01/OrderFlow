import { describe, expect, it } from 'vitest';
import type { PermissionKey } from '../permissions';
import { lineCancellable, type OrderAction, type OrderActionState, orderActions } from './actions';

/** specs/007-order-confirmation contracts/shared.md § status/actions.ts. */

const ALL: PermissionKey[] = ['orders.confirm', 'orders.deposit', 'orders.cancel'];

const state = (over: Partial<OrderActionState> = {}): OrderActionState => ({
  orderStatus: 'AwaitingConfirmation',
  depositStatus: 'NotRequested',
  confirmed: false,
  hasDeliveredShipment: false,
  ...over,
});

const list = (s: OrderActionState, permissions: PermissionKey[] = ALL): OrderAction[] =>
  [...orderActions(s, permissions)].sort();

describe('orderActions', () => {
  it('offers a call and cancel on an order awaiting its first call', () => {
    expect(list(state())).toEqual(['cancel', 'recordAttempt']);
  });

  it('offers retry and a deposit request once confirmed with no deposit', () => {
    expect(list(state({ confirmed: true }))).toEqual([
      'cancel',
      'recordAttempt',
      'requestDeposit',
      'retryReservation',
    ]);
  });

  it('offers correct, withdraw, and receive while the deposit awaits its transfer, and no retry', () => {
    expect(list(state({ confirmed: true, depositStatus: 'AwaitingTransfer' }))).toEqual([
      'cancel',
      'correctDeposit',
      'receiveDeposit',
      'recordAttempt',
      'withdrawDeposit',
    ]);
  });

  it('offers retry but no deposit action after a received deposit and a shortage', () => {
    expect(list(state({ confirmed: true, depositStatus: 'Received' }))).toEqual([
      'cancel',
      'recordAttempt',
      'retryReservation',
    ]);
  });

  it('offers only cancel on a Draft, a Ready, and an InFulfillment order', () => {
    for (const orderStatus of ['Draft', 'Ready', 'InFulfillment'] as const) {
      expect(list(state({ orderStatus, confirmed: orderStatus !== 'Draft' }))).toEqual(['cancel']);
    }
  });

  it('offers cancel until delivery, also after handover (§8)', () => {
    expect(list(state({ orderStatus: 'OutForDelivery', confirmed: true }))).toEqual(['cancel']);
  });

  it('offers nothing once Cancelled or Delivered, or once a shipment is delivered (E-21)', () => {
    for (const orderStatus of ['Cancelled', 'Delivered'] as const) {
      expect(list(state({ orderStatus }))).toEqual([]);
    }
    expect(list(state({ orderStatus: 'InFulfillment', confirmed: true, hasDeliveredShipment: true }))).toEqual([]);
  });

  it('follows the boxes', () => {
    const s = state({ confirmed: true, depositStatus: 'AwaitingTransfer' });
    expect(list(s, ['orders.confirm'])).toEqual(['recordAttempt']);
    expect(list(s, ['orders.deposit'])).toEqual(['correctDeposit', 'receiveDeposit', 'withdrawDeposit']);
    expect(list(s, ['orders.cancel'])).toEqual(['cancel']);
    expect(list(s, [])).toEqual([]);
  });

  it('needs orders.deposit as well to cancel an order with a received deposit', () => {
    const s = state({ orderStatus: 'Ready', confirmed: true, depositStatus: 'Received' });
    expect(list(s, ['orders.cancel'])).toEqual([]);
    expect(list(s, ['orders.cancel', 'orders.deposit'])).toEqual(['cancel']);
  });
});

describe('lineCancellable', () => {
  it('allows an Open or Held line of a Ready or InFulfillment order', () => {
    for (const orderStatus of ['Ready', 'InFulfillment'] as const) {
      expect(lineCancellable(orderStatus, 'Open')).toBe(true);
      expect(lineCancellable(orderStatus, 'Held')).toBe(true);
      expect(lineCancellable(orderStatus, 'Shipped')).toBe(false);
      expect(lineCancellable(orderStatus, 'Cancelled')).toBe(false);
    }
  });

  it('refuses before Ready and from OutForDelivery on', () => {
    for (const orderStatus of ['Draft', 'AwaitingConfirmation', 'OutForDelivery', 'Delivered', 'Cancelled'] as const) {
      expect(lineCancellable(orderStatus, 'Open')).toBe(false);
    }
  });
});
