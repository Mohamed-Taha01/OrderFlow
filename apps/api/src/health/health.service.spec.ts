import { Test } from '@nestjs/testing';
import { CacheHealth, DatabaseHealth } from './dependencies';
import { HealthService } from './health.service';

describe('HealthService', () => {
  async function createService(
    database: boolean | Error,
    cache: boolean | Error,
  ) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        HealthService,
        {
          provide: DatabaseHealth,
          useValue: {
            ping: () =>
              database instanceof Error
                ? Promise.reject(database)
                : Promise.resolve(database),
          },
        },
        {
          provide: CacheHealth,
          useValue: {
            ping: () =>
              cache instanceof Error
                ? Promise.reject(cache)
                : Promise.resolve(cache),
          },
        },
      ],
    }).compile();

    return moduleRef.get(HealthService);
  }

  it('reports ok when PostgreSQL and Redis answer', async () => {
    const health = await createService(true, true);
    await expect(health.report()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up' },
    });
  });

  it('reports degraded when a dependency is down', async () => {
    const health = await createService(false, new Error('redis down'));
    await expect(health.report()).resolves.toEqual({
      status: 'degraded',
      checks: { database: 'down', redis: 'down' },
    });
  });
});
