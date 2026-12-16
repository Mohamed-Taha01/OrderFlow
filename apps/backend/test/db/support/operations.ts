import type { PoolClient } from 'pg';

/**
 * The actions the plan.md §17 scenarios perform. They do not exist yet: each
 * throws until its week (research.md R7, plan.md E-06).
 *
 * In the due week, replace the body with a call to the real operation and
 * remove `.skip` from the scenario. The scenario's expectations do not change.
 */

export type ShipmentStatusUpdate = 'Delivered' | 'Failed';

export interface ShipmentLine {
  orderItemId: string;
  quantity: number;
}

function notYet(week: number, name: string, ...args: unknown[]): never {
  throw new Error(
    `${name} is not implemented until week ${week} (${args.length} arguments)`,
  );
}

/** Week 7: record a confirmed contact, optionally requesting a deposit. */
export function confirmOrder(
  client: PoolClient,
  actorId: string,
  orderId: string,
  deposit?: { amount: string; channel: string },
): Promise<void> {
  return notYet(7, 'confirmOrder', client, actorId, orderId, deposit);
}

/** Week 7: mark a requested deposit as received. */
export function markDepositReceived(
  client: PoolClient,
  actorId: string,
  orderId: string,
): Promise<void> {
  return notYet(7, 'markDepositReceived', client, actorId, orderId);
}

/** Week 7, extended in week 10: cancel the order under plan.md §8. */
export function cancelOrder(
  client: PoolClient,
  actorId: string,
  orderId: string,
): Promise<void> {
  return notYet(7, 'cancelOrder', client, actorId, orderId);
}

/** Week 8: start preparing a Ready order. */
export function startPreparation(
  client: PoolClient,
  actorId: string,
  orderId: string,
): Promise<void> {
  return notYet(8, 'startPreparation', client, actorId, orderId);
}

/** Week 9: review, then pack, one line. */
export function reviewAndPackLine(
  client: PoolClient,
  actorId: string,
  orderItemId: string,
): Promise<void> {
  return notYet(9, 'reviewAndPackLine', client, actorId, orderItemId);
}

/** Week 10: create a shipment, with customer agreement when lines stay behind. */
export function createShipment(
  client: PoolClient,
  actorId: string,
  orderId: string,
  shipment: { lines: ShipmentLine[]; customerAgreementNote?: string },
): Promise<string> {
  return notYet(10, 'createShipment', client, actorId, orderId, shipment);
}

/** Week 10: hand the shipment to the courier. */
export function handOver(
  client: PoolClient,
  actorId: string,
  shipmentId: string,
): Promise<void> {
  return notYet(10, 'handOver', client, actorId, shipmentId);
}

/** Week 10: mark a shipment delivered or failed. */
export function setShipmentStatus(
  client: PoolClient,
  actorId: string,
  shipmentId: string,
  status: ShipmentStatusUpdate,
): Promise<void> {
  return notYet(10, 'setShipmentStatus', client, actorId, shipmentId, status);
}
