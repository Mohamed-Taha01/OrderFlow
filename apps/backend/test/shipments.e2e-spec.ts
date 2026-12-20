import {
  type CourierSuggestions,
  type OrderDetail,
  orderActions,
  PERMISSION_KEYS,
  type ShipmentActionResult,
  type ShippingView,
} from '@orderflow/shared';
import { employeeOf, ownerWithStore } from './support/accounts';
import { bootApp, type TestApp } from './support/app';
import { handOver, handOverRequest, packedOrder, shipmentStatusRequest, shippingVariant } from './support/shipping';

/**
 * specs/010-shipping-tracking contracts/http-api.md § ShipmentsAdminController:
 * handover, delivery or failure, and courier suggestions, against the real
 * database as orderflow_api.
 */

type Owner = Awaited<ReturnType<typeof ownerWithStore>>;

describe('Shipments (e2e)', () => {
  let t: TestApp;
  let owner: Owner;

  beforeAll(async () => {
    t = await bootApp();
    owner = await ownerWithStore(t);
  });

  afterAll(async () => {
    await t.close();
  });

  async function stock(variantId: string): Promise<{ physical: number; reserved: number }> {
    const { rows } = await t.db.query<{ physical: number; reserved: number }>(
      'SELECT physical_quantity AS physical, reserved_quantity AS reserved FROM inventory WHERE variant_id = $1',
      [variantId],
    );
    return rows[0];
  }

  async function deniedFor(userId: string, key: string): Promise<number> {
    const { rows } = await t.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM permission_denials WHERE user_id = $1 AND permission_key = $2',
      [userId, key],
    );
    return rows[0].n;
  }

  const variant = (physical = 10) => shippingVariant(t, owner.storeId, physical);

  describe('handover (US1)', () => {
    it('hands over a partial shipment with the agreement and answers with the fresh view', async () => {
      const shipped = await variant(5);
      const behind = await variant(5);
      const order = await packedOrder(t, owner.agent, owner.storeId, [
        { variantId: shipped, quantity: 2 },
        { variantId: behind, quantity: 1 },
      ], [0]);

      const view = await owner.agent.get(`/api/admin/shipments/orders/${order.id}`);
      expect(view.status).toBe(200);
      expect(view.headers['cache-control']).toBe('no-store');
      expect((view.body as ShippingView).lines.map((line) => line.shippable)).toEqual([true, false]);

      const response = await handOverRequest(owner.agent, order.id, {
        courier: '  بوسطة  ',
        trackingNumber: ' BST-1 ',
        lines: [{ orderItemId: order.lineIds[0], quantity: 2 }],
        customerAgreementNote: 'العميل وافق',
      });
      expect(response.status).toBe(200);
      const result = response.body as ShipmentActionResult;
      expect(result.outcome).toBe('handed_over');
      expect(result.shipping.orderStatus).toBe('InFulfillment');
      expect(result.shipping.lines.map((line) => line.lineStatus)).toEqual(['Shipped', 'Open']);
      expect(result.shipping.shipments).toHaveLength(1);
      expect(result.shipping.shipments[0]).toMatchObject({
        id: result.shipmentId,
        status: 'HandedOver',
        courier: 'بوسطة',
        trackingNumber: 'BST-1',
        handedOverBy: { email: owner.email },
        customerAgreement: { note: 'العميل وافق', by: { email: owner.email } },
        cancellationRequested: false,
        recipient: { recipientName: 'منى أحمد', phone: '+201012345678' },
        lines: [{ orderItemId: order.lineIds[0], quantity: 2 }],
      });
      expect(await stock(shipped)).toEqual({ physical: 3, reserved: 0 });
      expect(await stock(behind)).toEqual({ physical: 5, reserved: 1 });
    });

    it('answers field codes with 400 and writes nothing', async () => {
      const v = await variant();
      const order = await packedOrder(t, owner.agent, owner.storeId, [
        { variantId: v, quantity: 1 },
        { variantId: v, quantity: 1 },
      ], [0]);
      const line = { orderItemId: order.lineIds[0], quantity: 1 };

      const blank = await handOverRequest(owner.agent, order.id, { courier: '   ', lines: [line] });
      expect(blank.status).toBe(400);
      expect(blank.body).toMatchObject({ code: 'invalid_input', fields: { courier: expect.any(String) } });

      const noLines = await handOverRequest(owner.agent, order.id, { courier: 'J&T', lines: [] });
      expect(noLines.body).toMatchObject({ code: 'invalid_input', fields: { lines: 'invalid' } });

      const twice = await handOverRequest(owner.agent, order.id, { courier: 'J&T', lines: [line, line] });
      expect(twice.body).toMatchObject({ code: 'invalid_input', fields: { lines: 'invalid' } });

      const part = await handOverRequest(owner.agent, order.id, {
        courier: 'J&T',
        lines: [{ ...line, quantity: 2 }],
        customerAgreementNote: 'ok',
      });
      expect(part.body).toMatchObject({ code: 'invalid_input', fields: { lines: 'quantity_mismatch' } });

      const noNote = await handOverRequest(owner.agent, order.id, { courier: 'J&T', lines: [line] });
      expect(noNote.status).toBe(400);
      expect(noNote.body).toMatchObject({ code: 'invalid_input', fields: { customerAgreementNote: 'required' } });

      const { rows } = await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM shipments WHERE order_id = $1', [
        order.id,
      ]);
      expect(rows[0].n).toBe(0);
      expect(await stock(v)).toEqual({ physical: 10, reserved: 2 });
    });

    it('refuses a note when nothing stays behind, and unpacked or foreign lines', async () => {
      const v = await variant();
      const order = await packedOrder(t, owner.agent, owner.storeId, [
        { variantId: v, quantity: 1 },
        { variantId: v, quantity: 1 },
      ], [0]);
      const all = [
        { orderItemId: order.lineIds[0], quantity: 1 },
        { orderItemId: order.lineIds[1], quantity: 1 },
      ];
      const unpacked = await handOverRequest(owner.agent, order.id, { courier: 'J&T', lines: all });
      expect(unpacked.status).toBe(409);
      expect(unpacked.body.code).toBe('line_not_reviewed');

      const other = await packedOrder(t, owner.agent, owner.storeId, [{ variantId: v, quantity: 1 }]);
      const foreign = await handOverRequest(owner.agent, order.id, {
        courier: 'J&T',
        lines: [{ orderItemId: other.lineIds[0], quantity: 1 }],
        customerAgreementNote: 'x',
      });
      expect(foreign.status).toBe(404);
      expect(foreign.body.code).toBe('line_not_found');

      const extra = await handOverRequest(owner.agent, other.id, {
        courier: 'J&T',
        lines: [{ orderItemId: other.lineIds[0], quantity: 1 }],
        customerAgreementNote: 'لا داعي',
      });
      expect(extra.status).toBe(400);
      expect(extra.body).toMatchObject({ fields: { customerAgreementNote: 'not_needed' } });

      const done = await handOver(owner.agent, other.id, [{ orderItemId: other.lineIds[0], quantity: 1 }]);
      expect(done.shipping.orderStatus).toBe('OutForDelivery');
      const again = await handOverRequest(owner.agent, other.id, {
        courier: 'J&T',
        lines: [{ orderItemId: other.lineIds[0], quantity: 1 }],
      });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('order_not_in_fulfillment');
    });

    it('answers 404 for an unknown or malformed order', async () => {
      const missing = await owner.agent.get('/api/admin/shipments/orders/00000000-0000-4000-8000-000000000000');
      expect(missing.status).toBe(404);
      expect(missing.body.code).toBe('order_not_found');
      const malformed = await handOverRequest(owner.agent, 'nope', {
        courier: 'J&T',
        lines: [{ orderItemId: '00000000-0000-4000-8000-000000000000', quantity: 1 }],
      });
      expect(malformed.status).toBe(404);
    });

    it('refuses without shipping.handover with 403 and one denial row, and a disabled member', async () => {
      const v = await variant();
      const order = await packedOrder(t, owner.agent, owner.storeId, [{ variantId: v, quantity: 1 }]);
      const clerk = await employeeOf(t, owner, ['shipping.update']);
      const view = await clerk.agent.get(`/api/admin/shipments/orders/${order.id}`);
      expect(view.status).toBe(200);
      const refused = await handOverRequest(clerk.agent, order.id, {
        courier: 'J&T',
        lines: [{ orderItemId: order.lineIds[0], quantity: 1 }],
      });
      expect(refused.status).toBe(403);
      expect(await deniedFor(clerk.userId, 'shipping.handover')).toBe(1);

      const shipper = await employeeOf(t, owner, ['shipping.handover']);
      await owner.agent.patch(`/api/admin/members/${shipper.membershipId}`).send({ status: 'Disabled' }).expect(200);
      const disabled = await handOverRequest(shipper.agent, order.id, {
        courier: 'J&T',
        lines: [{ orderItemId: order.lineIds[0], quantity: 1 }],
      });
      expect(disabled.status).toBe(403);
      expect(disabled.body.code).toBe('member_disabled');
      expect(await stock(v)).toEqual({ physical: 10, reserved: 1 });
    });

    it('suggests this store’s couriers, distinct, the most recent first', async () => {
      const v = await variant(20);
      for (const courier of ['Aramex', 'J&T', 'Aramex']) {
        const order = await packedOrder(t, owner.agent, owner.storeId, [{ variantId: v, quantity: 1 }]);
        await handOver(owner.agent, order.id, [{ orderItemId: order.lineIds[0], quantity: 1 }], { courier });
      }
      const other = await ownerWithStore(t);
      const ov = await shippingVariant(t, other.storeId);
      const elsewhere = await packedOrder(t, other.agent, other.storeId, [{ variantId: ov, quantity: 1 }]);
      await handOver(other.agent, elsewhere.id, [{ orderItemId: elsewhere.lineIds[0], quantity: 1 }], {
        courier: 'Other store courier',
      });

      const response = await owner.agent.get('/api/admin/shipments/couriers');
      expect(response.status).toBe(200);
      const { items } = response.body as CourierSuggestions;
      expect(items.slice(0, 2)).toEqual(['Aramex', 'J&T']);
      expect(new Set(items).size).toBe(items.length);
      expect(items).not.toContain('Other store courier');
    });
  });

  describe('delivery or failure (US3)', () => {
    it('moves HandedOver → Failed → Delivered with no stock change, and the order to Delivered', async () => {
      const v = await variant(3);
      const order = await packedOrder(t, owner.agent, owner.storeId, [{ variantId: v, quantity: 1 }]);
      const { shipmentId } = await handOver(owner.agent, order.id, [{ orderItemId: order.lineIds[0], quantity: 1 }]);

      const failed = await shipmentStatusRequest(owner.agent, shipmentId, 'Failed');
      expect(failed.status).toBe(200);
      expect((failed.body as ShipmentActionResult).outcome).toBe('failed');
      expect((failed.body as ShipmentActionResult).shipping.orderStatus).toBe('OutForDelivery');
      expect(await stock(v)).toEqual({ physical: 2, reserved: 0 });

      const delivered = await shipmentStatusRequest(owner.agent, shipmentId, 'Delivered');
      expect(delivered.status).toBe(200);
      const result = delivered.body as ShipmentActionResult;
      expect(result.outcome).toBe('delivered');
      expect(result.shipping.orderStatus).toBe('Delivered');
      expect(result.shipping.shipments[0]).toMatchObject({
        status: 'Delivered',
        statusUpdatedBy: { email: owner.email },
      });
      expect(await stock(v)).toEqual({ physical: 2, reserved: 0 });

      const again = await shipmentStatusRequest(owner.agent, shipmentId, 'Failed');
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('shipment_status_not_allowed');

      // Scenario 9, last sentence (specs/012-release-candidate T037): after
      // Delivered, the cancel action is gone, and a cancel sent anyway is refused.
      const detail = (await owner.agent.get(`/api/admin/orders/${order.id}`).expect(200)).body as OrderDetail;
      expect(detail.hasDeliveredShipment).toBe(true);
      const state = {
        orderStatus: detail.orderStatus,
        depositStatus: detail.deposit.status,
        confirmed: detail.contact.confirmed,
        hasDeliveredShipment: detail.hasDeliveredShipment,
      };
      expect(orderActions(state, PERMISSION_KEYS).has('cancel')).toBe(false);
      const cancel = await owner.agent
        .post(`/api/admin/orders/${order.id}/cancel`)
        .send({ expectedUpdatedAt: detail.updatedAt, reason: 'too late' });
      expect(cancel.status).toBe(409);
      const after = (await owner.agent.get(`/api/admin/orders/${order.id}`).expect(200)).body as OrderDetail;
      expect(after.orderStatus).toBe('Delivered');
      expect(await stock(v)).toEqual({ physical: 2, reserved: 0 });
    });

    it('refuses an unknown status with 400, a foreign id with 404, and a member without shipping.update with 403', async () => {
      const v = await variant();
      const order = await packedOrder(t, owner.agent, owner.storeId, [{ variantId: v, quantity: 1 }]);
      const { shipmentId } = await handOver(owner.agent, order.id, [{ orderItemId: order.lineIds[0], quantity: 1 }]);

      expect((await shipmentStatusRequest(owner.agent, shipmentId, 'HandedOver')).status).toBe(400);

      const other = await ownerWithStore(t);
      const foreign = await shipmentStatusRequest(other.agent, shipmentId, 'Delivered');
      expect(foreign.status).toBe(404);
      expect(foreign.body.code).toBe('shipment_not_found');
      expect((await shipmentStatusRequest(owner.agent, 'nope', 'Delivered')).status).toBe(404);

      const shipper = await employeeOf(t, owner, ['shipping.handover']);
      const refused = await shipmentStatusRequest(shipper.agent, shipmentId, 'Delivered');
      expect(refused.status).toBe(403);
      expect(await deniedFor(shipper.userId, 'shipping.update')).toBe(1);
    });
  });
});
