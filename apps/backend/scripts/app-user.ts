import { Client } from 'pg';

/**
 * The login the API connects with (contracts/database.md § Roles): a member of
 * `orderflow_app`, which holds the grants and the RLS policies, and never the
 * table owner, so row-level security always applies to it.
 *
 * It is created here and not in a migration, because a migration would carry
 * its password. Roles are cluster-wide: the dev and test databases share it.
 */
export const APP_LOGIN = 'orderflow_api';

/** Creates the login, or sets its password and attributes if it exists. Never logs the password. */
export async function ensureAppUser(
  ownerUrl: string,
  password: string,
): Promise<void> {
  if (!password) {
    throw new Error('APP_DATABASE_PASSWORD is empty.');
  }
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_roles WHERE rolname = $1',
      [APP_LOGIN],
    );
    const verb = rowCount ? 'ALTER' : 'CREATE';
    // format() quotes the password as a literal on the server side.
    const { rows } = await client.query<{ sql: string }>(
      `SELECT format(
         '%s ROLE %I LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT PASSWORD %L',
         $1::text, $2::text, $3::text
       ) AS sql`,
      [verb, APP_LOGIN, password],
    );
    await client.query(rows[0].sql);
    await client.query(`GRANT orderflow_app TO ${APP_LOGIN}`);
  } finally {
    await client.end();
  }
}
