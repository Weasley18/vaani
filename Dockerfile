FROM node:24-slim AS base
RUN npm install -g pnpm@10.13.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared packages/shared

FROM base AS web
COPY apps/web apps/web
COPY evaluation/results evaluation/results
RUN pnpm install --frozen-lockfile --filter @vaani/web...
RUN pnpm --filter @vaani/web build

FROM base
ENV NODE_ENV=production WEB_DIST=/app/apps/web/dist PORT=4000
COPY apps/server apps/server
RUN pnpm install --frozen-lockfile --prod --filter @vaani/server...
COPY --from=web /app/apps/web/dist apps/web/dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Node runs the TypeScript sources directly. Pending migrations are applied before the server starts listening.
CMD ["node", "apps/server/src/main.ts"]
