import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type {
  CourierSuggestions,
  HandOverBody,
  ShipmentActionResult,
  ShipmentOutcome,
  ShipmentStatusUpdateBody,
  ShippingView,
} from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { ApiError } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { Prisma } from '../../generated/prisma/client';
import { FulfillmentService } from '../fulfillment/fulfillment.service';
import { OrderRegisterService } from '../orders/order-register.service';
import { isShippingStale, shipmentNotFound, shippingRefusal } from './shipments.errors';

/** At most this many courier names are suggested (research.md R14). */
const COURIER_SUGGESTIONS = 20;

const orderNotFound = () => new ApiError(HttpStatus.NOT_FOUND, 'order_not_found', 'Order not found.');

/** What `hand_over_shipment` and `set_shipment_status` return (contracts/database.md). */
interface FunctionResult {
  outcome: ShipmentOutcome;
  shipmentId: string;
}

/**
 * Handover, delivery or failure, and courier suggestions
 * (specs/010-shipping-tracking research.md R10). The database functions
 * decide and record; this service runs one inside `withTenant`, maps its
 * refusal, and answers with the shipping view as it now stands. Orders are
 * read through `OrderRegisterService`, week-9 agreements through
 * `FulfillmentService`; `shipments` is this module's own table.
 */
@Injectable()
export class ShipmentsService {
  constructor(
    private readonly tenant: TenantService,
    private readonly register: OrderRegisterService,
    private readonly fulfillment: FulfillmentService,
  ) {}

  async shippingView(member: CurrentMember, orderId: string): Promise<ShippingView> {
    const view = await this.tenant.withTenant(member.storeId, (tx) => this.shippingIn(tx, member.storeId, orderId));
    if (!view) throw orderNotFound();
    return view;
  }

  /** One shipment of whole, packed lines, handed to the courier (§7.7, §7.8). */
  handOver(member: CurrentMember, orderId: string, body: HandOverBody): Promise<ShipmentActionResult> {
    const lines = JSON.stringify(body.lines);
    return this.run(member, orderId, () => Prisma.sql`SELECT hand_over_shipment(
      ${orderId}::uuid, ${member.userId}::uuid, ${body.courier}, ${body.trackingNumber},
      ${lines}::jsonb, ${body.customerAgreementNote}, ${body.expectedUpdatedAt ?? null}::timestamptz) AS result`);
  }

  /** `Delivered` or `Failed` (§6.3). Stock never moves here. */
  async setStatus(member: CurrentMember, shipmentId: string, body: ShipmentStatusUpdateBody): Promise<ShipmentActionResult> {
    const shipment = await this.tenant.withTenant(member.storeId, (tx) =>
      tx.shipment.findUnique({ where: { storeId_id: { storeId: member.storeId, id: shipmentId } }, select: { orderId: true } }),
    );
    if (!shipment) throw shipmentNotFound();
    return this.run(member, shipment.orderId, () => Prisma.sql`SELECT set_shipment_status(
      ${shipmentId}::uuid, ${member.userId}::uuid, ${body.status}::shipment_status,
      ${body.expectedUpdatedAt ?? null}::timestamptz) AS result`);
  }

  /** Names this store has used, the most recent first (research.md R14). */
  couriers(member: CurrentMember): Promise<CourierSuggestions> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const rows = await tx.$queryRaw<{ name: string }[]>`
        SELECT shipping_company AS name
          FROM shipments
         WHERE store_id = ${member.storeId}::uuid
         GROUP BY shipping_company
         ORDER BY max(handed_over_at) DESC, shipping_company ASC
         LIMIT ${COURIER_SUGGESTIONS}`;
      return { items: rows.map((row) => row.name) };
    });
  }

  /**
   * Runs one function in the store's transaction and reads the view it
   * leaves. A refusal rolls everything back; `order_stale` answers with the
   * current view, read afresh.
   */
  private async run(
    member: CurrentMember,
    orderId: string,
    statement: () => Prisma.Sql,
  ): Promise<ShipmentActionResult> {
    try {
      return await this.tenant.withTenant(member.storeId, async (tx: Tx) => {
        const [{ result }] = await tx.$queryRaw<{ result: FunctionResult }[]>(statement());
        const shipping = await this.shippingIn(tx, member.storeId, orderId);
        if (!shipping) throw orderNotFound();
        return { outcome: result.outcome, shipmentId: result.shipmentId, shipping };
      });
    } catch (error) {
      if (isShippingStale(error)) {
        throw new HttpException(
          {
            code: 'order_stale',
            message: 'The order changed since it was opened.',
            shipping: await this.shippingView(member, orderId),
          },
          HttpStatus.CONFLICT,
        );
      }
      throw shippingRefusal(error) ?? error;
    }
  }

  private async shippingIn(tx: Tx, storeId: string, orderId: string): Promise<ShippingView | null> {
    const order = await this.register.detailIn(tx, storeId, orderId);
    if (!order) return null;
    const notes = await this.fulfillment.partialAgreementNotes(
      tx,
      storeId,
      order.lines.map((line) => line.id),
    );
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderStatus: order.orderStatus,
      badge: order.badge,
      updatedAt: order.updatedAt,
      lines: order.lines.map((line) => ({
        orderItemId: line.id,
        productName: line.productName,
        sku: line.sku,
        size: line.size,
        color: line.color,
        quantity: line.quantity,
        lineStatus: line.lineStatus,
        reviewed: line.reviewed,
        packed: line.packed,
        shippable: order.orderStatus === 'InFulfillment' && line.lineStatus === 'Open' && line.packed,
        partialAgreementNote: notes.get(line.id) ?? null,
      })),
      shipments: order.shipments,
    };
  }
}
