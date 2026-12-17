import { Body, Controller, Get, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  type Adjustment,
  adjustmentSchema,
  type GoodsReceipt,
  goodsReceiptSchema,
  type OpeningBalance,
  openingBalanceSchema,
  type VariantStock,
} from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { type StockQuery, stockQuerySchema } from './inventory.schemas';
import { InventoryService } from './inventory.service';

/** An id that is not a uuid is just an unknown variant: 404, like another store's (FR-028). */
const Id = () => new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND });

/** Stock endpoints (contracts/http-api.md § Stock). Reading needs an active member. */
@Controller('admin')
export class StockAdminController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('variants/:id/stock')
  stock(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Query({ schema: stockQuerySchema }) query: StockQuery,
  ): Promise<VariantStock> {
    return this.inventory.stock(member, id, query.page);
  }

  @Post('variants/:id/opening')
  @RequirePermission('inventory.receive')
  opening(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Body({ schema: openingBalanceSchema }) input: OpeningBalance,
  ): Promise<VariantStock> {
    return this.inventory.openingBalance(member, id, input.quantity);
  }

  @Post('stock/receipts')
  @RequirePermission('inventory.receive')
  receive(
    @Member() member: CurrentMember,
    @Body({ schema: goodsReceiptSchema }) input: GoodsReceipt,
  ): Promise<{ receiptId: string; movements: number }> {
    return this.inventory.receive(member, input);
  }

  @Post('variants/:id/adjustments')
  @RequirePermission('inventory.adjust')
  adjust(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Body({ schema: adjustmentSchema }) input: Adjustment,
  ): Promise<VariantStock> {
    return this.inventory.adjust(member, id, input);
  }
}
