import { Body, Controller, Post } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { type CreateStoreInput, createStoreSchema, type Me } from '@orderflow/shared';
import { NoStoreRequired } from '../../common/auth/no-store-required.decorator';
import type { AuthUser } from '../auth/auth-user';
import { StoresService } from './stores.service';

/** `/api/admin/stores`: a signed-in person with a confirmed email creates their store. */
@Controller('admin/stores')
export class StoresAdminController {
  constructor(private readonly stores: StoresService) {}

  /** Before a store exists, so no membership is needed (E-13: the email is). */
  @NoStoreRequired()
  @Authenticate({ verifiedEmail: true })
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createStoreSchema }) input: CreateStoreInput,
  ): Promise<Me> {
    return this.stores.create(user, input);
  }
}
