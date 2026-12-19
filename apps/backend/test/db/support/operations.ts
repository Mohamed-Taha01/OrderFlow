import type { PoolClient } from 'pg';

/**
 * The actions the plan.md §17 scenarios perform (research.md R7, plan.md E-06).
 *
 * Weeks 7, 8, and 9 are wired to the real database functions
 * (specs/007-order-confirmation, specs/008-ready-list-picking, and
 * specs/009-fulfillment-close contracts/database.md). Each runs inside a
 * savepoint, so a refused repeat (scenario 2's second confirmation, scenario
 * 5's second cancellation) does not abort the surrounding test transaction.
 * They pass no `expectedUpdatedAt`: the state checks decide (research.md R12).
 *
 * The rest still throw until their week (10). In the due week, replace
 * the body with a call to the real operation and remove `.skip` from the
 * scenario. The scenario's expectations do not change.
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

/** One statement in a savepoint: a failure rolls back only itself. */
async function call(
  client: PoolClient,
  sql: string,
  params: unknown[],
): Promise<void> {
  await client.query('SAVEPOINT operation');
  try {
    await client.query(sql, params);
    await client.query('RELEASE SAVEPOINT operation');
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT operation');
    throw error;
  }
}

/** Week 7: record a confirmed contact, optionally requesting a deposit. */
export function confirmOrder(
  client: PoolClient,
  actorId: string,
  orderId: string,
  deposit?: { amount: string; channel: string },
): Promise<void> {
  return call(
    client,
    `SELECT record_contact_attempt($1, $2, 'Confirmed', NULL, $3, $4, NULL, NULL, NULL, NULL)`,
    [orderId, actorId, deposit?.amount ?? null, deposit?.channel ?? null],
  );
}

/** Week 7: mark a requested deposit as received. */
export function markDepositReceived(
  client: PoolClient,
  actorId: string,
  orderId: string,
): Promise<void> {
  return call(client, 'SELECT receive_deposit($1, $2, NULL)', [
    orderId,
    actorId,
  ]);
}

/** Week 7, extended in week 10: cancel the order under plan.md §8. */
export function cancelOrder(
  client: PoolClient,
  actorId: string,
  orderId: string,
): Promise<void> {
  return call(
    client,
    `SELECT cancel_order($1, $2, 'test cancellation', NULL, NULL, NULL)`,
    [orderId, actorId],
  );
}

/** Week 8: start preparing a Ready order. */
export function startPreparation(
  client: PoolClient,
  actorId: string,
  orderId: string,
): Promise<void> {
  return call(client, 'SELECT start_preparation($1, $2)', [orderId, actorId]);
}

/** Week 8: become the current preparer of an order in fulfillment. */
export function takeOverPreparation(
  client: PoolClient,
  actorId: string,
  orderId: string,
): Promise<void> {
  return call(client, 'SELECT take_over_preparation($1, $2)', [
    orderId,
    actorId,
  ]);
}

/**
 * Week 8: record what the current preparer took from the shelf for one line.
 * Below the line quantity it is short: the line is held and a case opens (E-19).
 */
export function recordPick(
  client: PoolClient,
  actorId: string,
  orderItemId: string,
  pickedQuantity: number,
  reason: string | null = null,
): Promise<void> {
  return call(client, 'SELECT record_pick($1, $2, $3, $4)', [
    orderItemId,
    actorId,
    pickedQuantity,
    reason,
  ]);
}

/** Week 9: review one picked line as "passed" (E-20). */
export function reviewLine(
  client: PoolClient,
  actorId: string,
  orderItemId: string,
): Promise<void> {
  return call(client, 'SELECT review_line($1, $2)', [orderItemId, actorId]);
}

/** Week 9: pack one reviewed line. */
export function packLine(
  client: PoolClient,
  actorId: string,
  orderItemId: string,
): Promise<void> {
  return call(client, 'SELECT pack_line($1, $2)', [orderItemId, actorId]);
}

/** Week 9: review, then pack, one line. */
export async function reviewAndPackLine(
  client: PoolClient,
  actorId: string,
  orderItemId: string,
): Promise<void> {
  await reviewLine(client, actorId, orderItemId);
  await packLine(client, actorId, orderItemId);
}

/** Week 9: how a held line is resolved (research.md R3). */
export type HeldLineResolution =
  | { kind: 'return' }
  | { kind: 'adjust'; quantity: number; reason: string }
  | { kind: 'partial'; note: string }
  | {
      kind: 'cancel';
      reason: string;
      disposition?: 'ReturnedManually' | 'Kept' | 'MovedToNewOrder' | null;
      dispositionNote?: string | null;
    };

/** Week 9: resolve a held line's case, or return or cancel a line held after a partial shipment. */
export function resolveHeldLine(
  client: PoolClient,
  actorId: string,
  orderItemId: string,
  resolution: HeldLineResolution,
): Promise<void> {
  switch (resolution.kind) {
    case 'return':
      return call(client, 'SELECT return_held_line($1, $2)', [orderItemId, actorId]);
    case 'adjust':
      return call(client, 'SELECT adjust_held_line($1, $2, $3, $4)', [
        orderItemId,
        actorId,
        resolution.quantity,
        resolution.reason,
      ]);
    case 'partial':
      return call(client, 'SELECT agree_partial_shipment($1, $2, $3)', [
        orderItemId,
        actorId,
        resolution.note,
      ]);
    case 'cancel':
      return call(client, 'SELECT cancel_held_line($1, $2, $3, $4, $5)', [
        orderItemId,
        actorId,
        resolution.reason,
        resolution.disposition ?? null,
        resolution.dispositionNote ?? null,
      ]);
  }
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
