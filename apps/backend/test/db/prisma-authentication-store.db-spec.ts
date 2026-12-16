import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { PrismaAuthStore } from '../../src/modules/auth/prisma-authentication.store';
import { testAppDatabaseUrl, testDatabaseUrl } from './support/url';

/**
 * research.md R1 Risk: the package ships Drizzle and TypeORM stores, not a
 * Prisma one. Its own contract decides whether ours is right. The store runs
 * as orderflow_api, so the week-2 grants are checked too. The pool has
 * several connections, so the concurrent cases really race.
 */
const MAX_PENDING = 5;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: testAppDatabaseUrl(), max: 8 }),
});
const owner = new Client({ connectionString: testDatabaseUrl() });

const cases = authenticationStoreContract(
  async () => {
    // The maxPending cases need the pending tables empty.
    await owner.query('TRUNCATE auth_sessions, auth_email_tokens');
    const store = new PrismaAuthStore(prisma, { maxPendingEmailTokens: MAX_PENDING });
    return { sessions: store, emailTokens: store };
  },
  { contracts: ['sessions', 'emailTokens'], concurrent: true, maxPending: MAX_PENDING },
);

describe('PrismaAuthStore meets the @nestjs/authentication store contract', () => {
  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await owner.end();
  });

  it('has cases to run', () => {
    expect(cases.length).toBeGreaterThan(5);
  });

  for (const contractCase of cases) {
    it(contractCase.name, () => contractCase.run());
  }
});
