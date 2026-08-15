#!/bin/sh
# The production image's entrypoint. One image, three roles: web, worker, migrate.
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
      echo "entrypoint: the database is not answering, giving up" >&2
      exit 1
    fi
    echo "entrypoint: waiting for the database ($attempt)…"
    sleep 2
  done
}

run_migrations() {
  echo "entrypoint: applying migrations"
  ./node_modules/.bin/drizzle-kit migrate
  # The search columns are GENERATED ALWAYS, so the dictionary is bound to one database
  # object rather than to a setting. This points that object at FORUM_SEARCH_LANGUAGE and
  # does nothing when it already matches (ADR 0007).
  echo "entrypoint: pointing text search at ${FORUM_SEARCH_LANGUAGE:-english}"
  ./node_modules/.bin/tsx scripts/set-search-language.ts
}

case "${1:-web}" in
  web)
    wait_for_database
    # The web role applies the migrations: it starts first and there is only ever one.
    run_migrations
    echo "entrypoint: starting the application"
    exec node server.js
    ;;

  worker)
    wait_for_database
    echo "entrypoint: starting the background worker"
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
