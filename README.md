# OrderFlow

Monorepo for the storefront (`apps/frontend`) and the API (`apps/backend`). Shared code is in `packages/shared`.

## Requirements

Node.js 24, pnpm 10, and Docker for PostgreSQL and Redis. NestJS 12 and Jest need Node 24. If you use nvm, run `nvm use` in this directory.

## Local

```bash
cp .env.example .env
docker compose up -d
pnpm install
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
pnpm test:e2e
```

Leave `SENTRY_DSN` and `VITE_SENTRY_DSN` empty until a Sentry project exists. Phone numbers, addresses, and auth headers are removed before an event is sent.
