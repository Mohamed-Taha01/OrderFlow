# Data Model: Merchant Sign-up, Store Creation, and Store Access

Week 1 created every plan.md §14 entity ([../001-data-model/data-model.md](../001-data-model/data-model.md)).
This week only adds columns, tables for sign-in, one constraint, and row-level security
(E-01: additive only). Conventions are as in week 1.

## Changed tables

### `users` (global)

| Column | Change | Rule |
|---|---|---|
| `password_hash` | **new**, text null | Set at registration or when an invitation is accepted. Null means invited and not accepted yet: sign-in refuses it (FR-018b). Never selected outside the auth service |
| `email_verified_at` | **new**, timestamptz null | Set by email confirmation (E-13) or by accepting an invitation (E-12). Store creation requires it |
| `auth_ref` | unchanged | Not used: sign-in is our own (research.md R1). Stays null |

`email` keeps its week-1 rule `email = lower(email)`. The API lowercases and trims before every
lookup.

### `store_memberships`

| Change | Rule |
|---|---|
| **new** UNIQUE `(user_id)` | One store per account in the pilot (FR-012, FR-018, research.md R5) |
| **new** *SQL* CHECK `permissions <@ ARRAY[...17 keys]` | Only plan.md §10 keys (spec edge case). Updated by migration when a key is added |
| **new** *SQL* trigger `store_memberships_owner_permissions` | `BEFORE INSERT OR UPDATE`. When `is_owner`, sets `permissions` to the full key list, so the owner always holds every permission (FR-015) |

The existing rules stay: one owner per store, and the owner cannot be `Disabled`.

### `stores`

No column change. The *SQL* CHECK for the slug pattern exists. **New** *SQL* CHECK:
`slug NOT IN ('www','api','admin','app','s','static','assets','mail')`. It mirrors
`RESERVED_SLUGS` in `packages/shared`.

## New tables

### `member_invitations` (store-scoped, research.md R4)

| Column | Type | Rule |
|---|---|---|
| `id` | uuid | PK |
| `store_id` | uuid | → `stores`. Kept for the composite link and RLS |
| `membership_id` | uuid | composite FK `(store_id, membership_id)` → `store_memberships` |
| `token_hash` | bytea | UNIQUE. SHA-256 of the 32-byte token. The token itself is never stored |
| `expires_at` | timestamptz | `created_at + 72 hours` |
| `used_at` | timestamptz null | Set once |
| `revoked_at` | timestamptz null | Set when a newer invitation is sent |
| `created_by` | uuid | → `users` (the owner) |
| `created_at` | timestamptz | |

- *SQL* CHECK `NOT (used_at IS NOT NULL AND revoked_at IS NOT NULL)`.
- *SQL* partial UNIQUE `(membership_id) WHERE used_at IS NULL AND revoked_at IS NULL`: at most
  one open invitation per member.
- Because it has `store_id`, it gets the store policy. Acceptance happens before the store is
  known, so the accept path first looks up the token through the SECURITY DEFINER function
  `find_invitation(token_hash bytea)`. That function returns only `(id, store_id)`, and the
  API then opens `withTenant(store_id)`.
- Grants to `orderflow_app`: SELECT, INSERT, UPDATE (`used_at`, `revoked_at`). No DELETE.

### `auth_sessions` and `auth_email_tokens` (global)

These are the stores the `@nestjs/authentication` contract requires (research.md R1). Their
columns follow the contract the package documents: for sessions, the token hash, user id,
created, last seen, absolute and idle expiry, and the method; for email tokens, the token hash,
user id, purpose, email, and expiry. The exact columns are fixed by the first task against
`authenticationStoreContract()`.

- No `store_id`, no RLS.
- Grants to `orderflow_app`: SELECT, INSERT, UPDATE, DELETE. Expired session rows are deleted;
  they are not an audit trail.

## Row-level security (research.md R7)

| Table group | Policy for `orderflow_app` |
|---|---|
| Every table with `store_id` (categories … permission_denials, member_invitations) | `FORCE`; `USING/WITH CHECK store_id = app_store_id()` |
| `store_memberships` | as above, plus read `user_id = app_user_id()` |
| `stores` | SELECT all; INSERT/UPDATE `id = app_store_id()` |
| `users`, `auth_sessions`, `auth_email_tokens` | no RLS |

The settings `app.store_id` and `app.user_id` are set with `set_config(..., true)` inside
`withTenant` and `withUser` only.

**Database roles**

| Role | Kind | Used by |
|---|---|---|
| owner (`orderflow` locally) | owns tables | `prisma migrate`, `ensure-app-user` |
| `orderflow_app` | NOLOGIN, week 1 | holds grants and policies |
| `orderflow_api` | **new**, LOGIN, member of `orderflow_app`, NOBYPASSRLS | the API (`DATABASE_URL`) |

## Flows and their transactions

| Flow | One transaction | After commit |
|---|---|---|
| Register | insert user (email, password hash) | send confirmation mail, sign in |
| Confirm email | module verifies token, set `email_verified_at` | — |
| Create store | `set_config(app.store_id, newId)`, insert store, warehouse (trigger), owner membership | — |
| Add employee | insert user (no password), membership, invitation | send invitation mail |
| Resend invitation | revoke open invitations, insert new | send invitation mail |
| Accept invitation | lock invitation, check, set password and verified, mark used | sign in |
| Change permissions / disable | update membership (not the owner) | — |
| Permission denied | insert `permission_denials` | respond 403 |
| Reset password | module: update password hash, end sessions | — |

## Validation rules (shared, `packages/shared`)

| Field | Rule |
|---|---|
| email | trimmed, lowercased, valid address |
| password | 10–128 characters |
| store name | 1–80 characters after trim |
| slug | 3–40 characters, `^[a-z0-9](-?[a-z0-9])*$`, not reserved |
| store code | uppercased, `^[A-Z]{4}$` |
| permissions | subset of `PERMISSION_KEYS`, no duplicates |
