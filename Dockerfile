FROM oven/bun:1.4.4-alpine

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .

ENV NODE_ENV=production

# The varlock Vite plugin inlines every non-sensitive `ENV.*` read into dist/
# (client and server) at build time, so these must carry their real values
# here; changing one requires a rebuild. Declaring them as ARG lets any Docker
# provider pass them into the build.
ARG BETTER_AUTH_URL
ARG GOOGLE_CLIENT_ID

# Sensitive values are never inlined; the server reads them at runtime from
# `varlock run`. The build still validates `.env.schema`, so @required
# @sensitive vars get throwaway placeholders instead of entering build args or
# image layer metadata.
RUN DATABASE_URL=postgres://build:build@localhost:5432/build \
    BETTER_AUTH_SECRET=build-placeholder \
    GOOGLE_CLIENT_SECRET=build-placeholder \
    bun run build

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/health" >/dev/null || exit 1

CMD ["bun", "run", "start"]
