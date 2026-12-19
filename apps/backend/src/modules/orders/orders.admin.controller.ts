import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import {
  type CancelLineBody,
  cancelLineSchema,
  type CancelOrderBody,
  cancelOrderSchema,
  type ContactAttemptBody,
  contactAttemptSchema,
  type CreateManualOrder,
  createManualOrderSchema,
  type EditOrder,
  editOrderSchema,
  type ManualOrderQuote,
  type OrderActionBody,
  type OrderActionResult,
  orderActionSchema,
  type OrderDetail,
  type OrderQuoteRequest,
  orderQuoteRequestSchema,
  type OrderListQuery,
  orderListQuerySchema,
  type OrderRow,
  type Page,
  type SetDepositBody,
  setDepositSchema,
} from '@orderflow/shared';
import type { Response } from 'express';
import { ApiError } from '../../common/errors/api-error';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ManualOrdersService } from './manual-orders.service';
import { OrderConfirmationService } from './order-confirmation.service';
import { OrderRegisterService } from './order-register.service';
import { orderNotFound } from './orders.errors';

/** A malformed id is a missing order: 404 `order_not_found`, as an id from another store. */
const ORDER_ID = new ParseUUIDPipe({ exceptionFactory: () => orderNotFound() });
const LINE_ID = new ParseUUIDPipe({
  exceptionFactory: () => new ApiError(404, 'line_not_found', 'This line is not on the order.'),
});

/**
 * `/api/admin/orders` (specs/006-admin-orders contracts/http-api.md). Every
 * route needs an active member and takes the store from `@Member()`.
 * Reading needs no permission box (Clarifications Q1); creating and editing
 * need `orders.create_manual`. Calls, deposits, and cancellation
 * (specs/007-order-confirmation contracts/http-api.md) need `orders.confirm`,
 * `orders.deposit`, and `orders.cancel`. Never shares a controller with a
 * public route.
 */
@Controller('admin/orders')
export class OrdersAdminController {
  constructor(
    private readonly register: OrderRegisterService,
    private readonly manual: ManualOrdersService,
    private readonly confirmation: OrderConfirmationService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @Member() member: CurrentMember,
    @Query({ schema: orderListQuerySchema }) query: OrderListQuery,
  ): Promise<Page<OrderRow>> {
    return this.register.list(member, query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  detail(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
  ): Promise<OrderDetail> {
    return this.register.detail(member, id);
  }

  /** The totals preview for the form. Writes nothing. */
  @Post('quote')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.create_manual')
  quote(
    @Member() member: CurrentMember,
    @Body({ schema: orderQuoteRequestSchema }) body: OrderQuoteRequest,
  ): Promise<ManualOrderQuote> {
    return this.manual.quote(member, body.lines);
  }

  /** 201 with the new order, or 200 with the one this creation key already made. */
  @Post()
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.create_manual')
  async create(
    @Member() member: CurrentMember,
    @Body({ schema: createManualOrderSchema }) body: CreateManualOrder,
    @Res({ passthrough: true }) response: Response,
  ): Promise<OrderDetail> {
    const { replayed, order } = await this.manual.create(member, body);
    response.status(replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return order;
  }

  /** Corrects an order before confirmation; refusals per contracts/http-api.md § PATCH. */
  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.create_manual')
  edit(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Body({ schema: editOrderSchema }) body: EditOrder,
  ): Promise<OrderDetail> {
    return this.manual.edit(member, id, body);
  }

  /** Record a call (§7.3): `Confirmed` reserves or awaits a deposit; `Refused` cancels (E-18). */
  @Post(':id/contact-attempts')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.confirm')
  recordAttempt(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Body({ schema: contactAttemptSchema }) body: ContactAttemptBody,
  ): Promise<OrderActionResult> {
    return this.confirmation.recordAttempt(member, id, body);
  }

  /** Reserve again after a shortage. */
  @Post(':id/reservation')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.confirm')
  retryReservation(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Body({ schema: orderActionSchema }) body: OrderActionBody,
  ): Promise<OrderActionResult> {
    return this.confirmation.retryReservation(member, id, body);
  }

  /** Request or correct the deposit (§7.4). */
  @Put(':id/deposit')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.deposit')
  setDeposit(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Body({ schema: setDepositSchema }) body: SetDepositBody,
  ): Promise<OrderActionResult> {
    return this.confirmation.setDeposit(member, id, body);
  }

  @Post(':id/deposit/withdraw')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.deposit')
  withdrawDeposit(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Body({ schema: orderActionSchema }) body: OrderActionBody,
  ): Promise<OrderActionResult> {
    return this.confirmation.withdrawDeposit(member, id, body);
  }

  @Post(':id/deposit/receive')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.deposit')
  receiveDeposit(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Body({ schema: orderActionSchema }) body: OrderActionBody,
  ): Promise<OrderActionResult> {
    return this.confirmation.receiveDeposit(member, id, body);
  }

  /** Cancel before courier handover (§8). */
  @Post(':id/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.cancel')
  cancel(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Body({ schema: cancelOrderSchema }) body: CancelOrderBody,
  ): Promise<OrderActionResult> {
    return this.confirmation.cancel(member, id, body);
  }

  /**
   * Cancel one unshipped line of a `Ready` or `InFulfillment` order
   * (specs/010-shipping-tracking E-21). Shipped lines never return.
   */
  @Post(':id/lines/:lineId/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RequirePermission('orders.cancel')
  cancelLine(
    @Member() member: CurrentMember,
    @Param('id', ORDER_ID) id: string,
    @Param('lineId', LINE_ID) lineId: string,
    @Body({ schema: cancelLineSchema }) body: CancelLineBody,
  ): Promise<OrderActionResult> {
    return this.confirmation.cancelLine(member, id, lineId, body);
  }
}
