# Deployment

This directory is the forum's production delivery. It is deliberately separate from
`.docker/`: that one is local development under `devctl`, this one is what goes to a server.

## What you need

- Docker with Compose v2
- A domain pointing at the server
- A TLS reverse proxy in front of the application (nginx, Caddy, Traefik — any of them)
- SMTP access: without mail there is no address confirmation, password reset or notifications

## First run

```bash
cp deploy/.env.prod.example deploy/.env
$EDITOR deploy/.env          # fill in APP_URL, BETTER_AUTH_SECRET, DB_PASSWORD, SMTP
```

Decide `FORUM_SEARCH_LANGUAGE` here too — it is the Postgres dictionary that stems forum text.
Changing it later rewrites both search columns, which means downtime on a large forum
([ADR 0007](../docs/adr/0007-english-by-default-every-language-a-catalogue.md)).

```bash
docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d --build
```

The application waits for the database and applies migrations on start. To check:

```bash
curl -sf http://127.0.0.1:3000/health && echo ok
```

Create the first administrator (having filled in `FORUM_ADMIN_*` in `.env` beforehand):

```bash
docker compose -f deploy/compose.prod.yml --env-file deploy/.env run --rm app seed
```

After the first sign-in, change the password and remove `FORUM_ADMIN_PASSWORD` from `.env`.

## Reverse proxy

The application listens on the loopback only. An example for nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

    # Live notifications arrive as an SSE stream — buffering kills them.
    proxy_buffering off;
    proxy_read_timeout 1h;
}
```

## Updating

```bash
git pull
docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d --build
```

Migrations run on start. Take a backup before updating — the command is below.

## Backups

```bash
./deploy/backup.sh                 # a database dump plus an archive of uploaded files
./deploy/restore.sh deploy/backup/forum-STAMP.dump
```

Put `backup.sh` in cron. The script deletes copies older than thirty days itself. Once a
quarter, test a restore on a separate machine: an untested backup is a hope, not a backup.

## Roles of the one image

| Command | What it does |
|---|---|
| `web` (default) | Waits for the database, applies migrations, starts the application |
| `worker` | Background jobs: mail, notification fan-out, push, maintenance |
| `migrate` | Migrations only, without starting the application |
| `seed` | Creates the first administrator and the starting categories |

## Things to keep in mind

- Changing `BETTER_AUTH_SECRET` signs everyone out. Keep it like a password.
- `APP_URL` has to match what the browser sees, or links in letters and session cookies will
  be wrong.
- There are two persistent volumes: `postgres` and `storage`. A backup without the second one
  restores the discussions but not the pictures in them.
- Redis and a separate search engine are not needed — everything lives in Postgres, see
  [ADR 0001](../docs/adr/0001-postgres-as-the-only-datastore.md).
