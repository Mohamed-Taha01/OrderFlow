import { Controller, Get, Module } from '@nestjs/common';
import { RequirePermission } from '../../src/common/auth/require-permission.decorator';

/**
 * Test-only: a route guarded by `settings.manage`, so the e2e suite can
 * check a refused permission before week 11 brings a settings endpoint (T063).
 * Never imported by AppModule.
 */
@Controller('admin/permission-probe')
class PermissionProbeController {
  @Get()
  @RequirePermission('settings.manage')
  probe(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [PermissionProbeController] })
export class PermissionProbeModule {}
