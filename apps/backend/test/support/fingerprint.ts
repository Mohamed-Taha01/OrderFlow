import type { Pool } from 'pg';

/**
 * One hash per table for one store's rows, over every table with a
 * `store_id` column, plus the store row itself (specs/012-release-candidate
 * research.md R10). Read through the owner pool, so it sees what RLS would
 * hide from the API. Two equal fingerprints mean nothing of that store was
 * inserted, changed, or deleted in between. A new table is covered on its own,
 * because the list comes from the catalog.
 */
export async function fingerprint(db: Pool, storeId: string): Promise<Record<string, string>> {
  const { rows: tables } = await db.query<{ table_name: string }>(
    `SELECT c.table_name
       FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema = 'public' AND c.column_name = 'store_id'
      ORDER BY c.table_name`,
  );
  const hashes: Record<string, string> = {};
  for (const { table_name: table } of tables) {
    const { rows } = await db.query<{ hash: string | null }>(
      `SELECT md5(string_agg(row_to_json(t)::text, '|' ORDER BY row_to_json(t)::text)) AS hash
         FROM ${quoteIdent(table)} t WHERE t.store_id = $1`,
      [storeId],
    );
    hashes[table] = rows[0].hash ?? 'empty';
  }
  const { rows } = await db.query<{ hash: string }>(
    `SELECT md5(row_to_json(s)::text) AS hash FROM stores s WHERE s.id = $1`,
    [storeId],
  );
  hashes.stores = rows[0].hash;
  return hashes;
}

function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Unexpected table name: ${name}`);
  return `"${name}"`;
}
