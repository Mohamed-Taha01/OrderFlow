import { Controller, Get, HttpStatus, Param } from '@nestjs/common';
import { type PublicStore, slugSchema } from '@orderflow/shared';
import { PublicRoute } from '../../common/auth/no-store-required.decorator';
import { ApiError } from '../../common/errors/api-error';
import { StoresService } from './stores.service';

const notFound = () => new ApiError(HttpStatus.NOT_FOUND, 'store_not_found', 'No such store.');

/**
 * `/api/public/stores`: the storefront finds its store from the address
 * (US6, research.md R8). No session, and a session changes nothing.
 */
@Controller('public/stores')
export class StoresPublicController {
  constructor(private readonly stores: StoresService) {}

  /** A malformed slug is just an unknown store: 404, like any other. */
  @PublicRoute()
  @Get(':slug')
  async findBySlug(@Param('slug') raw: string): Promise<PublicStore> {
    const slug = slugSchema.safeParse(raw.toLowerCase());
    if (!slug.success) throw notFound();
    const store = await this.stores.findPublicBySlug(slug.data);
    if (!store) throw notFound();
    return store;
  }
}
