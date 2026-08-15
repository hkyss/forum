# The forum's production image. Kept apart from .docker/, which belongs to the skeleton
# and describes local development -- this is what goes to a server.
#
# Build from the repository root:
#   docker build -f deploy/Dockerfile -t forum:latest .

FROM node:26-alpine AS deps
WORKDIR /app
COPY apps/package.json apps/package-lock.json ./
RUN npm ci --no-audit --no-fund

# What the worker and the migrations need at runtime. They are the reason this stage exists:
# neither goes through Next, so nothing traces their imports — the worker runs from source
# under tsx, and its embedding model is reached through a dynamic import that no bundler sees.
# Installing is the only way to be sure the tree is complete.
FROM node:26-alpine AS runtime-deps
WORKDIR /app
COPY apps/package.json apps/package-lock.json ./
RUN npm ci --no-audit --no-fund --omit=dev

FROM node:26-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY apps/ ./
# The standalone output is switched on by a variable so a dev build never produces it.
ENV NEXT_OUTPUT=standalone
ENV NODE_ENV=production
# Placeholders: nothing reaches the database while building, but the environment module
# checks the shape of the variables on import.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
ENV BETTER_AUTH_SECRET=build-time-placeholder-secret
RUN npm run build

FROM node:26-alpine AS runtime
WORKDIR /app

RUN apk add --no-cache postgresql17-client tini \
 && addgroup -g 1001 forum \
 && adduser -u 1001 -G forum -D forum

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Production dependencies first, then the standalone output on top: where the two overlap,
# the modules Next traced and rewrote are the ones that should win.
COPY --from=runtime-deps --chown=forum:forum /app/node_modules ./node_modules
COPY --from=build --chown=forum:forum /app/.next/standalone ./
COPY --from=build --chown=forum:forum /app/.next/static ./.next/static
COPY --from=build --chown=forum:forum /app/public ./public

# Migrations and the worker live outside the standalone output: they need the source and tsx.
COPY --from=build --chown=forum:forum /app/drizzle ./drizzle
COPY --from=build --chown=forum:forum /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=build --chown=forum:forum /app/lib ./lib
COPY --from=build --chown=forum:forum /app/worker ./worker
COPY --from=build --chown=forum:forum /app/scripts ./scripts
# tsx and drizzle-kit are development dependencies that the runtime genuinely needs: one runs
# the worker, the other applies migrations on start.
COPY --from=build --chown=forum:forum /app/node_modules/drizzle-kit ./node_modules/drizzle-kit
COPY --from=build --chown=forum:forum /app/node_modules/tsx ./node_modules/tsx
COPY --from=build --chown=forum:forum /app/node_modules/.bin ./node_modules/.bin

COPY --chown=forum:forum deploy/entrypoint.sh ./entrypoint.sh
RUN chmod +x ./entrypoint.sh && mkdir -p /app/storage/uploads && chown -R forum:forum /app/storage

USER forum
EXPOSE 3000
VOLUME ["/app/storage"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.status===204?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--", "./entrypoint.sh"]
CMD ["web"]
