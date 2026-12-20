import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { OrdersModule } from '../orders/orders.module';
import { StoresModule } from '../stores/stores.module';
import { DashboardAdminController } from './dashboard.admin.controller';
import { DashboardService } from './dashboard.service';

/** The daily counters of plan.md §13.2 (week 11). Reads through the owners' exported services. */
@Module({
  imports: [OrdersModule, InventoryModule, StoresModule],
  controllers: [DashboardAdminController],
  providers: [DashboardService],
})
export class DashboardModule {}
