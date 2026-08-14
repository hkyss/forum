#!/bin/sh
# Точка входа продакшен-образа. Один образ, три роли: web, worker, migrate.
set -eu

wait_for_database() {
  attempt=0
  until node -e "
const postgres = require('postgres');
const sql = postgres(process.env.DATABASE_URL, { max: 1, connect_timeout: 3 });
sql\`select 1\`.then(() => sql.end()).then(() => process.exit(0)).catch(() => process.exit(1));
" 2>/dev/null; do
    attempt=$((attempt + 1))
    if [ "$attempt" -ge 60 ]; then
      echo "entrypoint: база данных не отвечает, сдаюсь" >&2
      exit 1
    fi
    echo "entrypoint: жду базу данных ($attempt)…"
    sleep 2
  done
}

run_migrations() {
  echo "entrypoint: применяю миграции"
  ./node_modules/.bin/drizzle-kit migrate
}

case "${1:-web}" in
  web)
    wait_for_database
    # Миграции накатывает web-роль: она стартует первой и всегда одна.
    run_migrations
    echo "entrypoint: запускаю приложение"
    exec node server.js
    ;;

  worker)
    wait_for_database
    echo "entrypoint: запускаю фоновый воркер"
    exec ./node_modules/.bin/tsx worker/index.ts
    ;;

  migrate)
    wait_for_database
    run_migrations
    ;;

  seed)
    wait_for_database
    exec ./node_modules/.bin/tsx scripts/seed.ts
    ;;

  *)
    exec "$@"
    ;;
esac
