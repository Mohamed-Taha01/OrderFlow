import { Body, Controller, Get, Header, Patch } from '@nestjs/common';
import { type StoreSettings, type StoreSettingsUpdate, storeSettingsUpdateSchema } from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { StoresService } from './stores.service';

/**
 * `/api/admin/settings` (specs/011-daily-dashboard contracts/http-api.md):
 * the flat shipping fee, the low-stock threshold, and the different-reviewer
 * setting of the member's store. Reading and changing both need
 * `settings.manage`; anyone else gets 403 and a denial row (plan.md §10).
 * The store comes from the session, never from the request.
 */
@Controller('admin/settings')
@RequirePermission('settings.manage')
export class SettingsAdminController {
  constructor(private readonly stores: StoresService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(@Member() member: CurrentMember): Promise<StoreSettings> {
    return this.stores.settings(member);
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  update(
    @Member() member: CurrentMember,
    @Body({ schema: storeSettingsUpdateSchema }) input: StoreSettingsUpdate,
  ): Promise<StoreSettings> {
    return this.stores.updateSettings(member, input);
  }
}
