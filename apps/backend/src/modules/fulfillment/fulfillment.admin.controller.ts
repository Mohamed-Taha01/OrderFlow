import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  type Page,
  type PreparationActionResult,
  type PreparationView,
  type ReadyListQuery,
  readyListQuerySchema,
  type ReadyOrderRow,
  type RecordPickBody,
  recordPickSchema,
} from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiError } from '../../common/errors/api-error';
import { lineNotFound } from './fulfillment.errors';
import { FulfillmentService } from './fulfillment.service';

/** A malformed id is a missing record, as an id from another store. */
const ORDER_ID = new ParseUUIDPipe({
  exceptionFactory: () => new ApiError(404, 'order_not_found', 'Order not found.'),
});
const LINE_ID = new ParseUUIDPipe({ exceptionFactory: () => lineNotFound() });

/**
 * `/api/admin/fulfillment` (specs/008-ready-list-picking contracts/http-api.md).
 * Every route needs an active member with `fulfillment.pick` and takes the
 * store from `@Member()`. Never shares a controller with a public route.
 */
@Controller('admin/fulfillment')
@RequirePermission('fulfillment.pick')
export class FulfillmentAdminController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  /** The ready list, the longest waiting first. */
  @Get('ready')
  @Header('Cache-Control', 'no-store')
  ready(
    @Member() member: CurrentMember,
    @Query({ schema: readyListQuerySchema }) query: ReadyListQuery,
  ): Promise<Page<ReadyOrderRow>> {
    return this.fulfillment.readyList(member, query.page);
  }

  @Get('orders/:id')
  @Header('Cache-Control', 'no-store')
  preparation(@Member() member: CurrentMember, @Param('id', ORDER_ID) id: string): Promise<PreparationView> {
    return this.fulfillment.preparation(member, id);
  }

  /** The first start (§7.5); a second is refused with the current preparer. */
  @Post('orders/:id/start')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  start(@Member() member: CurrentMember, @Param('id', ORDER_ID) id: string): Promise<PreparationActionResult> {
    return this.fulfillment.start(member, id);
  }

  /** Become the current preparer; picked lines stay as they are. */
  @Post('orders/:id/takeover')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  takeOver(@Member() member: CurrentMember, @Param('id', ORDER_ID) id: string): Promise<PreparationActionResult> {
    return this.fulfillment.takeOver(member, id);
  }

  /** One pick on one line; short holds the line and opens a case (E-19). */
  @Post('orders/:id/lines/:lineId/pick')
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
}
