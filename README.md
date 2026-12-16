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

The storefront is at http://127.0.0.1:5173 and the API is at http://127.0.0.1:3000/api/health.

`pnpm dev` runs the web app, the API, and the shared package watcher. Vite proxies `/api` and `/socket.io` to the API.

## Production images

```bash
docker compose --profile prod up -d --build
```

Nginx serves the storefront on port 80, proxies `/api` and Socket.IO, and trusts Cloudflare's connecting IP. TLS terminates at Cloudflare.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:db
pnpm test:e2e
```

`pnpm test:db` runs the database tests in `apps/backend/test/db` against a separate `orderflow_test` database. The suite drops and recreates that database on every run, so it never touches your dev data.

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
