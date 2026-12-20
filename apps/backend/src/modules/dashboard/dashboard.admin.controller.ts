import { Controller, Get, Header } from '@nestjs/common';
import type { DashboardView } from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { DashboardService } from './dashboard.service';

/**
 * `/api/admin/dashboard` (specs/011-daily-dashboard contracts/http-api.md):
 * every active member sees the counters of their own store, whatever their
 * permissions (research.md R5). The store comes from the session only.
 */
@Controller('admin/dashboard')
export class DashboardAdminController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  view(@Member() member: CurrentMember): Promise<DashboardView> {
    return this.dashboard.view(member);
  }
}
