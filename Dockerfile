# syntax=docker/dockerfile:1
#
# Production images, built from the repository root:
#   docker build --target server -t finsmartdoc-server .   # API, worker, migrations, demo seed
#   docker build --target web    -t finsmartdoc-web .      # Next.js front end
# compose.prod.yaml builds both. See docs/DEPLOY.md.

ARG NODE_IMAGE=node:24.22.3-trixie-slim

# ---------- shared base: Node + pnpm (via corepack, version from package.json) ----------
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
# Every workspace manifest, so the lockfile matches and installs are cached per change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/storage/package.json packages/storage/
COPY packages/local-ai/package.json packages/local-ai/
COPY packages/eval/package.json packages/eval/

# ---------- server: API + worker (TypeScript run through tsx) ----------
FROM base AS server
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod \
      --filter "@finsmartdoc/api..." --filter "@finsmartdoc/worker..."
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/db packages/db
COPY packages/storage packages/storage
COPY apps/api apps/api
COPY apps/worker apps/worker
# Sample documents loaded by the demo seed (invented content).
COPY packages/eval/corpus/files packages/eval/corpus/files
ENV NODE_ENV=production
USER node
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "--import", "tsx", "src/main.ts"]

# ---------- web build ----------
FROM base AS web-build
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@finsmartdoc/web..." --filter finsmartdoc
COPY tsconfig.base.json ./
COPY packages/local-ai packages/local-ai
COPY apps/web apps/web
# Baked into the build (Next computes rewrites at build time).
ARG API_INTERNAL_URL=http://api:4000
ARG MAX_UPLOAD_BYTES=26214400
ENV API_INTERNAL_URL=${API_INTERNAL_URL} \
    MAX_UPLOAD_BYTES=${MAX_UPLOAD_BYTES} \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @finsmartdoc/web build

# ---------- web runtime ----------
FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
