import { Controller, Get, Res } from '@nestjs/common';
import { PublicRoute } from '../../common/auth/no-store-required.decorator';
import type { Response } from 'express';
import { HealthService } from './health.service';

/** Open to the load balancer and Docker: no session. */
@PublicRoute()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  async getHealth(@Res({ passthrough: true }) response: Response) {
    const report = await this.health.report();
    response.status(report.status === 'ok' ? 200 : 503);
    return report;
  }
}
