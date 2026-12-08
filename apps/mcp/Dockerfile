# Build context: repository root (see docker-compose.yml).
FROM node:24-alpine
RUN corepack enable
WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/mcp/package.json apps/mcp/
RUN pnpm install --frozen-lockfile --filter mcp

COPY apps/mcp apps/mcp
RUN pnpm --filter mcp build

WORKDIR /repo/apps/mcp
ENV NODE_ENV=production PORT=3100
EXPOSE 3100
CMD ["node", "dist/main.js"]
