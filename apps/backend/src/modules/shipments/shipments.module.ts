import { Module } from '@nestjs/common';
import { FulfillmentModule } from '../fulfillment/fulfillment.module';
import { OrdersModule } from '../orders/orders.module';
import { MembersModule } from '../stores/members.module';
import { StoresModule } from '../stores/stores.module';
import { ShipmentsAdminController } from './shipments.admin.controller';
import { ShipmentsService } from './shipments.service';
import { TrackingPublicController } from './tracking.public.controller';
import { TrackingService } from './tracking.service';

/**
 * Shipments: courier handover, delivery or failure, and customer tracking
 * (specs/010-shipping-tracking research.md R10). It owns `shipments` and
 * `shipment_items`, reaches orders only through the exported
 * `OrderRegisterService`, week-9 agreements through `FulfillmentService`, members' emails through `MembersService`, and the
 * storefront's store through `StoresService`.
 */
@Module({
  imports: [OrdersModule, FulfillmentModule, MembersModule, StoresModule],
  controllers: [ShipmentsAdminController, TrackingPublicController],
  providers: [ShipmentsService, TrackingService],
})
export class ShipmentsModule {}
