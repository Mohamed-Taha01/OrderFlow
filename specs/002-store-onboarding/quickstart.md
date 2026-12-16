# Quickstart: Validate Week 2 (Store Onboarding)

How to prove this feature works on a fresh clone. What each check covers is in
[spec.md](./spec.md). The rules are in [data-model.md](./data-model.md) and
[contracts/](./contracts/).

## Prerequisites

- Node 24, pnpm 10.12.1, Docker with `pnpm db:up` running.
- `.env` copied from `.env.example`. New variables this week:

| Variable | Local value | Purpose |
|---|---|---|
| `MIGRATION_DATABASE_URL` | `postgresql://orderflow:orderflow@localhost:5432/orderflow` | Owner; migrations and `ensure-app-user` |
| `DATABASE_URL` | `postgresql://orderflow_api:<APP_DATABASE_PASSWORD>@localhost:5432/orderflow` | The API's non-owner login |
| `APP_DATABASE_PASSWORD` | any local value | Password for `orderflow_api` |
| `MAIL_URL` | empty | Empty writes mails to `apps/backend/var/mail/*.eml` |
| `MAIL_FROM` | `OrderFlow <no-reply@localhost>` | Sender |
| `APP_URL` | `http://localhost:5173` | Base for links in mails |
| `VITE_PLATFORM_DOMAIN` | `localhost` | Storefront host resolution |

## 1. Migrate and create the API login

```bash
pnpm install
pnpm db:migrate     # applies the week-2 migrations, then runs ensure-app-user
pnpm --filter @orderflow/api db:drift
```

**Expected**: the new migrations (`auth_tables`, `rls`, and the rest) are applied. `db:drift`
exits 0. `psql` shows that `orderflow_api` exists, is `NOBYPASSRLS`, and is a member of
`orderflow_app`.

## 2. Shared rules

```bash
pnpm --filter @orderflow/shared test
```

**Expected**: the slug, store code, email, and password schemas, and the presets, pass. The
reserved slugs are refused.

## 3. Database rules and isolation (scenario 12, database part)

```bash
pnpm test:db
```

**Expected**:

- `row-level-security` and `scenario-12-tenant-isolation` pass. As `orderflow_app` with store A
  set, store B's rows are invisible and writes to B fail. With no store set, nothing is visible.
- Every table with `store_id` has forced RLS.
- The week-1 suites still pass, and the six week-7 and week-10 scenarios stay pending.

## 4. API flows (scenario 14, scenario 12, members)

```bash
pnpm --filter @orderflow/api test       # unit + auth store contract
pnpm --filter @orderflow/api test:e2e
```

**Expected**:

- Register, read the confirmation link from the in-memory mail, verify, create `runx`/`RUNX`,
  and `GET /auth/me` shows the owner with all 17 keys.
- A second account gets 409 for the same slug and the same code. Of 20 concurrent creations
  with one slug, exactly one wins (SC-002).
- Owner invites an employee with the moderator preset. The employee accepts with a password and
  is refused `settings.manage` with 403. One `permission_denials` row exists (SC-005).
- Owner disables the employee. The employee's next request gets 403 (SC-004).
- Store A's member asks for store B's member by id and gets 404.

## 5. In the browser

```bash
pnpm dev
```

1. Open `http://localhost:5173`. The admin appears in Arabic, right to left.
2. Register, then open the newest file in `apps/backend/var/mail/` and follow its link.
3. Create the store. You land in its admin as owner.
4. Under members, add an employee with a preset. Open their `.eml` link in a private window and
   set a password.
5. Switch the language to English. Every screen is left to right with no layout break (SC-006).
6. Open `http://localhost:5173/s/runx` and `GET /api/public/stores/runx`. The store's public
   identity resolves. `/s/nope` gives not found.

```bash
pnpm test:e2e   # Playwright scenario 14
```

## 6. Gate before merge

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm test:db && pnpm test:e2e
```

## Results (2026-12-16, during /speckit-implement)

Run on the existing dev database after `pnpm db:deploy`, not on a volume recreated with
`pnpm db:down -v`, which would have deleted local data.

| Check | Result |
|---|---|
| 1. Migrate, app login, drift | Applied; `orderflow_api` ready; `db:drift` reports no difference |
| 2. `@orderflow/shared` tests | 175 passed |
| 3. `pnpm test:db` | 169 passed, 7 pending (weeks 7 and 10) |
| 4. API unit and e2e | 48 unit (1 pending), 39 e2e passed |
| 5. Browser (Playwright, Arabic and English) | 4 passed, also 3 times in a row with `--repeat-each 3` |
| 6. Merge gate and `pnpm build` | Green |

Timings measured by the browser tests (automated, on one machine; no mail delivery delay):

- SC-001: registration to the store's admin, including opening the confirmation mail:
  about 4.5 s (`scenario-14-merchant-creates-store.spec.ts`).
- SC-001a: invitation mail to the store's admin: under 3 s (`members-and-storefront.spec.ts`).

**Still to do by hand**: the timed human run of both journeys (the 5-minute and 2-minute
targets) on a fresh `pnpm db:down -v && pnpm db:up`, with a person reading the mail.

