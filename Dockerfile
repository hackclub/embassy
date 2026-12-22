# ---- base: shared runtime OS deps -------------------------------------------
# Exact Bun version + digest. `1.4-alpine` was a floating minor tag, so the
# runtime toolchain could change underneath the built image (and drifted from
# the Bun version CI used) with no diff in this repo. 1.4.2-alpine is also the
# version in /.bun-version, which every workflow reads via
# `bun-version-file`, keep the three in sync when bumping.
FROM oven/bun:1.4.2-alpine@sha256:d888c0ae6c86d7866ff10c5aafdd9077b36aee6455b33dd270fb93c0dd5cef6f AS base
WORKDIR /app

# openssl/libc++: prisma engines + sharp. curl: the runner healthcheck.
RUN apk add --no-cache openssl libc6-compat libstdc++ ca-certificates curl

# ---- builder: install once, build once --------------------------------------
# A single install lives in this stage only. The previous design installed in a
# `deps` stage and COPY'd the whole ~1.3GB node_modules into `builder`, which
# held two full copies on the builder disk at once and OOM'd small builders
# (`failed to copy files ... no space left on device` on that COPY). There is
# now exactly one copy. The bun download store is cache-mounted, so repeat
# builds re-download ~nothing even without a warm layer cache.
FROM base AS builder
COPY package.json bun.lock* ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --ignore-scripts
COPY . .
# prisma generate runs AFTER the source copy so the client is always built
# fresh from the checked-in schema. generated/ is gitignored and no longer
# tracked (see .gitignore), so a stale client can no longer enter the build
# through the repo at all, this step is the only source of generated/.
# generate needs a DATABASE_URL to parse the datasource, but never connects.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build?schema=public"
RUN bunx prisma generate
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_SENTRY_DSN=""
ENV NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN}
# the same key in every build keeps action ids the same, so tabs opened before a deploy
# still work. without the secret every build makes its own key
# Next's own build cache stays in the build cache, not the layer.
RUN --mount=type=cache,target=/app/.next/cache \
    --mount=type=secret,id=NEXT_SERVER_ACTIONS_ENCRYPTION_KEY,env=NEXT_SERVER_ACTIONS_ENCRYPTION_KEY \
    bun run build
# Stage the prisma CLI require-closure under a single parent dir. This two-step
# exists because a multi-source `COPY dir1 dir2 dest/` merges directory
# *contents* into dest, one COPY straight from node_modules would dump every
# package's files flat into ./node_modules instead of ./node_modules/<pkg>.
# (`cp -rL` materialises any internal symlinks as real files so the COPY below
# carries exactly what `migrate deploy` resolves.)
RUN mkdir -p /app/prune && \
    cp -rL \
    node_modules/@prisma \
    node_modules/c12 \
    node_modules/deepmerge-ts \
    node_modules/defu \
    node_modules/destr \
    node_modules/dotenv \
    node_modules/effect \
    node_modules/exsolve \
    node_modules/fast-check \
    node_modules/get-port-please \
    node_modules/graceful-fs \
    node_modules/grammex \
    node_modules/graphmatch \
    node_modules/jiti \
    node_modules/mysql2 \
    node_modules/pathe \
    node_modules/perfect-debounce \
    node_modules/pkg-types \
    node_modules/postgres \
    node_modules/prisma \
    node_modules/proper-lockfile \
    node_modules/pure-rand \
    node_modules/rc9 \
    node_modules/remeda \
    node_modules/retry \
    node_modules/std-env \
    node_modules/tslib \
    node_modules/valibot \
    node_modules/zeptomatch \
    /app/prune/

# ---- runner: standalone server + prisma CLI closure -------------------------
FROM base AS runner
ENV NODE_ENV=production

RUN addgroup -g 1001 -S nodejs && \
    adduser -S nextjs -u 1001 -G nodejs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/generated ./generated
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nodejs /app/prisma.config.ts ./
# `migrate deploy` is the ONLY consumer of node_modules at runtime, the Next
# server runs from .next/standalone's traced modules. So instead of the full
# ~1.1GB production tree, copy just the prisma CLI require-closure (~260MB,
# verified by loading `migrate deploy` against exactly this set until it
# reached engine download, plus a full 28-migration deploy and server boot
# against a scratch database). If a future prisma upgrade adds a lazy require,
# the failure mode is a clear "Cannot find package 'x'" at container start,
# fixed by appending x to the staging list in the builder stage above.
COPY --from=builder --chown=nextjs:nodejs /app/prune ./node_modules

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["sh", "-c", "bun node_modules/prisma/build/index.js migrate deploy && exec bun server.js"]
