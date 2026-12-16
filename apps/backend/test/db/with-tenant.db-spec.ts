import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { withTenant, withUser } from '../../src/common/tenant/with-tenant';
import { testAppDatabaseUrl } from './support/url';

/**
 * research.md R7, FR-023: the store and user settings last one transaction.
 * The pool has one connection, so a leak would show on the very next query.
 */
describe('withTenant / withUser', () => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: testAppDatabaseUrl(), max: 1 }),
  });
  const storeId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function settings(client: Pick<PrismaClient, '$queryRaw'>) {
    const [row] = await client.$queryRaw<
      { store: string | null; user: string | null }[]
    >`SELECT nullif(current_setting('app.store_id', true), '') AS store,
             nullif(current_setting('app.user_id', true), '') AS user`;
    return row;
  }

  it('sets app.store_id inside the transaction only', async () => {
    const inside = await withTenant(prisma, storeId, (tx) => settings(tx));
    expect(inside.store).toBe(storeId);
    expect(inside.user).toBeNull();

    const after = await settings(prisma);
    expect(after.store).toBeNull();
  });

  it('sets app.user_id inside the transaction only', async () => {
    const inside = await withUser(prisma, userId, (tx) => settings(tx));
    expect(inside.user).toBe(userId);
    expect(inside.store).toBeNull();
    expect((await settings(prisma)).user).toBeNull();
  });

  it('a failed transaction leaves nothing behind either', async () => {
    await expect(
      withTenant(prisma, storeId, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect((await settings(prisma)).store).toBeNull();
  });

  it('refuses an id that is not a uuid before touching the database', async () => {
    await expect(
      withTenant(prisma, "x'; DROP TABLE stores; --", (tx) => settings(tx)),
    ).rejects.toThrow(/uuid/);
  });
});
