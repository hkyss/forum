# Продакшен-образ форума. Отдельно от .docker/ — тот принадлежит skeleton и
# описывает локальную разработку, а это то, что уезжает на сервер.
#
# Собирать из корня репозитория:
#   docker build -f deploy/Dockerfile -t forum:latest .

FROM node:26-alpine AS deps
WORKDIR /app
COPY apps/package.json apps/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:26-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY apps/ ./
# Standalone-выход включается переменной, чтобы dev-сборка его не собирала.
ENV NEXT_OUTPUT=standalone
ENV NODE_ENV=production
# Значения-заглушки: на этапе сборки к БД никто не ходит, но модуль окружения
# проверяет форму переменных при импорте.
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

# Standalone-сборка тянет за собой ровно те модули, что нужны в рантайме.
COPY --from=build --chown=forum:forum /app/.next-build/standalone ./
COPY --from=build --chown=forum:forum /app/.next-build/static ./.next-build/static
COPY --from=build --chown=forum:forum /app/public ./public

# Миграции и воркер живут вне standalone-выхода: им нужен исходник и tsx.
COPY --from=build --chown=forum:forum /app/drizzle ./drizzle
COPY --from=build --chown=forum:forum /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=build --chown=forum:forum /app/lib ./lib
COPY --from=build --chown=forum:forum /app/worker ./worker
COPY --from=build --chown=forum:forum /app/scripts ./scripts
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
