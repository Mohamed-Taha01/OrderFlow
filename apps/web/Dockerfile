FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.12.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile --filter @orderflow/web...
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @orderflow/shared build && pnpm --filter @orderflow/web build

FROM nginx:1.27-alpine
COPY infra/nginx/nginx.conf /etc/nginx/nginx.conf
COPY infra/nginx/cloudflare-real-ip.conf /etc/nginx/cloudflare-real-ip.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
