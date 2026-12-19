import type { PoolClient } from 'pg';
import { asApp, attempt, closePool, committed, expectPgError, getPool, inTransaction } from './support/db';
import {
  balance,
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
  type TestOrder,
  type TestStore,
  type TestVariant,
} from './support/factories';
import {
  cancelLine,
  cancelOrder,
  confirmOrder,
  handOverShipment,
  recordPick,
  resolveHeldLine,
  reviewAndPackLine,
  setShipmentStatus,
  startPreparation,
} from './support/operations';
import { lineStatus, orderRow, reservationsOf } from './support/reads';

/**
 * specs/010-shipping-tracking contracts/database.md and data-model.md
 * § Migrations: handover (R3–R5), delivery and failure (R7), cancellation until
 * delivery (R8, R9), the order status rule (R6), and the record rules, straight
 * against the database as the application role (constitution V).
 */

interface World {
  store: TestStore;
  owner: string;
  staff: string;
  variants: TestVariant[];
  order: TestOrder;
}

/**
 * An order in fulfillment with one line per quantity, each on its own variant
 * with `physical` pieces, as the app role.
 */
async function world(client: PoolClient, quantities: number[] = [2, 1], physical = 5): Promise<World> {
  await client.query('RESET ROLE');
  const store = await createStore(client);
  const owner = await createUser(client);
  const staff = await createUser(client);
  const variants: TestVariant[] = [];
  for (const _ of quantities) variants.push(await createVariantWithStock(client, store, { physical }));
  const order = await createOrder(client, store, {
    lines: quantities.map((quantity, index) => ({ variantId: variants[index].variantId, quantity })),
  });
  await confirmOrder(client, owner, order.orderId);
  await asApp(client, store.id);
  await startPreparation(client, staff, order.orderId);
  return { store, owner, staff, variants, order };
}

/** Every line packed, ready to leave. */
async function packedWorld(client: PoolClient, quantities?: number[], physical?: number): Promise<World> {
  const w = await world(client, quantities, physical);
  for (const line of w.order.itemIds) await reviewAndPackLine(client, w.staff, line);
  return w;
}

const linesOf = (w: World, indexes: number[], quantities: number[] = [2, 1]) =>
  indexes.map((index) => ({ orderItemId: w.order.itemIds[index], quantity: quantities[index] }));

const ship = (
  client: PoolClient,
  w: World,
  lines: { orderItemId: string; quantity: number }[],
  extra: { courier?: string; trackingNumber?: string | null; customerAgreementNote?: string | null } = {},
) =>
  handOverShipment(client, w.staff, w.order.orderId, {
    courier: extra.courier ?? 'Bosta',
    trackingNumber: extra.trackingNumber,
    lines,
    customerAgreementNote: extra.customerAgreementNote,
  });

const refused = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ constraint: code });

async function shipmentRow(client: PoolClient, id: string) {
  const { rows } = await client.query<{
    status: string;
    shipping_company: string;
    tracking_number: string | null;
    customer_agreed_by: string | null;
    customer_agreement_note: string | null;
    handed_over_by: string;
    status_updated_by: string | null;
    status_updated_at: Date | null;
    cancellation_requested: boolean;
  }>(
    `SELECT status, shipping_company, tracking_number, customer_agreed_by, customer_agreement_note,
            handed_over_by, status_updated_by, status_updated_at, cancellation_requested
       FROM shipments WHERE id = $1`,
    [id],
  );
  return rows[0];
}

async function counts(client: PoolClient, orderId: string) {
  const { rows } = await client.query<{ shipments: number; items: number; movements: number }>(
    `SELECT (SELECT count(*)::int FROM shipments WHERE order_id = $1) AS shipments,
            (SELECT count(*)::int FROM shipment_items si JOIN shipments s ON s.id = si.shipment_id
              WHERE s.order_id = $1) AS items,
            (SELECT count(*)::int FROM stock_movements m
              WHERE m.movement_type = 'ShipmentIssue'
                AND m.reference_id IN (SELECT id FROM shipments WHERE order_id = $1)) AS movements`,
    [orderId],
  );
  return rows[0];
}

