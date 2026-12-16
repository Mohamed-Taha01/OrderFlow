-- User Story 3: row-level security (research.md R7, data-model.md § Row-level security).
--
-- The API logs in as orderflow_api, a member of orderflow_app that owns no
-- table and cannot bypass RLS. FORCE also binds the table owner's own
-- non-superuser sessions. A forgotten `where store_id` then returns nothing
-- instead of another store's rows (constitution II).
--
-- The settings are transaction-local (`set_config(..., true)` in withTenant
-- and withUser), so they never leak through the connection pool (FR-023).

CREATE FUNCTION app_store_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.store_id', true), '')::uuid $$;

CREATE FUNCTION app_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

GRANT EXECUTE ON FUNCTION app_store_id() TO orderflow_app;
GRANT EXECUTE ON FUNCTION app_user_id() TO orderflow_app;

-- Every table with store_id: one store policy. A table added later with
-- store_id needs the same (row-level-security.db-spec.ts checks it).
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.table_name AS name
      FROM information_schema.columns c
      JOIN information_schema.tables tb
        ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
     WHERE c.table_schema = 'public'
       AND c.column_name = 'store_id'
       AND tb.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t.name);
    EXECUTE format(
      'CREATE POLICY store_isolation ON %I TO orderflow_app
         USING (store_id = app_store_id()) WITH CHECK (store_id = app_store_id())',
      t.name
    );
  END LOOP;
END;
$$;

-- A member reads their own membership before any store is known (sign-in,
-- /auth/me, the active-member guard). Writes still need the store.
CREATE POLICY own_membership ON store_memberships FOR SELECT TO orderflow_app
  USING (user_id = app_user_id());

-- stores: identity is public (the storefront resolves a slug), changes need the store.
ALTER TABLE stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE stores FORCE ROW LEVEL SECURITY;
CREATE POLICY stores_read ON stores FOR SELECT TO orderflow_app USING (true);
CREATE POLICY stores_insert ON stores FOR INSERT TO orderflow_app
  WITH CHECK (id = app_store_id());
CREATE POLICY stores_update ON stores FOR UPDATE TO orderflow_app
  USING (id = app_store_id()) WITH CHECK (id = app_store_id());
