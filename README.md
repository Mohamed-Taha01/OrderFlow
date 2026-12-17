# OrderFlow

Monorepo for the storefront (`apps/frontend`) and the API (`apps/backend`). Shared code is in `packages/shared`.

## Requirements

Node.js 24, pnpm 10, and Docker for PostgreSQL and Redis. NestJS 12 and Jest need Node 24. If you use nvm, run `nvm use` in this directory.

## Local

```bash
cp .env.example .env
docker compose up -d
pnpm install
pnpm db:migrate
pnpm dev
```

The admin is at http://localhost:5173 and the API is at http://127.0.0.1:3000/api/health. Open the admin on `localhost`, the origin in `APP_URL`: the API refuses form posts from any other origin. A store's storefront is at http://localhost:5173/s/{slug} locally and at `{slug}.orderflow.com` in production.

Two database URLs are in `.env`. `MIGRATION_DATABASE_URL` is the table owner that runs migrations. `DATABASE_URL` is the `orderflow_api` login the API uses, which cannot bypass row-level security. `pnpm db:migrate` creates that login, or updates its password, from `APP_DATABASE_PASSWORD`.

To delete one account (and its store, if it owns one) from the dev database, dry run first, then use `finish=COMMIT`:

```bash
docker compose exec -T postgres psql -U orderflow -d orderflow \
  -v email=someone@example.com -v finish=ROLLBACK -f - < apps/backend/scripts/delete-account.sql
```

Leave `MAIL_URL` empty locally. Each mail (email confirmation, password reset, invitation) is then written to `apps/backend/var/mail/` as an `.eml` file, which you can open to follow its link. Set `MAIL_URL` to an SMTP URL (`smtp://user:pass@host:587`) to send real mail.

`pnpm dev` runs the web app, the API, and the shared package watcher. Vite proxies `/api` and `/socket.io` to the API.

## Production images

```bash
docker compose --profile prod up -d --build
```

The `migrate` service runs first: `prisma migrate deploy` as the owner, then the `orderflow_api` login from `APP_DATABASE_PASSWORD`. The API starts only after it succeeds. Set `APP_URL`, `APP_DATABASE_PASSWORD`, `MAIL_URL`, and `MAIL_FROM` in the production environment. The API refuses to start in production without `MAIL_URL`.

Nginx serves the storefront on port 80, proxies `/api` and Socket.IO, and trusts Cloudflare's connecting IP. TLS terminates at Cloudflare.

### Photos in production

Product photos live in a public Cloudflare R2 bucket in production. In development nothing is needed: `STORAGE_DRIVER=local` keeps them in `apps/backend/var/uploads`, and the API serves them at `/api/files`.

Before the pilot goes live, the owner does this once:

1. In the Cloudflare dashboard, go to **R2 → Create bucket** and name it, for example `orderflow-photos`.
2. In the bucket's **Settings → Custom Domains**, connect a public domain such as `photos.<your-domain>`. That address is `PHOTOS_PUBLIC_URL`.
3. Under **R2 → Manage API tokens**, create a token with *Object Read & Write* on this bucket only. Keep the Access Key ID and the Secret Access Key.
4. Copy the account's S3 endpoint, `https://<account-id>.r2.cloudflarestorage.com`. That is `S3_ENDPOINT`.
5. Put `PHOTOS_PUBLIC_URL`, `S3_BUCKET`, `S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` in the production server's environment, never in git, then deploy. The API refuses to start without them.
6. Check that it works: upload one photo in the admin, and open its address in a private window.

Nginx needs no change: production photos come straight from R2, and `/api/files` answers only with `STORAGE_DRIVER=local`.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:db
pnpm test:e2e
```

`pnpm test:db` runs the database tests in `apps/backend/test/db` against a separate `orderflow_test` database, and `pnpm --filter @orderflow/api test:e2e` runs the API tests against `orderflow_e2e`. Each suite drops and recreates its database on every run, so it never touches your dev data. `pnpm test:e2e` at the root runs the Playwright browser tests on servers of their own: an API on port 3100 with the `orderflow_browser_e2e` database, recreated empty on each run, and a web server on port 5180. Your `pnpm dev` and its data are not touched, and both can run at the same time.

Leave `SENTRY_DSN` and `VITE_SENTRY_DSN` empty until a Sentry project exists. Phone numbers, addresses, and auth headers are removed before an event is sent.

## Spec-Driven Development

Features are built with [Spec Kit](https://github.com/github/spec-kit) v1.4.6. The engineering rules are in `.specify/memory/constitution.md`, and product behavior is in `plan.md`. In Claude Code, run the skills in this order for each feature:

1. `/speckit-specify` describes the feature (what and why).
2. `/speckit-clarify` resolves open questions. Optional.
3. `/speckit-plan` writes the technical plan and checks it against the constitution.
4. `/speckit-tasks` breaks the plan into tasks.
5. `/speckit-analyze` checks spec, plan, and tasks for consistency. Optional.
6. `/speckit-implement` carries out the tasks.

Specs are written to `specs/NNN-feature-name/`.
