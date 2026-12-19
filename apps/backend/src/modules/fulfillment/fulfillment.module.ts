import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { MembersModule } from '../stores/members.module';
import { FulfillmentAdminController } from './fulfillment.admin.controller';
import { FulfillmentService } from './fulfillment.service';

/**
 * Fulfillment: the ready list and picking per line
 * (specs/008-ready-list-picking). It owns picking records and discrepancy
 * cases, reaches orders only through the exported `OrderRegisterService`
 * (research.md R2), and members' emails through `MembersService`. Review,
 * packing, and resolution join it in week 9.
 */
@Module({
  imports: [OrdersModule, MembersModule],
  controllers: [FulfillmentAdminController],
  providers: [FulfillmentService],
})
export class FulfillmentModule {}
