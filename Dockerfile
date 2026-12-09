# syntax=docker/dockerfile:1

# Build stage: frozen workspace install, then the client and bundled server.
FROM oven/bun:1.4.5 AS build
WORKDIR /app

# Manifests first so a source-only change reuses the install layer.
COPY package.json bun.lock bunfig.toml tsconfig.json tsconfig.base.json ./
COPY client/package.json client/
COPY server/package.json server/
COPY shared/package.json shared/
COPY content/package.json content/
RUN bun install --frozen-lockfile

COPY client/ client/
COPY server/ server/
COPY shared/ shared/
COPY content/ content/
RUN bun run build

# Runtime stage: only the two build outputs and the module-type manifest.
FROM oven/bun:1.4.5

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build --chown=bun:bun /app/server/dist server/dist
COPY --from=build --chown=bun:bun /app/client/dist client/dist
COPY --chown=bun:bun package.json ./

# The run-history store's default DATABASE_PATH is data/emberfall.sqlite;
# the bun user must be able to create it on first boot.
RUN mkdir -p data && chown bun:bun data

USER bun

EXPOSE 3000
CMD ["bun", "server/dist/index.js"]
