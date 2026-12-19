import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  type AdjustHeldLineBody,
  adjustHeldLineSchema,
  type CancelHeldLineBody,
  cancelHeldLineSchema,
  type Page,
  type PartialShipmentBody,
  partialShipmentSchema,
  type InProgressOrderRow,
  PREPARATION_PERMISSION_KEYS,
  type PreparationActionResult,
  type PreparationView,
  type ReadyListQuery,
  readyListQuerySchema,
  type ReadyOrderRow,
  type RecordPickBody,
  recordPickSchema,
} from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequireAnyPermission, RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiError } from '../../common/errors/api-error';
import { lineNotFound } from './fulfillment.errors';
import { FulfillmentService } from './fulfillment.service';

/** A malformed id is a missing record, as an id from another store. */
const ORDER_ID = new ParseUUIDPipe({
  exceptionFactory: () => new ApiError(404, 'order_not_found', 'Order not found.'),
});
const LINE_ID = new ParseUUIDPipe({ exceptionFactory: () => lineNotFound() });

/**
 * `/api/admin/fulfillment` (specs/008-ready-list-picking and
 * specs/009-fulfillment-close contracts/http-api.md). Every route needs an
 * active member, takes the store from `@Member()`, and names its own
 * permission boxes (009 research.md R4). Never shares a controller with a
 * public route.
 */
@Controller('admin/fulfillment')
export class FulfillmentAdminController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  /** The ready list, the longest waiting first. */
  @Get('ready')
  @RequirePermission('fulfillment.pick')
  @Header('Cache-Control', 'no-store')
  ready(
    @Member() member: CurrentMember,
    @Query({ schema: readyListQuerySchema }) query: ReadyListQuery,
  ): Promise<Page<ReadyOrderRow>> {
    return this.fulfillment.readyList(member, query.page);
  }

  /** Orders in preparation, and cancelled ones with an open case (FR-032). */
  @Get('in-progress')
  @RequireAnyPermission(...PREPARATION_PERMISSION_KEYS)
  @Header('Cache-Control', 'no-store')
  inProgress(
    @Member() member: CurrentMember,
    @Query({ schema: readyListQuerySchema }) query: ReadyListQuery,
  ): Promise<Page<InProgressOrderRow>> {
    return this.fulfillment.inProgressList(member, query.page);
  }

  /** Preparers, reviewers, packers, and resolvers all work from this view. */
  @Get('orders/:id')
  @RequireAnyPermission(...PREPARATION_PERMISSION_KEYS)
  @Header('Cache-Control', 'no-store')
  preparation(@Member() member: CurrentMember, @Param('id', ORDER_ID) id: string): Promise<PreparationView> {
    return this.fulfillment.preparation(member, id);
  }

  /** The first start (§7.5); a second is refused with the current preparer. */
  @Post('orders/:id/start')
  @RequirePermission('fulfillment.pick')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  start(@Member() member: CurrentMember, @Param('id', ORDER_ID) id: string): Promise<PreparationActionResult> {
    return this.fulfillment.start(member, id);
  }

  /** Become the current preparer; picked lines stay as they are. */
  @Post('orders/:id/takeover')
  @RequirePermission('fulfillment.pick')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  takeOver(@Member() member: CurrentMember, @Param('id', ORDER_ID) id: string): Promise<PreparationActionResult> {
    return this.fulfillment.takeOver(member, id);
  }

  /** One pick on one line; short holds the line and opens a case (E-19). */
  @Post('orders/:id/lines/:lineId/pick')
  @RequirePermission('fulfillment.pick')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  pick(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Param('lineId', LINE_ID) lineId: string,
    @Body({ schema: recordPickSchema }) body: RecordPickBody,
  ): Promise<PreparationActionResult> {
    return this.fulfillment.pick(member, id, lineId, body);
  }

  /** Review "passed" (E-20). */
  @Post('orders/:id/lines/:lineId/review')
  @RequirePermission('fulfillment.review')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  review(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Param('lineId', LINE_ID) lineId: string,
  ): Promise<PreparationActionResult> {
    return this.fulfillment.review(member, id, lineId);
  }

  /** Packing, after review. */
  @Post('orders/:id/lines/:lineId/pack')
  @RequirePermission('fulfillment.pack')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  pack(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Param('lineId', LINE_ID) lineId: string,
  ): Promise<PreparationActionResult> {
    return this.fulfillment.pack(member, id, lineId);
  }

  /** A held line back to work. */
  @Post('orders/:id/lines/:lineId/return')
  @RequirePermission('inventory.resolve_discrepancy')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  returnLine(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Param('lineId', LINE_ID) lineId: string,
  ): Promise<PreparationActionResult> {
    return this.fulfillment.returnLine(member, id, lineId);
  }

  /** Correct the stock record, then the line back to work (E-20). */
  @Post('orders/:id/lines/:lineId/adjust')
  @RequirePermission('inventory.resolve_discrepancy', 'inventory.adjust')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  adjust(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Param('lineId', LINE_ID) lineId: string,
    @Body({ schema: adjustHeldLineSchema }) body: AdjustHeldLineBody,
  ): Promise<PreparationActionResult> {
    return this.fulfillment.adjustLine(member, id, lineId, body);
  }

  /** The customer agreed to receive the rest first; the line stays held. */
  @Post('orders/:id/lines/:lineId/partial-shipment')
  @RequirePermission('inventory.resolve_discrepancy')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  partialShipment(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Param('lineId', LINE_ID) lineId: string,
    @Body({ schema: partialShipmentSchema }) body: PartialShipmentBody,
  ): Promise<PreparationActionResult> {
    return this.fulfillment.agreePartial(member, id, lineId, body);
  }

  /** Cancel the held line; the last line cancels the order (§8). */
  @Post('orders/:id/lines/:lineId/cancel')
  @RequirePermission('inventory.resolve_discrepancy', 'orders.cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  cancel(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Param('lineId', LINE_ID) lineId: string,
    @Body({ schema: cancelHeldLineSchema }) body: CancelHeldLineBody,
  ): Promise<PreparationActionResult> {
    return this.fulfillment.cancelLine(member, id, lineId, body);
  }
}
