# ---- Build Stage ----
FROM node:22-alpine AS builder

WORKDIR /app

# Copy lockfile and manifests first for layer caching
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# Copy source
COPY . .

# npm ci ran with --ignore-scripts, so the postinstall `prisma generate` must run explicitly.
# The generated client (apps/api/src/generated) is bundled into main.cjs by tsdown.
RUN npx prisma generate --config apps/api/prisma.config.ts

# Build the api app with the oxc toolchain (tsdown) and prune the lockfile.
# The prune target depends on build, so this produces main.cjs plus a pruned
# package.json + package-lock.json + workspace_modules in the output directory.
RUN npx nx run api:prune --configuration=production

# Install production-only packages against the pruned lockfile
WORKDIR /app/dist/apps/api
RUN npm ci --omit=dev --ignore-scripts

# ---- Migrations ----
# One-shot image that applies pending Prisma migrations, then exits:
#   docker build -f apps/api/Dockerfile --target migrate -t polaris-api-migrate .
#   docker run --rm -e DATABASE_URL=... polaris-api-migrate
FROM builder AS migrate
WORKDIR /app
CMD ["npx", "prisma", "migrate", "deploy", "--config", "apps/api/prisma.config.ts"]

# ---- Runtime Stage ----
FROM node:22-alpine AS runner

# ffmpeg/ffprobe: HLS transcoding of lesson videos and assignment video checks.
RUN apk add --no-cache ffmpeg

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Copy built output + production node_modules
COPY --from=builder /app/dist/apps/api ./

EXPOSE 3000

CMD ["node", "main.cjs"]
