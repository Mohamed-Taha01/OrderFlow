import request from 'supertest';
import { bootApp, type TestApp } from './support/app';

/** Foundational checkpoint: the guards are in place on the real app. */
describe('Access (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('health stays open without a session', async () => {
    const response = await request(t.app.getHttpServer()).get('/api/health');
    expect([200, 503]).toContain(response.status);
  });

  it('an unknown route answers in the one error shape', async () => {
    const response = await request(t.app.getHttpServer()).get('/api/nope');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ code: 'not_found', message: expect.any(String) });
  });
});
