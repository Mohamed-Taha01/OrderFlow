import type { Prisma, PrismaClient } from '../../generated/prisma/client';

/** A Prisma client inside an interactive transaction. */
export type Tx = Prisma.TransactionClient;

type TransactionRunner = Pick<PrismaClient, '$transaction'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUuid(value: string, what: string): void {
  if (!UUID.test(value)) {
    throw new Error(`${what} must be a uuid.`);
  }
}

async function withSetting<T>(
  prisma: TransactionRunner,
  name: 'app.store_id' | 'app.user_id',
  value: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // `true`: transaction-local. Prisma pools connections, and a
    // session-level setting would leak to the next request on this connection.
    await tx.$executeRaw`SELECT set_config(${name}, ${value}, true)`;
    return fn(tx);
  });
}

/**
 * Runs `fn` in one transaction where the store's rows, and only those, are
 * visible and writable to `orderflow_app` (research.md R7,
 * contracts/database.md § Store context). Every admin read and write of a
 * store table goes through here.
 */
export async function withTenant<T>(
  prisma: TransactionRunner,
  storeId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  requireUuid(storeId, 'storeId');
  return withSetting(prisma, 'app.store_id', storeId, fn);
}

/**
 * Runs `fn` in one transaction where the user's own memberships are
 * readable, before their store is known (sign-in, `GET /auth/me`, the
 * member guard).
 */
export async function withUser<T>(
  prisma: TransactionRunner,
  userId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  requireUuid(userId, 'userId');
  return withSetting(prisma, 'app.user_id', userId, fn);
}
