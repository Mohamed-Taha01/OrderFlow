import { asApp, closePool, expectPgError, getPool, inTransaction } from './support/db';
import { createStore } from './support/factories';

/**
 * research.md R7: the database refuses cross-store access on its own. This
 * also guards future weeks: a new table with store_id fails here until its
 * migration forces row-level security on it.
 */
describe('Row-level security setup (US3)', () => {
  afterAll(closePool);

  it('every table with store_id forces RLS and has a policy for orderflow_app', async () => {
    const { rows } = await getPool().query<{
      name: string;
      enabled: boolean;
      forced: boolean;
      policies: number;
    }>(`
      SELECT c.relname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
             (SELECT count(*)::int FROM pg_policies p
               WHERE p.schemaname = 'public' AND p.tablename = c.relname
                 AND 'orderflow_app' = ANY (p.roles)) AS policies
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
       WHERE c.relkind = 'r'
         AND EXISTS (SELECT 1 FROM pg_attribute a
                      WHERE a.attrelid = c.oid AND a.attname = 'store_id' AND NOT a.attisdropped)
       ORDER BY 1`);

    expect(rows.length).toBeGreaterThanOrEqual(20);
    const unprotected = rows.filter((r) => !r.enabled || !r.forced || r.policies === 0);
    expect(unprotected).toEqual([]);
  });

  it('stores forces RLS too', async () => {
    const { rows } = await getPool().query(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'stores'`,
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('orderflow_api can log in, cannot bypass RLS, and owns no table', async () => {
    const { rows } = await getPool().query(`
      SELECT r.rolcanlogin, r.rolbypassrls, r.rolsuper,
             pg_has_role('orderflow_api', 'orderflow_app', 'MEMBER') AS app_member,
             (SELECT count(*)::int FROM pg_tables t
               WHERE t.schemaname = 'public' AND t.tableowner = 'orderflow_api') AS owned
        FROM pg_roles r WHERE r.rolname = 'orderflow_api'`);
    expect(rows[0]).toEqual({
      rolcanlogin: true,
      rolbypassrls: false,
      rolsuper: false,
      app_member: true,
      owned: 0,
    });
  });

  it('stores are readable by all and writable only under their own app.store_id', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      await asApp(client, a.id);

      const visible = await client.query('SELECT id FROM stores WHERE id = ANY($1)', [[a.id, b.id]]);
      expect(visible.rowCount).toBe(2);

      const own = await client.query(`UPDATE stores SET name = 'Renamed' WHERE id = $1`, [a.id]);
      expect(own.rowCount).toBe(1);
      const other = await client.query(`UPDATE stores SET name = 'Renamed' WHERE id = $1`, [b.id]);
      expect(other.rowCount).toBe(0);

      await expectPgError(
        client.query(`INSERT INTO stores (name, slug, store_code) VALUES ('X', 'rls-new-store', 'RLSX')`),
        '42501',
      );
    });
  });
});
