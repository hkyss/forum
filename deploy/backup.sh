#!/usr/bin/env bash
# Резервная копия форума: дамп базы и архив загруженных файлов.
#
#   ./deploy/backup.sh [каталог]
#
# Кладите в cron раз в сутки. Бэкап без проверенного восстановления —
# не бэкап, поэтому рядом лежит restore.sh.
set -euo pipefail

cd "$(dirname "$0")/.."

TARGET="${1:-deploy/backup}"
STAMP="$(date +%Y%m%d-%H%M%S)"
COMPOSE=(docker compose -f deploy/compose.prod.yml --env-file deploy/.env)

mkdir -p "$TARGET"

echo "→ дамп базы данных"
"${COMPOSE[@]}" exec -T postgres \
  pg_dump --clean --if-exists --no-owner --format=custom \
  -U "${DB_USER:-forum}" "${DB_NAME:-forum}" \
  > "$TARGET/forum-$STAMP.dump"

echo "→ архив загруженных файлов"
"${COMPOSE[@]}" run --rm --no-deps -T --entrypoint sh app \
  -c 'cd /app/storage && tar -cf - .' > "$TARGET/storage-$STAMP.tar"

gzip -f "$TARGET/storage-$STAMP.tar"

echo "→ чищу копии старше 30 дней"
find "$TARGET" -name 'forum-*.dump' -mtime +30 -delete
find "$TARGET" -name 'storage-*.tar.gz' -mtime +30 -delete

echo "готово: $TARGET/forum-$STAMP.dump"
ls -lh "$TARGET" | tail -5
