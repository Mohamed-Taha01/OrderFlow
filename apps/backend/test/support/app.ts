import type { INestApplication, Type } from '@nestjs/common';
import type { InMemoryMailTransport } from '@nestjs/mail';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { E2E_TEST_DATABASE, testDatabaseUrl } from '../db/support/url';
import { withInMemoryMail } from './mail';

export interface TestApp {
  app: INestApplication<App>;
  mail: InMemoryMailTransport;
  /** The e2e database as the owner, for arranging and inspecting rows. */
  db: Pool;
  close(): Promise<void>;
}

/**
 * The whole app as production runs it (all guards, the real database as
 * orderflow_api), with mail kept in memory.
 */
export async function bootApp(
  { extraModules = [] }: { extraModules?: Type[] } = {},
): Promise<TestApp> {
  const { builder, mail } = withInMemoryMail(
    Test.createTestingModule({ imports: [AppModule, ...extraModules] }),
  );
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();
  const db = new Pool({ connectionString: testDatabaseUrl(E2E_TEST_DATABASE), max: 4 });
  return {
    app,
    mail,
    db,
    async close() {
      await app.close();
      await db.end();
    },
  };
}

let counter = 0;

/** An address no other test uses. */
export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}@example.com`;
}

let clients = 0;

/**
 * A browser of its own: it keeps its cookies, and comes from its own client
 * address (through `X-Forwarded-For`, trusted from loopback), so the
 * per-address limits of research.md R10 do not add up across tests.
 */
export function newAgent(t: TestApp): TestAgent {
  clients += 1;
  const address = `10.${(clients >> 16) & 255}.${(clients >> 8) & 255}.${clients & 255}`;
  return request.agent(t.app.getHttpServer()).set('X-Forwarded-For', address);
}
