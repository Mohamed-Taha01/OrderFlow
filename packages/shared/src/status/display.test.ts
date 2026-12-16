import { describe, expect, it } from 'vitest';
import { customerLabel, staffBadge, type OrderStatusSnapshot } from './display';

/**
 * Staff badge (plan.md §6.5) and customer label (plan.md §6.6). The first
 * matching row wins (data-model.md § Derived displays).
 */

function snapshot(partial: Partial<OrderStatusSnapshot>): OrderStatusSnapshot {
  return {
    orderStatus: 'AwaitingConfirmation',
    depositStatus: 'NotRequested',
    lineStatuses: ['Open'],
    shipmentStatuses: [],
    ...partial,
  };
}

describe('staffBadge', () => {
  it.each<
    [string, Partial<OrderStatusSnapshot>, ReturnType<typeof staffBadge>]
  >([
    [
      'a cancelled order',
      { orderStatus: 'Cancelled', lineStatuses: ['Cancelled'] },
      'cancelled',
    ],
    [
      'a delivered order',
      {
        orderStatus: 'Delivered',
        lineStatuses: ['Shipped'],
        shipmentStatuses: ['Delivered'],
      },
      'delivered',
    ],
    [
      'a held line',
      { orderStatus: 'InFulfillment', lineStatuses: ['Open', 'Held'] },
      'on_hold',
    ],
    [
      'a failed shipment',
      {
        orderStatus: 'OutForDelivery',
        lineStatuses: ['Shipped'],
        shipmentStatuses: ['Failed'],
      },
      'delivery_failed',
    ],
    [
      'some lines shipped, some open',
      {
        orderStatus: 'InFulfillment',
        lineStatuses: ['Shipped', 'Open'],
        shipmentStatuses: ['HandedOver'],
      },
      'partially_shipped',
    ],
    [
      'out for delivery',
      {
        orderStatus: 'OutForDelivery',
        lineStatuses: ['Shipped', 'Cancelled'],
        shipmentStatuses: ['HandedOver'],
      },
      'out_for_delivery',
    ],
    ['in fulfillment', { orderStatus: 'InFulfillment' }, 'in_fulfillment'],
    ['ready', { orderStatus: 'Ready' }, 'ready'],
    [
      'awaiting a deposit',
      { depositStatus: 'AwaitingTransfer' },
      'awaiting_deposit',
    ],
    ['awaiting confirmation', {}, 'awaiting_confirmation'],
    ['a draft', { orderStatus: 'Draft' }, 'draft'],
  ])('%s', (_name, partial, expected) => {
    expect(staffBadge(snapshot(partial))).toBe(expected);
  });

  it('puts on hold ahead of partially shipped', () => {
    expect(
      staffBadge(
        snapshot({
          orderStatus: 'InFulfillment',
          lineStatuses: ['Shipped', 'Held'],
          shipmentStatuses: ['HandedOver'],
        }),
      ),
    ).toBe('on_hold');
  });

  it('shows delivery failed ahead of out for delivery', () => {
    expect(
      staffBadge(
        snapshot({
          orderStatus: 'OutForDelivery',
          lineStatuses: ['Shipped', 'Shipped'],
          shipmentStatuses: ['Delivered', 'Failed'],
        }),
      ),
    ).toBe('delivery_failed');
  });
});

describe('customerLabel', () => {
  it.each<
    [string, Partial<OrderStatusSnapshot>, ReturnType<typeof customerLabel>]
  >([
    [
      'a cancelled order',
      { orderStatus: 'Cancelled', lineStatuses: ['Cancelled'] },
      'cancelled',
    ],
    [
      'a delivered order',
      {
        orderStatus: 'Delivered',
        lineStatuses: ['Shipped'],
        shipmentStatuses: ['Delivered'],
      },
      'delivered',
    ],
    [
      'a deposit is waiting',
      { depositStatus: 'AwaitingTransfer' },
      'awaiting_deposit',
    ],
    [
      'a draft with a waiting deposit',
      { orderStatus: 'Draft', depositStatus: 'AwaitingTransfer' },
      'awaiting_deposit',
    ],
    ['awaiting confirmation', {}, 'pending_confirmation'],
    ['a draft', { orderStatus: 'Draft' }, 'pending_confirmation'],
    ['ready', { orderStatus: 'Ready', depositStatus: 'Received' }, 'confirmed'],
    [
      'part shipped, part open',
      {
        orderStatus: 'InFulfillment',
        lineStatuses: ['Shipped', 'Open'],
        shipmentStatuses: ['HandedOver'],
      },
      'partially_shipped',
    ],
    [
      'part shipped, part held',
      {
        orderStatus: 'InFulfillment',
        lineStatuses: ['Shipped', 'Held'],
        shipmentStatuses: ['HandedOver'],
      },
      'partially_shipped',
    ],
    [
      'in fulfillment, nothing shipped',
      { orderStatus: 'InFulfillment', lineStatuses: ['Open', 'Held'] },
      'preparing',
    ],
    [
      'out for delivery',
      {
        orderStatus: 'OutForDelivery',
        lineStatuses: ['Shipped'],
        shipmentStatuses: ['HandedOver'],
      },
      'shipped',
    ],
  ])('%s', (_name, partial, expected) => {
    expect(customerLabel(snapshot(partial))).toBe(expected);
  });

  it('keeps showing shipped when a shipment failed (failures stay on staff screens)', () => {
    const failed = snapshot({
      orderStatus: 'OutForDelivery',
      lineStatuses: ['Shipped'],
      shipmentStatuses: ['Failed'],
    });
    expect(customerLabel(failed)).toBe('shipped');
    expect(staffBadge(failed)).toBe('delivery_failed');
  });

  it('shows cancelled for a fully cancelled order with nothing shipped', () => {
    const cancelled = snapshot({
      orderStatus: 'Cancelled',
      lineStatuses: ['Cancelled', 'Cancelled'],
    });
    expect(customerLabel(cancelled)).toBe('cancelled');
    expect(staffBadge(cancelled)).toBe('cancelled');
  });
});
