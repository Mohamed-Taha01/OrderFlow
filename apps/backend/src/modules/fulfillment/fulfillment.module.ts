import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { OrdersModule } from '../orders/orders.module';
import { MembersModule } from '../stores/members.module';
import { StoresModule } from '../stores/stores.module';
import { FulfillmentAdminController } from './fulfillment.admin.controller';
import { FulfillmentService } from './fulfillment.service';

/**
 * Fulfillment: the ready list and picking per line
 * (specs/008-ready-list-picking). It owns picking records and discrepancy
 * cases, reaches orders only through the exported `OrderRegisterService`
 * (research.md R2), members' emails through `MembersService`, and stock
 * through `InventoryService`. Week 9 adds review, packing, and discrepancy
 * resolution (specs/009-fulfillment-close).
 */
@Module({
  imports: [OrdersModule, MembersModule, InventoryModule, StoresModule],
  controllers: [FulfillmentAdminController],
  providers: [FulfillmentService],
  exports: [FulfillmentService],
})
export class FulfillmentModule {}
