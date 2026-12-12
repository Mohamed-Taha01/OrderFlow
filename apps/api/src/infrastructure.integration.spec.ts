const enabled = process.env.ORDERFLOW_INTEGRATION === '1';

(enabled ? describe : describe.skip)('infrastructure', () => {
  it('answers PostgreSQL and Redis', async () => {
    const [{ PrismaPg }, { PrismaClient }, { Redis }] = await Promise.all([
      import('@prisma/adapter-pg'),
      import('./generated/prisma/client.js'),
      import('ioredis'),
    ]);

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
