import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  type CourierSuggestions,
  type HandOverBody,
  handOverSchema,
  type ShipmentActionResult,
  type ShipmentStatusUpdateBody,
  shipmentStatusUpdateSchema,
  type ShippingView,
} from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequireAnyPermission, RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiError } from '../../common/errors/api-error';
import { shipmentNotFound } from './shipments.errors';
import { ShipmentsService } from './shipments.service';

/** A malformed id is a missing record, as an id from another store. */
const ORDER_ID = new ParseUUIDPipe({
  exceptionFactory: () => new ApiError(404, 'order_not_found', 'Order not found.'),
});
const SHIPMENT_ID = new ParseUUIDPipe({ exceptionFactory: () => shipmentNotFound() });

/**
 * `/api/admin/shipments` (specs/010-shipping-tracking contracts/http-api.md).
 * Every route needs an active member, takes the store from `@Member()`, and
 * names its permission box: `shipping.handover` hands over, `shipping.update`
 * records delivery or failure. Never shares a controller with a public route.
 */
@Controller('admin/shipments')
export class ShipmentsAdminController {
  constructor(private readonly shipments: ShipmentsService) {}

  /** Courier names this store used, for the handover form's suggestions. */
  @Get('couriers')
  @RequirePermission('shipping.handover')
  @Header('Cache-Control', 'no-store')
  couriers(@Member() member: CurrentMember): Promise<CourierSuggestions> {
    return this.shipments.couriers(member);
  }

  @Get('orders/:orderId')
  @RequireAnyPermission('shipping.handover', 'shipping.update')
  @Header('Cache-Control', 'no-store')
  shipping(@Member() member: CurrentMember, @Param('orderId', ORDER_ID) orderId: string): Promise<ShippingView> {
    return this.shipments.shippingView(member, orderId);
  }

  /** Create a shipment and hand it to the courier, in one transaction (E-21). */
  @Post('orders/:orderId')
  @RequirePermission('shipping.handover')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  handOver(
    @Member() member: CurrentMember,
    @Param('orderId', ORDER_ID) orderId: string,
    @Body({ schema: handOverSchema }) body: HandOverBody,
  ): Promise<ShipmentActionResult> {
    return this.shipments.handOver(member, orderId, body);
  }

  /** `Delivered` or `Failed`; stock never moves (§6.3). */
  @Post(':shipmentId/status')
  @RequirePermission('shipping.update')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  setStatus(
    @Member() member: CurrentMember,
    @Param('shipmentId', SHIPMENT_ID) shipmentId: string,
    @Body({ schema: shipmentStatusUpdateSchema }) body: ShipmentStatusUpdateBody,
  ): Promise<ShipmentActionResult> {
    return this.shipments.setStatus(member, shipmentId, body);
  }
}
