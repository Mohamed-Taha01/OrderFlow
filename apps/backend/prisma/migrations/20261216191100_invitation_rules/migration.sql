-- User Story 4: employee invitations (E-12, research.md R4, data-model.md
-- § member_invitations, contracts/database.md § Function find_invitation).

-- A link is either used or revoked, never both.
ALTER TABLE member_invitations
  ADD CONSTRAINT member_invitations_used_or_revoked_check
  CHECK (NOT (used_at IS NOT NULL AND revoked_at IS NOT NULL));

-- At most one open invitation per member: a resend revokes the old one first.
CREATE UNIQUE INDEX member_invitations_one_open
  ON member_invitations (membership_id)
  WHERE used_at IS NULL AND revoked_at IS NULL;

-- Grants: never deleted, and only the two end markers change.
GRANT SELECT, INSERT ON member_invitations TO orderflow_app;
GRANT UPDATE (used_at, revoked_at) ON member_invitations TO orderflow_app;

-- The store policy, as every table with store_id has (20261216190000_rls).
ALTER TABLE member_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY store_isolation ON member_invitations TO orderflow_app
  USING (store_id = app_store_id()) WITH CHECK (store_id = app_store_id());

-- FORCE binds the owner too when it is not a superuser, and find_invitation
-- runs as the owner: let the owner read, and nothing else.
DO $$
BEGIN
  EXECUTE format(
    'CREATE POLICY find_invitation_owner_read ON member_invitations FOR SELECT TO %I USING (true)',
    current_user
  );
END;
$$;

-- The only way to read an invitation before the store is known: the open,
-- unexpired one with this token hash, as (id, store_id). The API then opens
-- withTenant(store_id) and locks the row there.
CREATE FUNCTION find_invitation(p_token_hash bytea)
RETURNS TABLE (id uuid, store_id uuid)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT i.id, i.store_id
    FROM public.member_invitations i
   WHERE i.token_hash = p_token_hash
     AND i.used_at IS NULL
     AND i.revoked_at IS NULL
     AND i.expires_at > now()
$$;

REVOKE ALL ON FUNCTION find_invitation(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_invitation(bytea) TO orderflow_app;
