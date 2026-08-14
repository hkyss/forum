# Развёртывание

Этот каталог — продакшен-поставка форума. Он намеренно отделён от `.docker/`:
там локальная разработка под `devctl`, здесь то, что уезжает на сервер.

## Что нужно

- Docker с Compose v2
- Домен, указывающий на сервер
- Обратный прокси с TLS перед приложением (nginx, Caddy, Traefik — любой)
- SMTP-доступ: без почты не работают подтверждение адреса, сброс пароля и уведомления

## Первый запуск

```bash
cp deploy/.env.prod.example deploy/.env
$EDITOR deploy/.env          # заполните APP_URL, BETTER_AUTH_SECRET, DB_PASSWORD, SMTP

docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d --build
```

Приложение само дожидается базы и накатывает миграции при старте. Проверить:

```bash
curl -sf http://127.0.0.1:3000/health && echo ok
```

Создать первого администратора (заполнив предварительно `FORUM_ADMIN_*` в `.env`):

```bash
docker compose -f deploy/compose.prod.yml --env-file deploy/.env run --rm app seed
```

После первого входа смените пароль и уберите `FORUM_ADMIN_PASSWORD` из `.env`.

## Обратный прокси

Приложение слушает только петлю. Пример для nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

    # Живые уведомления идут потоком SSE — буферизация их убивает.
    proxy_buffering off;
    proxy_read_timeout 1h;
}
```

## Обновление

```bash
git pull
docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d --build
```

Миграции применяются на старте. Сделайте бэкап перед обновлением — команда ниже.

## Бэкапы

```bash
./deploy/backup.sh                 # дамп базы + архив загруженных файлов
./deploy/restore.sh deploy/backup/forum-СТАМП.dump
```

Поставьте `backup.sh` в cron. Копии старше тридцати дней скрипт удаляет сам.
Раз в квартал проверяйте восстановление на отдельной машине: непроверенный
бэкап — это надежда, а не резервная копия.

## Роли одного образа

| Команда | Что делает |
|---|---|
| `web` (по умолчанию) | Ждёт базу, накатывает миграции, поднимает приложение |
| `worker` | Фоновые задачи: письма, рассылка уведомлений, push, обслуживание |
| `migrate` | Только миграции, без запуска приложения |
| `seed` | Заводит первого администратора и стартовые категории |

## Что держать в голове

- `BETTER_AUTH_SECRET` меняется — разлогинивает всех. Храните его как пароль.
- `APP_URL` обязан совпадать с тем, что видит браузер, иначе ссылки в письмах
  и куки сессии окажутся неверными.
- Постоянных данных два: том `postgres` и том `storage`. Бэкап без второго
  восстановит обсуждения, но не картинки в них.
- Redis и отдельный поисковый движок не нужны — всё живёт в Postgres, см.
  [ADR 0001](../docs/adr/0001-postgres-as-the-only-datastore.md).
