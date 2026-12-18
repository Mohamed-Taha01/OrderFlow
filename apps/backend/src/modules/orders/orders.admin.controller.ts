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
  Query,
  Res,
} from '@nestjs/common';
import {
  type CreateManualOrder,
  createManualOrderSchema,
  type EditOrder,
  editOrderSchema,
  type ManualOrderQuote,
  type OrderDetail,
  type OrderQuoteRequest,
  orderQuoteRequestSchema,
  type OrderListQuery,
  orderListQuerySchema,
  type OrderRow,
  type Page,
} from '@orderflow/shared';
import type { Response } from 'express';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ManualOrdersService } from './manual-orders.service';
import { OrderRegisterService } from './order-register.service';
import { orderNotFound } from './orders.errors';

/** A malformed id is a missing order: 404 `order_not_found`, as an id from another store. */
const ORDER_ID = new ParseUUIDPipe({ exceptionFactory: () => orderNotFound() });

/**
 * `/api/admin/orders` (specs/006-admin-orders contracts/http-api.md). Every
 * route needs an active member and takes the store from `@Member()`.
 * Reading needs no permission box (Clarifications Q1); creating and editing
 * need `orders.create_manual`. Never shares a controller with a public route.
 */
@Controller('admin/orders')
export class OrdersAdminController {
  constructor(
    private readonly register: OrderRegisterService,
    private readonly manual: ManualOrdersService,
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
}
