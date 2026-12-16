# Contract: Database Interface (week 2)

These additions extend [../../001-data-model/contracts/database.md](../../001-data-model/contracts/database.md).
Later weeks may rely on them.

## Roles

| Role | Login | Contract |
|---|---|---|
| owner | yes | Runs migrations (`MIGRATION_DATABASE_URL`) |
| `orderflow_app` | no | Holds the grants. Every RLS policy is `TO orderflow_app` |
| `orderflow_api` | yes | Member of `orderflow_app`, `NOBYPASSRLS`, owns nothing. The API's `DATABASE_URL`. Created or updated by `scripts/ensure-app-user.ts` from `APP_DATABASE_PASSWORD`, never by a migration |

## Store context

| Setting | Set by | Effect |
|---|---|---|
| `app.store_id` | `withTenant(storeId, fn)` with `set_config('app.store_id', $1, true)` | Rows of that store are visible and writable |
| `app.user_id` | `withUser(userId, fn)` with `set_config('app.user_id', $1, true)` | The caller's own membership rows are readable |

Both settings are **transaction-local**. Outside such a transaction, the application role sees
no operational row.

`app_store_id()` and `app_user_id()` return the setting as a uuid, or null.

## Rule for every later table

A table with `store_id` MUST, in the migration that creates it:

1. `ENABLE` and `FORCE ROW LEVEL SECURITY`.
2. Add a policy `TO orderflow_app USING (store_id = app_store_id()) WITH CHECK (store_id = app_store_id())`.
3. Grant `orderflow_app` access as AGENTS.md describes.

`test/db/row-level-security.db-spec.ts` fails if any table with `store_id` misses steps 1 or 2.

## Function `find_invitation`

```sql
find_invitation(p_token_hash bytea) RETURNS TABLE (id uuid, store_id uuid)
```

`SECURITY DEFINER`, `search_path` pinned. It returns the row only when the invitation is
unused, unrevoked, and unexpired. `EXECUTE` is granted to `orderflow_app`. It is the only way
to read an invitation without the store context.