async function history(client: PoolClient, orderId: string, subject: string) {
  const { rows } = await client.query<{ field: string; old_status: string | null; new_status: string }>(
    `SELECT field, old_status, new_status FROM order_status_history
      WHERE order_id = $1 AND subject = $2 ORDER BY created_at, id`,
    [orderId, subject],
  );
  return rows;
}

describe('Week 10 shipping: database rules', () => {
  afterAll(closePool);

  describe('handover (US1, research.md R3–R5)', () => {
    it('ships every line: stock leaves once, lines Shipped, the order OutForDelivery, with history', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client);
        const id = await ship(client, w, linesOf(w, [0, 1]), { courier: '  Bosta ', trackingNumber: ' ' });

        expect(await shipmentRow(client, id)).toMatchObject({
          status: 'HandedOver',
          shipping_company: 'Bosta',
          tracking_number: null,
          customer_agreed_by: null,
          handed_over_by: w.staff,
          cancellation_requested: false,
        });
        expect(await balance(client, w.variants[0].inventoryId)).toEqual({ physical: 3, reserved: 0, available: 3 });
        expect(await balance(client, w.variants[1].inventoryId)).toEqual({ physical: 4, reserved: 0, available: 4 });
        for (const line of w.order.itemIds) {
          expect(await lineStatus(client, line)).toBe('Shipped');
          expect((await reservationsOf(client, line))[0]).toMatchObject({ status: 'Consumed' });
        }
        expect(await counts(client, w.order.orderId)).toEqual({ shipments: 1, items: 2, movements: 2 });
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('OutForDelivery');
        expect(await history(client, w.order.orderId, 'Shipment')).toEqual([
          { field: 'status', old_status: null, new_status: 'HandedOver' },
        ]);
        expect(await history(client, w.order.orderId, 'Order')).toContainEqual({
          field: 'status',
          old_status: 'InFulfillment',
          new_status: 'OutForDelivery',
        });
      });
    });

    it('needs the agreement when a line stays behind, then a second shipment needs none', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client);
        await refused(ship(client, w, linesOf(w, [0])), 'agreement_required');
        await refused(ship(client, w, linesOf(w, [0]), { customerAgreementNote: '   ' }), 'agreement_required');

        const first = await ship(client, w, linesOf(w, [0]), { customerAgreementNote: ' agreed by phone ' });
        expect(await shipmentRow(client, first)).toMatchObject({
          customer_agreed_by: w.staff,
          customer_agreement_note: 'agreed by phone',
        });
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('InFulfillment');
        expect((await reservationsOf(client, w.order.itemIds[1]))[0]).toMatchObject({ status: 'Active' });

        await refused(ship(client, w, linesOf(w, [1]), { customerAgreementNote: 'again' }), 'agreement_not_needed');
        await ship(client, w, linesOf(w, [1]));
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('OutForDelivery');
      });
    });

    it('needs the agreement when a held line stays behind', async () => {
      await inTransaction(async (client) => {
        const w = await world(client);
        await reviewAndPackLine(client, w.staff, w.order.itemIds[0]);
        await recordPick(client, w.staff, w.order.itemIds[1], 0, 'none on the shelf');
        await refused(ship(client, w, linesOf(w, [0])), 'agreement_required');
        await ship(client, w, linesOf(w, [0]), { customerAgreementNote: 'rest later' });
        expect(await lineStatus(client, w.order.itemIds[1])).toBe('Held');
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('InFulfillment');
      });
    });

    it('refuses each bad request and writes nothing', async () => {
      await inTransaction(async (client) => {
        const w = await world(client, [2, 1, 1]);
        const [packed, unreviewed, held] = w.order.itemIds;
        await reviewAndPackLine(client, w.staff, packed);
        await recordPick(client, w.staff, unreviewed, 1);
        await recordPick(client, w.staff, held, 0, 'none');
        const before = await balance(client, w.variants[0].inventoryId);
        const agreed = { customerAgreementNote: 'ok' };

        await refused(ship(client, w, [{ orderItemId: packed, quantity: 2 }], { courier: '  ' }), 'courier_required');
        await refused(ship(client, w, []), 'shipment_lines_invalid');
        await refused(
          ship(client, w, [{ orderItemId: packed, quantity: 2 }, { orderItemId: packed, quantity: 2 }], agreed),
          'shipment_lines_invalid',
        );
        await refused(ship(client, w, [{ orderItemId: packed, quantity: 1 }], agreed), 'shipment_quantity_mismatch');
        await refused(ship(client, w, [{ orderItemId: packed, quantity: 3 }], agreed), 'shipment_quantity_mismatch');
        await refused(ship(client, w, [{ orderItemId: unreviewed, quantity: 1 }], agreed), 'line_not_reviewed');
        await refused(ship(client, w, [{ orderItemId: held, quantity: 1 }], agreed), 'line_not_open');

        const other = await world(client);
        await asApp(client, w.store.id);
        await refused(ship(client, w, [{ orderItemId: other.order.itemIds[0], quantity: 2 }], agreed), 'line_not_found');

        expect(await counts(client, w.order.orderId)).toEqual({ shipments: 0, items: 0, movements: 0 });
        expect(await balance(client, w.variants[0].inventoryId)).toEqual(before);
      });
    });

    it('refuses a reviewed line that is not packed', async () => {
      await inTransaction(async (client) => {
        const w = await world(client, [1]);
        const line = w.order.itemIds[0];
        await recordPick(client, w.staff, line, 1);
        await client.query('SELECT review_line($1, $2)', [line, w.staff]);
        await refused(ship(client, w, [{ orderItemId: line, quantity: 1 }]), 'line_not_packed');
      });
    });

    it('refuses an order that is not in fulfillment, and a shipped line', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client, [1]);
        await ship(client, w, [{ orderItemId: w.order.itemIds[0], quantity: 1 }]);
        await refused(ship(client, w, [{ orderItemId: w.order.itemIds[0], quantity: 1 }]), 'order_not_in_fulfillment');
      });
    });

    it('lets exactly one of two concurrent handovers of one line win, and stock falls once', async () => {
      const setup = await committed(async (client) => {
        const w = await packedWorld(client, [1]);
        return w;
      });
      const results = await Promise.allSettled(
        [0, 1].map(() =>
          committed(async (client) => {
            await asApp(client, setup.store.id);
            await ship(client, setup, [{ orderItemId: setup.order.itemIds[0], quantity: 1 }]);
          }),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const client = await getPool().connect();
      try {
        expect(await balance(client, setup.variants[0].inventoryId)).toEqual({ physical: 4, reserved: 0, available: 4 });
        expect(await counts(client, setup.order.orderId)).toEqual({ shipments: 1, items: 1, movements: 1 });
      } finally {
        client.release();
      }
    });

    it('guards the records on their own: whole lines, one shipment each, frozen handover facts', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client, [2, 1]);
        const id = await ship(client, w, linesOf(w, [0]), { customerAgreementNote: 'ok' });
        const second = await client.query<{ id: string }>(
          `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by)
           VALUES ($1, $2, 'Other', $3) RETURNING id`,
          [w.store.id, w.order.orderId, w.staff],
        );
        await expectPgError(
          attempt(
            client,
            'INSERT INTO shipment_items (store_id, shipment_id, order_item_id, quantity) VALUES ($1, $2, $3, 2)',
            [w.store.id, second.rows[0].id, w.order.itemIds[0]],
          ),
          '23505',
          'shipment_items_store_id_order_item_id_key',
        );
        await expectPgError(
          attempt(
            client,
            'INSERT INTO shipment_items (store_id, shipment_id, order_item_id, quantity) VALUES ($1, $2, $3, 2)',
            [w.store.id, second.rows[0].id, w.order.itemIds[1]],
          ),
          '23514',
          'shipment_items_line_quantity',
        );
        await expectPgError(
          attempt(client, 'UPDATE shipment_items SET quantity = 1 WHERE shipment_id = $1', [id]),
          '42501',
        );
        await expectPgError(
          attempt(client, `UPDATE shipments SET shipping_company = 'Changed' WHERE id = $1`, [id]),
          '23514',
          'shipments_record_rules',
        );
        await expectPgError(
          attempt(client, `UPDATE shipments SET handed_over_at = now() - interval '1 day' WHERE id = $1`, [id]),
          '23514',
          'shipments_record_rules',
        );
        await expectPgError(
          attempt(client, `UPDATE shipments SET shipping_company = '  ' WHERE id = $1`, [second.rows[0].id]),
          '23514',
        );
      });
    });
  });

  describe('delivered or failed (US3, research.md R7)', () => {
    async function handedOver(client: PoolClient, quantities = [1]) {
      const w = await packedWorld(client, quantities);
      const id = await ship(
        client,
        w,
        w.order.itemIds.map((line, index) => ({ orderItemId: line, quantity: quantities[index] })),
      );
      return { w, id };
    }

    it('records each allowed move with who and when, moves no stock, and delivers the order', async () => {
      await inTransaction(async (client) => {
        const { w, id } = await handedOver(client);
        const before = await balance(client, w.variants[0].inventoryId);

        await setShipmentStatus(client, w.owner, id, 'Failed');
        expect(await shipmentRow(client, id)).toMatchObject({ status: 'Failed', status_updated_by: w.owner });
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('OutForDelivery');

        await setShipmentStatus(client, w.staff, id, 'Delivered');
        expect(await shipmentRow(client, id)).toMatchObject({ status: 'Delivered', status_updated_by: w.staff });
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('Delivered');
        expect(await balance(client, w.variants[0].inventoryId)).toEqual(before);
        expect(await counts(client, w.order.orderId)).toMatchObject({ movements: 1 });
        // One test transaction: the rows share a time, so their order is not asserted.
        const moves = await history(client, w.order.orderId, 'Shipment');
        expect(moves).toHaveLength(3);
        expect(moves).toEqual(
          expect.arrayContaining([
            { field: 'status', old_status: null, new_status: 'HandedOver' },
            { field: 'status', old_status: 'HandedOver', new_status: 'Failed' },
            { field: 'status', old_status: 'Failed', new_status: 'Delivered' },
          ]),
        );
        const { rows } = await client.query<{ collection_status: string }>(
          'SELECT collection_status FROM orders WHERE id = $1',
          [w.order.orderId],
        );
        expect(rows[0].collection_status).toBe('Pending');
      });
    });

    it('refuses every other move', async () => {
      await inTransaction(async (client) => {
        const { w, id } = await handedOver(client);
        await setShipmentStatus(client, w.staff, id, 'Failed');
        await refused(setShipmentStatus(client, w.staff, id, 'Failed'), 'shipment_status_not_allowed');
        await setShipmentStatus(client, w.staff, id, 'Delivered');
        await refused(setShipmentStatus(client, w.staff, id, 'Delivered'), 'shipment_status_not_allowed');
        await refused(setShipmentStatus(client, w.staff, id, 'Failed'), 'shipment_status_not_allowed');
        await expectPgError(
          attempt(client, `UPDATE shipments SET status = 'HandedOver' WHERE id = $1`, [id]),
          '23514',
          'shipments_record_rules',
        );
      });
    });

    it('keeps an order with a line left in fulfillment after its first shipment is delivered', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client);
        const first = await ship(client, w, linesOf(w, [0]), { customerAgreementNote: 'ok' });
        await setShipmentStatus(client, w.staff, first, 'Delivered');
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('InFulfillment');

        const second = await ship(client, w, linesOf(w, [1]));
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('OutForDelivery');
        await setShipmentStatus(client, w.staff, second, 'Delivered');
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('Delivered');
      });
    });

    it('answers shipment_not_found for another store’s shipment', async () => {
      await inTransaction(async (client) => {
        const { id } = await handedOver(client);
        const other = await world(client);
        await asApp(client, other.store.id);
        await refused(setShipmentStatus(client, other.staff, id, 'Delivered'), 'shipment_not_found');
      });
    });
  });

  describe('cancellation until delivery (US4, research.md R8, R9)', () => {
    it('cancels after a partial shipment: unshipped released once, shipped kept, shipment flagged, no restock', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client);
        const id = await ship(client, w, linesOf(w, [0]), { customerAgreementNote: 'ok' });
        const shippedBefore = await balance(client, w.variants[0].inventoryId);

        await cancelOrder(client, w.owner, w.order.orderId);

        expect((await orderRow(client, w.order.orderId)).order_status).toBe('Cancelled');
        expect(await lineStatus(client, w.order.itemIds[0])).toBe('Shipped');
        expect(await lineStatus(client, w.order.itemIds[1])).toBe('Cancelled');
        expect((await reservationsOf(client, w.order.itemIds[0]))[0]).toMatchObject({ status: 'Consumed' });
        expect((await reservationsOf(client, w.order.itemIds[1]))[0]).toMatchObject({ status: 'Released' });
        expect(await balance(client, w.variants[0].inventoryId)).toEqual(shippedBefore);
        expect(await balance(client, w.variants[1].inventoryId)).toEqual({ physical: 5, reserved: 0, available: 5 });
        expect(await shipmentRow(client, id)).toMatchObject({ cancellation_requested: true });
        expect(await history(client, w.order.orderId, 'Shipment')).toContainEqual({
          field: 'cancellation_requested',
          old_status: 'false',
          new_status: 'true',
        });
        expect(await counts(client, w.order.orderId)).toMatchObject({ movements: 1 });

        await refused(cancelOrder(client, w.owner, w.order.orderId), 'order_already_cancelled');
        expect((await reservationsOf(client, w.order.itemIds[1])).filter((r) => r.status === 'Released')).toHaveLength(1);

        // The record can still be completed; the order stays Cancelled and stock stays put.
        await setShipmentStatus(client, w.staff, id, 'Failed');
        await setShipmentStatus(client, w.staff, id, 'Delivered');
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('Cancelled');
        expect(await balance(client, w.variants[0].inventoryId)).toEqual(shippedBefore);
        await expectPgError(
          attempt(client, 'UPDATE shipments SET cancellation_requested = false WHERE id = $1', [id]),
          '23514',
          'shipments_record_rules',
        );
      });
    });

    it('cancels an OutForDelivery order with a failed shipment', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client, [1]);
        const id = await ship(client, w, [{ orderItemId: w.order.itemIds[0], quantity: 1 }]);
        await setShipmentStatus(client, w.staff, id, 'Failed');
        await cancelOrder(client, w.owner, w.order.orderId);
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('Cancelled');
        expect(await shipmentRow(client, id)).toMatchObject({ status: 'Failed', cancellation_requested: true });
        expect(await balance(client, w.variants[0].inventoryId)).toEqual({ physical: 4, reserved: 0, available: 4 });
      });
    });

    it('refuses to cancel once a shipment is delivered; the remaining line is cancelled on its own (E-21)', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client);
        const id = await ship(client, w, linesOf(w, [0]), { customerAgreementNote: 'ok' });
        await setShipmentStatus(client, w.staff, id, 'Delivered');
        await refused(cancelOrder(client, w.owner, w.order.orderId), 'order_delivered');

        await cancelLine(client, w.owner, w.order.itemIds[1], { reason: 'customer changed mind' });
        expect(await lineStatus(client, w.order.itemIds[1])).toBe('Cancelled');
        expect((await reservationsOf(client, w.order.itemIds[1]))[0]).toMatchObject({ status: 'Released' });
        // Last line cancelled after every shipment was delivered: straight to Delivered.
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('Delivered');
        await refused(cancelOrder(client, w.owner, w.order.orderId), 'order_delivered');
      });
    });

    it('moves the order to OutForDelivery when the last unshipped line is cancelled after a shipment', async () => {
      await inTransaction(async (client) => {
        const w = await packedWorld(client);
        await ship(client, w, linesOf(w, [0]), { customerAgreementNote: 'ok' });
        await cancelLine(client, w.owner, w.order.itemIds[1], { reason: 'out of stock' });
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('OutForDelivery');
      });
    });

    it('cancels an Open line of a Ready order, and the last line cancels the order', async () => {
      await inTransaction(async (client) => {
        await client.query('RESET ROLE');
        const store = await createStore(client);
        const owner = await createUser(client);
        const a = await createVariantWithStock(client, store, { physical: 5 });
        const b = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, {
          lines: [
            { variantId: a.variantId, quantity: 1 },
            { variantId: b.variantId, quantity: 2 },
          ],
        });
        await confirmOrder(client, owner, order.orderId);
        await asApp(client, store.id);

        await refused(cancelLine(client, owner, order.itemIds[0], { reason: '  ' }), 'reason_required');
        await cancelLine(client, owner, order.itemIds[0], { reason: 'not wanted' });
        expect((await orderRow(client, order.orderId)).order_status).toBe('Ready');
        expect(await balance(client, a.inventoryId)).toEqual({ physical: 5, reserved: 0, available: 5 });
        await refused(cancelLine(client, owner, order.itemIds[0], { reason: 'again' }), 'line_not_open');

        await cancelLine(client, owner, order.itemIds[1], { reason: 'nothing left' });
        expect((await orderRow(client, order.orderId)).order_status).toBe('Cancelled');
        expect(await balance(client, b.inventoryId)).toEqual({ physical: 5, reserved: 0, available: 5 });
      });
    });

    it('refuses a line cancel before Ready and after the order left', async () => {
      await inTransaction(async (client) => {
        await client.query('RESET ROLE');
        const store = await createStore(client);
        const owner = await createUser(client);
        const v = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, {
          lines: [
            { variantId: v.variantId, quantity: 1 },
            { variantId: v.variantId, quantity: 1 },
          ],
        });
        await asApp(client, store.id);
        await refused(cancelLine(client, owner, order.itemIds[0], { reason: 'x' }), 'line_cancel_not_allowed');

        const w = await packedWorld(client, [1]);
        await ship(client, w, [{ orderItemId: w.order.itemIds[0], quantity: 1 }]);
        await refused(cancelLine(client, w.owner, w.order.itemIds[0], { reason: 'x' }), 'line_cancel_not_allowed');
      });
    });

    it('lets week 9’s held-line cancel after a partial shipment move the order to OutForDelivery', async () => {
      await inTransaction(async (client) => {
        const w = await world(client);
        await reviewAndPackLine(client, w.staff, w.order.itemIds[0]);
        await recordPick(client, w.staff, w.order.itemIds[1], 0, 'none on the shelf');
        await resolveHeldLine(client, w.owner, w.order.itemIds[1], { kind: 'partial', note: 'rest later' });
        await ship(client, w, linesOf(w, [0]), { customerAgreementNote: 'rest later' });

        await resolveHeldLine(client, w.owner, w.order.itemIds[1], { kind: 'cancel', reason: 'never arrived' });
        expect(await lineStatus(client, w.order.itemIds[1])).toBe('Cancelled');
        expect((await orderRow(client, w.order.orderId)).order_status).toBe('OutForDelivery');
      });
    });

    it('serialises a cancellation and a handover of one order; stock ends consistent', async () => {
      const setup = await committed(async (client) => packedWorld(client, [1]));
      await Promise.allSettled([
        committed(async (client) => {
          await asApp(client, setup.store.id);
          await ship(client, setup, [{ orderItemId: setup.order.itemIds[0], quantity: 1 }]);
        }),
        committed(async (client) => {
          await asApp(client, setup.store.id);
          await cancelOrder(client, setup.owner, setup.order.orderId);
        }),
      ]);
      const client = await getPool().connect();
      try {
        const stock = await balance(client, setup.variants[0].inventoryId);
        const shipped = (await counts(client, setup.order.orderId)).movements === 1;
        // Either it left (4/0) and was then cancelled without restock, or it was released first (5/0).
        expect(stock).toEqual(shipped ? { physical: 4, reserved: 0, available: 4 } : { physical: 5, reserved: 0, available: 5 });
        expect((await orderRow(client, setup.order.orderId)).order_status).toBe('Cancelled');
      } finally {
        client.release();
      }
    });
  });
});
