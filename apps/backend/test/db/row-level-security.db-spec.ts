import { asApp, closePool, expectPgError, getPool, inTransaction } from './support/db';
import { createOrder, createStore, createUser, createVariantWithStock } from './support/factories';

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

  /**
   * specs/012-release-candidate research.md R12 (FR-020): "has a policy" is
   * not enough, since `USING (true)` would pass. Each orderflow_app policy on a
   * store-scoped table must be the store rule, except the one reviewed below.
   */
  it("every orderflow_app policy on a store-scoped table is the store rule, in USING and WITH CHECK", async () => {
    const reviewed: Record<string, string> = {
      // A member reads their own membership row before any store is known (withUser).
      'store_memberships.own_membership': '(user_id = app_user_id())',
    };
    const { rows } = await getPool().query<{ name: string; policy: string; qual: string | null; check: string | null }>(`
      SELECT p.tablename AS name, p.policyname AS policy, p.qual, p.with_check AS check
        FROM pg_policies p
       WHERE p.schemaname = 'public' AND 'orderflow_app' = ANY (p.roles)
         AND EXISTS (SELECT 1 FROM information_schema.columns c
                      WHERE c.table_schema = 'public' AND c.table_name = p.tablename AND c.column_name = 'store_id')
       ORDER BY 1, 2`);
    expect(rows.length).toBeGreaterThanOrEqual(20);
    const rule = '(store_id = app_store_id())';
    const off = rows.filter((row) => {
      const exception = reviewed[`${row.name}.${row.policy}`];
      if (exception) return row.qual !== exception;
      return (row.qual !== null && row.qual !== rule) || (row.check !== null && row.check !== rule) || (row.qual ?? row.check) === null;
    });
    expect(off).toEqual([]);
  });

  it("as orderflow_app under store A, no row of store B is visible or updatable in any store-scoped table", async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      for (const store of [a, b]) {
        const userId = await createUser(client);
        await client.query('INSERT INTO store_memberships (store_id, user_id) VALUES ($1, $2)', [store.id, userId]);
        const variant = await createVariantWithStock(client, store, { physical: 5 });
        const order = await createOrder(client, store, { lines: [{ variantId: variant.variantId, quantity: 1 }] });
        await client.query(
          `INSERT INTO picking_records (store_id, order_item_id, expected_quantity, picked_quantity, status, picked_by)
           VALUES ($1, $2, 1, 1, 'Picked', $3)`,
          [store.id, order.itemIds[0], userId],
        );
      }

      const { rows: tables } = await client.query<{ name: string; updatable: string | null }>(`
        SELECT c.table_name AS name,
               (SELECT p.column_name FROM information_schema.column_privileges p
                 WHERE p.table_schema = 'public' AND p.table_name = c.table_name
                   AND p.grantee = 'orderflow_app' AND p.privilege_type = 'UPDATE'
                 ORDER BY p.column_name LIMIT 1) AS updatable
          FROM information_schema.columns c
          JOIN information_schema.tables t
            ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
         WHERE c.table_schema = 'public' AND c.column_name = 'store_id'
         ORDER BY 1`);

      // What B holds, seen as the owner.
      const held: Record<string, number> = {};
      for (const { name } of tables) {
        const { rows } = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${name}" WHERE store_id = $1`, [b.id]);
        held[name] = rows[0].n;
      }
      expect(Object.values(held).filter((n) => n > 0).length).toBeGreaterThanOrEqual(8);

      await asApp(client, a.id);
      const leaks: string[] = [];
      for (const { name, updatable } of tables) {
        const seen = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${name}" WHERE store_id = $1`, [b.id]);
        if (seen.rows[0].n !== 0) leaks.push(`${name}: reads ${seen.rows[0].n} of B's ${held[name]} rows`);
        if (updatable) {
          const updated = await client.query(`UPDATE "${name}" SET "${updatable}" = "${updatable}" WHERE store_id = $1`, [b.id]);
          if (updated.rowCount !== 0) leaks.push(`${name}: updates ${updated.rowCount} of B's rows`);
        }
      }
      expect(leaks).toEqual([]);
    });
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
