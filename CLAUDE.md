# OrderFlow

Multi-tenant commerce and order-operations platform. The pilot is one Egyptian sportswear store.

`plan.md` is the execution source of truth for business rules, statuses, and scope. Read the relevant section before changing order, inventory, or permission behavior. Section 5.2 lists what is out of the MVP.

## Layout

- `apps/backend`: NestJS API, Prisma (PostgreSQL), Redis, BullMQ, Socket.IO. Jest. See `apps/backend/AGENTS.md`.
- `apps/frontend`: React, Vite, TanStack Query, Zustand, Tailwind, shadcn/ui. Vitest.
- `packages/shared`: Zod schemas shared by both apps, such as phone normalization and Sentry scrubbing. Vitest. Build it before the apps use it.
- `e2e`: Playwright.

Package names stay `@orderflow/api` and `@orderflow/web`, so use those with `pnpm --filter`.

## Commands

Node 24 and pnpm 10. Run from the root.

```bash
pnpm dev               # shared watcher, API, and web
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
docker compose up -d   # PostgreSQL and Redis
```

## Rules

- Inventory, status, and money rules run on the server, inside transactions. The frontend is never the source of truth.
- Every operational table carries `store_id`.
- Phones are stored as `+20` E.164 through the shared schema.
- Never send phone numbers, addresses, auth headers, or cookies to Sentry.
- The storefront is Arabic RTL by default and English LTR. No hardcoded direction.
