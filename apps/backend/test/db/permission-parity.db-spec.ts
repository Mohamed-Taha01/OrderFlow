import { PERMISSION_KEYS } from '@orderflow/shared';
import { closePool, getPool } from './support/db';

/**
 * The database CHECK and the owner trigger use permission_keys(); the API and
 * the screens use PERMISSION_KEYS. They must list the same keys (FR-014).
 */
describe('permission keys parity', () => {
  afterAll(closePool);

  it('permission_keys() in the database equals PERMISSION_KEYS', async () => {
    const { rows } = await getPool().query<{ keys: string[] }>(
      'SELECT permission_keys() AS keys',
    );
    expect([...rows[0].keys].sort()).toEqual([...PERMISSION_KEYS].sort());
  });
});
