import { Controller, Get, Header, HttpStatus, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  type Page,
  slugSchema,
  type StorefrontCategory,
  type StorefrontProduct,
  type StorefrontProductCard,
  type StorefrontQuery,
  storefrontQuerySchema,
} from '@orderflow/shared';
import { PublicRoute } from '../../common/auth/no-store-required.decorator';
import { PublicThrottled } from '../../common/throttle/throttled.decorator';
import { storeNotFound } from '../stores/stores.errors';
import { storefrontProductNotFound } from './catalog.errors';
import { StorefrontService } from './storefront.service';

/** A malformed slug is just an unknown store: 404, like any other. */
function storeSlug(raw: string): string {
  const slug = slugSchema.safeParse(raw.toLowerCase());
  if (!slug.success) throw storeNotFound();
  return slug.data;
}

/** An id that is not a uuid is just an unknown product (FR-023). */
const ProductId = () =>
  new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND, exceptionFactory: storefrontProductNotFound });

/**
 * `/api/public/stores/:slug/...`: the customer storefront's catalog
 * (specs/004-storefront contracts/http-api.md). No session, and a session
 * changes nothing (FR-003). Never shares a controller with an admin route.
 * `no-cache`: stock shows as it is at each page load (research.md R11).
 */
@Controller('public/stores/:slug')
export class StorefrontPublicController {
  constructor(private readonly storefront: StorefrontService) {}

  @PublicRoute()
  @PublicThrottled()
  @Header('Cache-Control', 'no-cache')
  @Get('categories')
  categories(@Param('slug') slug: string): Promise<StorefrontCategory[]> {
    return this.storefront.listCategories(storeSlug(slug));
  }

  @PublicRoute()
  @PublicThrottled()
  @Header('Cache-Control', 'no-cache')
  @Get('products')
  products(
    @Param('slug') slug: string,
    @Query({ schema: storefrontQuerySchema }) query: StorefrontQuery,
  ): Promise<Page<StorefrontProductCard>> {
    return this.storefront.listProducts(storeSlug(slug), query);
  }

  @PublicRoute()
  @PublicThrottled()
  @Header('Cache-Control', 'no-cache')
  @Get('products/:productId')
  product(
    @Param('slug') slug: string,
    @Param('productId', ProductId()) productId: string,
  ): Promise<StorefrontProduct> {
    return this.storefront.getProduct(storeSlug(slug), productId);
  }
}
