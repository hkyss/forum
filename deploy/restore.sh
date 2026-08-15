#!/usr/bin/env bash
# Restoring the forum from a copy taken by backup.sh.
#
#   ./deploy/restore.sh deploy/backup/forum-20260814-030000.dump [storage.tar.gz]
#
# The data of the current installation is replaced. The script asks first.
set -euo pipefail

cd "$(dirname "$0")/.."

DUMP="${1:?give the dump file}"
STORAGE="${2:-}"
COMPOSE=(docker compose -f deploy/compose.prod.yml --env-file deploy/.env)

[ -f "$DUMP" ] || { echo "no such file: $DUMP" >&2; exit 1; }

echo "Restoring replaces the contents of the forum database with:"
echo "  $DUMP"
[ -n "$STORAGE" ] && echo "  $STORAGE"
read -r -p "Continue? [y/N] " answer
[ "$answer" = "y" ] || { echo "cancelled"; exit 0; }

echo "-> stopping the application so nobody writes during the restore"
"${COMPOSE[@]}" stop app worker

echo "-> restoring the database"
"${COMPOSE[@]}" exec -T postgres \
  pg_restore --clean --if-exists --no-owner \
  -U "${DB_USER:-forum}" -d "${DB_NAME:-forum}" < "$DUMP"

if [ -n "$STORAGE" ]; then
  echo "-> restoring the files"
  gunzip -c "$STORAGE" | "${COMPOSE[@]}" run --rm --no-deps -T --entrypoint sh app \
    -c 'cd /app/storage && tar -xf -'
fi

echo "-> starting the application"
"${COMPOSE[@]}" start app worker

echo "done"
