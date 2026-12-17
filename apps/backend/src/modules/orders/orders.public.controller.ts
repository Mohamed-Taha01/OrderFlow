import { Body, Controller, Header, HttpCode, HttpStatus, Param, Post, Res } from '@nestjs/common';
import {
  type CartQuote,
  type CartQuoteRequest,
  cartQuoteRequestSchema,
  type Checkout,
  checkoutSchema,
  type OrderConfirmation,
} from '@orderflow/shared';
import type { Response } from 'express';
import { PublicRoute } from '../../common/auth/no-store-required.decorator';
import { CheckoutThrottled, PublicThrottled } from '../../common/throttle/throttled.decorator';
import { storeSlug } from '../stores/store-slug';
import { OrdersService } from './orders.service';

/**
 * `/api/public/stores/:slug/{cart,orders}`: the storefront's cart and guest
 * checkout (specs/005-storefront-checkout contracts/http-api.md). No session,
 * and a session changes nothing. Never shares a controller with an admin
 * route. `no-store`: a quote or a confirmation is never reused from a cache.
 */
@Controller('public/stores/:slug')
export class OrdersPublicController {
  constructor(private readonly orders: OrdersService) {}

  /** Prices a cart. Read only; a POST because it carries the lines. */
  @PublicRoute()
  @PublicThrottled()
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @Post('cart')
  quote(
    @Param('slug') slug: string,
    @Body({ schema: cartQuoteRequestSchema }) body: CartQuoteRequest,
  ): Promise<CartQuote> {
    return this.orders.quote(storeSlug(slug), body);
  }

  /** 201 for a new order; 200 with the same body when this checkout key already made it (research.md R6). */
  @PublicRoute()
  @CheckoutThrottled()
  @Header('Cache-Control', 'no-store')
  @Post('orders')
  async place(
    @Param('slug') slug: string,
    @Body({ schema: checkoutSchema }) body: Checkout,
    @Res({ passthrough: true }) response: Response,
  ): Promise<OrderConfirmation> {
    const placed = await this.orders.createFromStorefront(storeSlug(slug), body);
    response.status(placed.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return placed.confirmation;
  }
}
