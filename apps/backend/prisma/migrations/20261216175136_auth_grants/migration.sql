-- Week 2, T011: grants for the sign-in tables and the new user columns
-- (specs/002-store-onboarding/data-model.md, research.md R1).
--
-- auth_sessions and auth_email_tokens are the stores @nestjs/authentication
-- needs. They are global (no store_id, so no RLS) and are not an audit
-- trail: expired rows are deleted, so DELETE is granted.

GRANT SELECT, INSERT, UPDATE ("last_active_at"), DELETE ON "auth_sessions" TO orderflow_app;
GRANT SELECT, INSERT, DELETE ON "auth_email_tokens" TO orderflow_app;

-- The week-1 app_role migration granted UPDATE as a column list of the
-- columns that existed then. The two new columns need their own grant.
GRANT UPDATE ("password_hash", "email_verified_at") ON "users" TO orderflow_app;

-- Sign-in tokens are not audit rows: they must stay bounded (the package
-- contract), so they can never be checked by the "append-only" grants test.
-- CHECKs that keep them meaningful:
ALTER TABLE "auth_sessions"
  ADD CONSTRAINT "auth_sessions_mfa_check" CHECK ("mfa" IS NULL OR "mfa" IN ('pending', 'verified'));
ALTER TABLE "auth_email_tokens"
  ADD CONSTRAINT "auth_email_tokens_purpose_check" CHECK ("purpose" IN ('password-reset', 'email-verification'));
