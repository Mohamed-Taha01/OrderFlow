FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.12.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/backend/package.json apps/backend/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile --filter @orderflow/api...
COPY packages/shared packages/shared
COPY apps/backend apps/backend
ENV DATABASE_URL=postgresql://orderflow:orderflow@localhost:5432/orderflow
RUN pnpm --filter @orderflow/shared build \
  && pnpm --filter @orderflow/api exec prisma generate \
  && pnpm --filter @orderflow/api build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
WORKDIR /app/apps/backend
EXPOSE 3000
CMD ["node", "dist/main.js"]
