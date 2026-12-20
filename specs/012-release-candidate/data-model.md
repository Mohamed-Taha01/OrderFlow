# Data Model: Release Candidate

Week 12 changes one table, `stores`. Everything else is tests. Research references: R1, R2, R6,
R12.

## Migration `store_identity`

Prisma part (`prisma migrate dev --create-only --name store_identity`), five nullable columns on
`stores`:

| Column | Prisma field | Type | Default |
|---|---|---|---|
| `description` | `description` | `text` | `NULL` |
| `contact_phone` | `contactPhone` | `text` | `NULL` |
| `contact_email` | `contactEmail` | `text` | `NULL` |
| `contact_address` | `contactAddress` | `text` | `NULL` |
| `logo_storage_key` | `logoStorageKey` | `text` | `NULL` |

Hand-written part, appended to the same `migration.sql`:

| Constraint | Rule |
|---|---|
| `stores_description_length_check` | `description IS NULL OR char_length(description) BETWEEN 1 AND 500` |
| `stores_contact_phone_check` | `contact_phone IS NULL OR contact_phone ~ '^\+20(10\|11\|12\|15)[0-9]{8}$'` |
| `stores_contact_email_check` | `contact_email IS NULL OR (char_length(contact_email) <= 254 AND contact_email = lower(contact_email) AND contact_email LIKE '%_@_%')` |
| `stores_contact_address_length_check` | `contact_address IS NULL OR char_length(contact_address) BETWEEN 1 AND 200` |
| `stores_primary_color_check` | `primary_color IS NULL OR primary_color ~ '^#[0-9a-f]{6}$'` |
| `stores_logo_pair_check` | `(logo_url IS NULL) = (logo_storage_key IS NULL)` |
| `stores_name_length_check` | `char_length(name) <= 80` (the shared rule; `stores_name_not_empty_check` exists) |

Before adding `stores_primary_color_check` and `stores_name_length_check`, the migration
lowercases existing colors and fails loudly (no silent rewrite) if a row breaks either rule. Store
creation never set a color, so none is expected.

Grants:

```sql
GRANT UPDATE (description, contact_phone, contact_email, contact_address, logo_storage_key)
  ON stores TO orderflow_app;
REVOKE UPDATE (slug, currency, timezone) ON stores FROM orderflow_app;
```

No RLS change: `stores_update` already limits writes to `id = app_store_id()`, and `stores_read`
stays `USING (true)` (R12). No new table, index, function, or trigger.

`pnpm --filter @orderflow/api db:drift` must report no difference.

## Store (after week 12)

| Field | Editable by `settings.manage` | Shown on storefront |
|---|---|---|
| `name` | yes, 1–80 | header, footer, page title |
| `logo_url` / `logo_storage_key` | through `PUT`/`DELETE …/logo` | header, footer |
| `primary_color` | yes, `#rrggbb` or `NULL` | brand color |
| `default_language` | yes, `ar` / `en` | initial locale |
| `description` | yes, ≤ 500 or `NULL` | footer |
| `contact_phone` | yes, `+20` E.164; once set, not clearable | footer: call, WhatsApp |
| `contact_email` | yes, or `NULL` | footer: mailto |
| `contact_address` | yes, ≤ 200 or `NULL` | footer |
| `shipping_fee`, `low_stock_threshold`, `require_different_reviewer` | yes (week 11) | fee in quote |
| `slug`, `store_code`, `currency`, `timezone` | no (revoked or never granted) | address only |
| `status`, `created_at`, `id` | no | — |

A save writes only the fields sent (R3). Identity is not a status change, so no status-history row
is written (as in week 11).

## Logo lifecycle

```text
none ──PUT logo──▶ set(url, key) ──PUT logo──▶ set(url', key')   (old file deleted after commit)
  ▲                    │
  └────DELETE logo─────┘                                          (file deleted after commit)
```

A failed transaction deletes the newly uploaded file. A file that cannot be deleted is logged and
left behind, as for product photos.

## Test-only structures (no schema)

- **Store fingerprint** (R10): `md5` over the rows of every table that has a `store_id` column,
  for one store, read through the owner pool.
- **Route inventory** (R9): `METHOD /api/path` keys from Nest metadata, `ISOLATION_CASES`, and
  `STORELESS_ROUTES` in `apps/backend/test/support/`.
