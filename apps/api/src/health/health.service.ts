import { Injectable } from '@nestjs/common';
import { CacheHealth, DatabaseHealth } from './dependencies';

export type DependencyStatus = 'up' | 'down';

export type HealthReport = {
  status: 'ok' | 'degraded';
  checks: {
    database: DependencyStatus;
    redis: DependencyStatus;
  };
};

@Injectable()
export class HealthService {
  constructor(
    private readonly database: DatabaseHealth,
    private readonly cache: CacheHealth,
  ) {}

  async report(): Promise<HealthReport> {
    const [database, redis] = await Promise.all([
      this.ping(this.database),
      this.ping(this.cache),
    ]);

    return {
      status: database === 'up' && redis === 'up' ? 'ok' : 'degraded',
      checks: { database, redis },
    };
  }

  private async ping(dependency: {
    ping(): Promise<boolean>;
  }): Promise<DependencyStatus> {
    try {
      return (await dependency.ping()) ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }
}
