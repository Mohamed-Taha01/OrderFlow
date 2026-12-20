import { Module } from '@nestjs/common';
import { StoresModule } from '../stores/stores.module';
import { InventoryService } from './inventory.service';
import { StockAdminController } from './stock.admin.controller';

/** Opening balances, receipts, adjustments, balances, and history (research.md R12). */
@Module({
  imports: [StoresModule],
  controllers: [StockAdminController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
