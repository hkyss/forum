#!/usr/bin/env bash
# Восстановление форума из копии, снятой backup.sh.
#
#   ./deploy/restore.sh deploy/backup/forum-20260814-030000.dump [storage.tar.gz]
#
# Данные текущей установки будут заменены. Скрипт спрашивает подтверждение.
set -euo pipefail

cd "$(dirname "$0")/.."

DUMP="${1:?укажите файл дампа}"
STORAGE="${2:-}"
COMPOSE=(docker compose -f deploy/compose.prod.yml --env-file deploy/.env)

[ -f "$DUMP" ] || { echo "нет такого файла: $DUMP" >&2; exit 1; }

echo "Восстановление заменит содержимое базы форума данными из:"
echo "  $DUMP"
[ -n "$STORAGE" ] && echo "  $STORAGE"
read -r -p "Продолжить? [y/N] " answer
[ "$answer" = "y" ] || { echo "отменено"; exit 0; }

echo "→ останавливаю приложение, чтобы никто не писал во время восстановления"
"${COMPOSE[@]}" stop app worker

echo "→ восстанавливаю базу"
"${COMPOSE[@]}" exec -T postgres \
  pg_restore --clean --if-exists --no-owner \
  -U "${DB_USER:-forum}" -d "${DB_NAME:-forum}" < "$DUMP"

if [ -n "$STORAGE" ]; then
  echo "→ восстанавливаю файлы"
  gunzip -c "$STORAGE" | "${COMPOSE[@]}" run --rm --no-deps -T --entrypoint sh app \
    -c 'cd /app/storage && tar -xf -'
fi

echo "→ поднимаю приложение"
"${COMPOSE[@]}" start app worker

echo "готово"
