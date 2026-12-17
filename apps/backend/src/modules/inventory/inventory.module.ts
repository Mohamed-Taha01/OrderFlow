import { Module } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { StockAdminController } from './stock.admin.controller';

/** Opening balances, receipts, adjustments, balances, and history (research.md R12). */
@Module({
  controllers: [StockAdminController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
