import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { CacheHealth, DatabaseHealth } from '../src/infrastructure/health/dependencies';
import { HealthController } from '../src/infrastructure/health/health.controller';
import { HealthService } from '../src/infrastructure/health/health.service';

describe('Health (e2e)', () => {
  let app: INestApplication<App>;

  async function boot(databaseUp: boolean, redisUp: boolean) {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        { provide: DatabaseHealth, useValue: { ping: async () => databaseUp } },
        { provide: CacheHealth, useValue: { ping: async () => redisUp } },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  }

  afterEach(async () => {
    await app.close();
  });

  it('GET /api/health returns 200 when dependencies are up', async () => {
    await boot(true, true);
    const response = await request(app.getHttpServer()).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up' },
    });
  });

  it('GET /api/health returns 503 when a dependency is down', async () => {
    await boot(true, false);
    const response = await request(app.getHttpServer()).get('/api/health');
    expect(response.status).toBe(503);
    expect(response.body.checks).toEqual({ database: 'up', redis: 'down' });
  });
});
