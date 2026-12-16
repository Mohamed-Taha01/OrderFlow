import { PrismaPg } from '@prisma/adapter-pg';
import { Redis } from 'ioredis';
import { PrismaClient } from '../generated/prisma/client';

const enabled = process.env.ORDERFLOW_INTEGRATION === '1';

(enabled ? describe : describe.skip)('infrastructure', () => {
  it('answers PostgreSQL and Redis', async () => {
    const prisma = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL,
        connectionTimeoutMillis: 5_000,
      }),
    });
    const redis = new Redis(process.env.REDIS_URL ?? '', {
      connectTimeout: 5_000,
      maxRetriesPerRequest: 1,
    });

    try {
      await prisma.$queryRaw`SELECT 1`;
      await expect(redis.ping()).resolves.toBe('PONG');
    } finally {
      await prisma.$disconnect();
      redis.disconnect();
    }
  }, 15_000);
});
