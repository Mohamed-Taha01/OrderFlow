import { Body, Controller, Header, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { type TrackingLookup, trackingLookupSchema, type TrackingView } from '@orderflow/shared';
import { PublicRoute } from '../../common/auth/no-store-required.decorator';
import { TrackingThrottled } from '../../common/throttle/throttled.decorator';
import { storeSlug } from '../stores/store-slug';
import { TrackingService } from './tracking.service';

/**
 * `/api/public/stores/:slug/tracking`: a customer finds their order by its
 * number and phone (specs/010-shipping-tracking contracts/http-api.md). No
 * session, and a session changes nothing. A POST so the phone never appears
 * in a URL; `no-store` so an answer is never cached. Never shares a
 * controller with an admin route.
 */
@Controller('public/stores/:slug/tracking')
export class TrackingPublicController {
  constructor(private readonly tracking: TrackingService) {}

  @PublicRoute()
  @TrackingThrottled()
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @Post()
  track(
    @Param('slug') slug: string,
    @Body({ schema: trackingLookupSchema }) body: TrackingLookup,
  ): Promise<TrackingView> {
    return this.tracking.track(storeSlug(slug), body);
  }
}
