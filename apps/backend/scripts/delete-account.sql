-- Deletes one account from the DEV database, with its store and that store's
-- members if it is an owner. Never for production: orders and stock history
-- are never deleted there (constitution IV).
--
-- Dry run (shows the counts, changes nothing):
--   docker compose exec -T postgres psql -U orderflow -d orderflow \
--     -v email=someone@example.com -v finish=ROLLBACK -f - < apps/backend/scripts/delete-account.sql
-- Delete: the same with finish=COMMIT.
--
-- Week 2 tables only. A store with catalog or orders (week 3 on) is refused
-- by their foreign keys, and nothing is deleted.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE target_user ON COMMIT DROP AS
  SELECT id FROM users WHERE email = lower(:'email');
CREATE TEMP TABLE target_store ON COMMIT DROP AS
  SELECT m.store_id AS id FROM store_memberships m
   WHERE m.is_owner AND m.user_id IN (SELECT id FROM target_user);
-- Everyone else in a store being deleted goes with it.
INSERT INTO target_user
  SELECT m.user_id FROM store_memberships m
   WHERE m.store_id IN (SELECT id FROM target_store)
     AND m.user_id NOT IN (SELECT id FROM target_user);

DELETE FROM member_invitations WHERE store_id IN (SELECT id FROM target_store)
   OR created_by IN (SELECT id FROM target_user)
   OR membership_id IN (SELECT id FROM store_memberships WHERE user_id IN (SELECT id FROM target_user));
DELETE FROM permission_denials WHERE store_id IN (SELECT id FROM target_store) OR user_id IN (SELECT id FROM target_user);
DELETE FROM store_memberships WHERE store_id IN (SELECT id FROM target_store) OR user_id IN (SELECT id FROM target_user);
DELETE FROM warehouses WHERE store_id IN (SELECT id FROM target_store);
DELETE FROM stores WHERE id IN (SELECT id FROM target_store);
DELETE FROM auth_sessions WHERE user_id IN (SELECT id::text FROM target_user);
DELETE FROM auth_email_tokens WHERE user_id IN (SELECT id::text FROM target_user);
DELETE FROM users WHERE id IN (SELECT id FROM target_user);
SELECT (SELECT count(*) FROM target_user) AS accounts_deleted, (SELECT count(*) FROM target_store) AS stores_deleted;
:finish;
