# syntax=docker/dockerfile:1
FROM node:22-slim AS build
ENV CI=true
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @dog/client build

FROM node:22-slim
ENV NODE_ENV=production PORT=4029 CLIENT_DIST=/app/apps/client/dist
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 4029
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
WORKDIR /app/apps/server
CMD ["node_modules/.bin/tsx", "src/index.ts"]
