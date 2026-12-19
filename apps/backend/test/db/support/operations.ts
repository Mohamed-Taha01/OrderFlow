import type { PoolClient } from 'pg';

/**
 * The actions the plan.md §17 scenarios perform (research.md R7, plan.md E-06).
 *
 * Every helper is wired to the real database functions of weeks 7–10
 * (specs/007-order-confirmation, specs/008-ready-list-picking,
 * specs/009-fulfillment-close, and specs/010-shipping-tracking
 * contracts/database.md). Each runs inside a savepoint, so a refused repeat
 * (scenario 2's second confirmation, scenario 5's second cancellation, scenario
 * 9's cancel after delivery) does not abort the surrounding test transaction.
 * They pass no `expectedUpdatedAt`: the state checks decide (research.md R12).
 *
 * Creating a shipment and handing it over are one database action
 * (specs/010-shipping-tracking research.md R2, E-21): `createShipment` performs
 * it and `handOver` checks its result. The scenario expectations are unchanged.
 */

export type ShipmentStatusUpdate = 'Delivered' | 'Failed';

export interface ShipmentLine {
  orderItemId: string;
  quantity: number;
}

/** One statement in a savepoint: a failure rolls back only itself. */
async function call(
  client: PoolClient,
  sql: string,
  params: unknown[],
): Promise<void> {
  await query(client, sql, params);
}

/** As `call`, returning the first column of the first row. */
async function query<T = unknown>(
  client: PoolClient,
  sql: string,
  params: unknown[],
): Promise<T> {
  await client.query('SAVEPOINT operation');
  try {
    const { rows } = await client.query(sql, params);
    await client.query('RELEASE SAVEPOINT operation');
    const first = rows[0] as Record<string, unknown> | undefined;
    return (first ? Object.values(first)[0] : undefined) as T;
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

/**
 * Weeks 8–9: make one line ready to ship. Pick it in full when it has no
 * "picked" record yet (week 9's review needs one), then review and pack it.
 */
export async function reviewAndPackLine(
  client: PoolClient,
  actorId: string,
  orderItemId: string,
): Promise<void> {
  const { rows } = await client.query<{ quantity: number; picked: boolean }>(
    `SELECT l.quantity,
            EXISTS (SELECT 1 FROM picking_records p
                     WHERE p.order_item_id = l.id AND p.status = 'Picked') AS picked
       FROM order_items l WHERE l.id = $1`,
    [orderItemId],
  );
  if (rows[0] && !rows[0].picked) {
    await recordPick(client, actorId, orderItemId, rows[0].quantity);
  }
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

/** Week 10: create a shipment and hand it to the courier (research.md R2). */
export function handOverShipment(
  client: PoolClient,
  actorId: string,
  orderId: string,
  shipment: {
    courier: string;
    trackingNumber?: string | null;
    lines: ShipmentLine[];
    customerAgreementNote?: string | null;
  },
): Promise<string> {
  return query<{ shipmentId: string }>(
    client,
    'SELECT hand_over_shipment($1, $2, $3, $4, $5::jsonb, $6, NULL)',
    [
      orderId,
      actorId,
      shipment.courier,
      shipment.trackingNumber ?? null,
      JSON.stringify(shipment.lines),
      shipment.customerAgreementNote ?? null,
    ],
  ).then((result) => result.shipmentId);
}

/** Week 10: the scenarios' shipment, with a fixed courier; handed over at once. */
export function createShipment(
  client: PoolClient,
  actorId: string,
  orderId: string,
  shipment: { lines: ShipmentLine[]; customerAgreementNote?: string },
): Promise<string> {
  return handOverShipment(client, actorId, orderId, {
    courier: 'Scenario courier',
    ...shipment,
  });
}

/** Week 10: the handover happened with `createShipment`; check it. */
export async function handOver(
  client: PoolClient,
  _actorId: string,
  shipmentId: string,
): Promise<void> {
  const { rows } = await client.query<{ status: string }>(
    'SELECT status FROM shipments WHERE id = $1',
    [shipmentId],
  );
  if (rows[0]?.status !== 'HandedOver') {
    throw new Error(
      `shipment ${shipmentId} is ${rows[0]?.status ?? 'missing'}, not HandedOver`,
    );
  }
}

/** Week 10: mark a shipment delivered or failed. */
export function setShipmentStatus(
  client: PoolClient,
  actorId: string,
  shipmentId: string,
  status: ShipmentStatusUpdate,
): Promise<void> {
  return call(client, 'SELECT set_shipment_status($1, $2, $3, NULL)', [
    shipmentId,
    actorId,
    status,
  ]);
}

/** Week 10: cancel one unshipped line under orders.cancel (E-21). */
export function cancelLine(
  client: PoolClient,
  actorId: string,
  orderItemId: string,
  args: {
    reason: string;
    disposition?: 'ReturnedManually' | 'Kept' | 'MovedToNewOrder' | null;
    dispositionNote?: string | null;
  },
): Promise<void> {
  return call(client, 'SELECT cancel_line($1, $2, $3, $4, $5)', [
    orderItemId,
    actorId,
    args.reason,
    args.disposition ?? null,
    args.dispositionNote ?? null,
  ]);
}
