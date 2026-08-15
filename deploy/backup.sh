#!/usr/bin/env bash
# A backup of the forum: a database dump and an archive of the uploaded files.
#
#   ./deploy/backup.sh [directory]
#
# Put it in cron once a day. A backup without a restore anyone has tried is not a
# backup, which is why restore.sh sits beside it.
set -euo pipefail

cd "$(dirname "$0")/.."

TARGET="${1:-deploy/backup}"
STAMP="$(date +%Y%m%d-%H%M%S)"
COMPOSE=(docker compose -f deploy/compose.prod.yml --env-file deploy/.env)

mkdir -p "$TARGET"

echo "-> dumping the database"
"${COMPOSE[@]}" exec -T postgres \
  pg_dump --clean --if-exists --no-owner --format=custom \
  -U "${DB_USER:-forum}" "${DB_NAME:-forum}" \
  > "$TARGET/forum-$STAMP.dump"

echo "-> archiving the uploaded files"
"${COMPOSE[@]}" run --rm --no-deps -T --entrypoint sh app \
  -c 'cd /app/storage && tar -cf - .' > "$TARGET/storage-$STAMP.tar"

gzip -f "$TARGET/storage-$STAMP.tar"

echo "-> removing copies older than 30 days"
find "$TARGET" -name 'forum-*.dump' -mtime +30 -delete
find "$TARGET" -name 'storage-*.tar.gz' -mtime +30 -delete

echo "done: $TARGET/forum-$STAMP.dump"
ls -lh "$TARGET" | tail -5
