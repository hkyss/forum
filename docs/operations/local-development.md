# Operations

Local development runbook.

## Prerequisites

- Docker with Compose support.
- `devctl`.
- `.env` created from `.env.example`.

No local `make` or `python3` install is required: `devctl make <target>` expands
and runs the Makefile without a host `make` binary, and all Python tooling
(`skeleton.init`, `skeleton.update`, `skeleton.smoke`) runs inside the `tools`
Compose service.

Create env:

```bash
cp .env.example .env
```

Required env keys:

```env
PROJECT_NAME=devctl_forum
APP_PRESET=none
PORT_HTTP=8080
PORT_DB=5432
PORT_REDIS=6379
PORT_MAIL=8025
PORT_S3=9000
PORT_S3_CONSOLE=9001
DB_CONNECTION=pgsql
DB_DATABASE=app
DB_USERNAME=app
DB_PASSWORD=app
S3_ENDPOINT=http://minio:9000
S3_BUCKET=media
S3_ACCESS_KEY=minioadmin
S3_SECRET_KEY=minioadmin
```

`.env.example` carries the union of every preset's keys, so switching presets
never means hand-editing `.env` first. Which of them are actually used comes
from the active preset's manifest; `scripts/smoke.py` derives what it checks
from `.docker/services.json`, so registering a new datastore there is all it
takes for the check to cover it.

Valid `APP_PRESET` values are the directory names under `.presets/` — today
`go`, `laravel`, `legacy`, `next` — plus `none` (default: no preset installed,
serves a placeholder page). `devctl make skeleton.presets` lists them.

`COMPOSE_PROFILES`, `APP_DOCKERFILE` and `ASSETS_DOCKERFILE` are written by
`skeleton.preset` from the preset's manifest. Editing them by hand is how a
stack ends up booting without the datastore it expects; smoke fails the build
when they no longer match.

## Switching the Active Preset

`devctl make skeleton.preset use=<name>` materializes the chosen preset's source
from `.presets/<name>/` into `apps/` (including its `.stack/` scripts and nginx
config), regenerates `.make/active.mk`, and rewrites the manifest-derived state:
`APP_PRESET`, `COMPOSE_PROFILES`, `APP_DOCKERFILE`, `ASSETS_DOCKERFILE`, the
datastore wiring in `.env`, and the managed port list in `.devctl.json`. Ports
devctl already allocated are kept, so switching a preset never moves a running
site to a new port.

Because profiles come from the manifest, `devctl up` starts exactly the services
that preset declared — the `go` preset brings up Postgres and Redis and nothing
else. It is safe to run repeatedly. It refuses to run if `apps/` has uncommitted
changes or holds project code rather than the untouched scaffold; pass `force=1`
to override.

A fresh clone with no preset installed serves a static placeholder page at
`http://<project>.localhost` instead of booting any framework stack.

## Start

```bash
devctl make setup
devctl up
```

Default URL:

```text
http://forum.localhost
```

Direct Compose fallback:

```bash
docker compose --env-file .env -f .docker/compose.yml up --build
```

`--env-file .env` carries `COMPOSE_PROFILES`, so once a preset is installed this
starts its `app` (and `assets`, if declared) plus the datastores it asked for.
With no preset installed only `gateway` starts, serving the placeholder page.

## Health Checks

```bash
curl -i http://localhost:${PORT_HTTP}/health
```

Expected status: `204`.

Each preset ships the nginx config that decides this (`apps/.stack/nginx.conf`):
`next` proxies `/health` to `/api/health`, `go` proxies it to the app's own
`/health`, and the PHP presets answer through `public/index.php`.

## Logs

```bash
devctl logs
devctl logs -f
```

Service-scoped logs:

```bash
devctl logs -f --service gateway
devctl logs -f --service app
devctl logs -f --service worker
```

## Shells

```bash
devctl exec --service app -- sh
devctl exec --service postgres -- psql -U app -d app
devctl exec --service mysql -- mysql -u app -papp app
```

## Dependencies

```bash
devctl make deps
```

Scoped installs:

```bash
devctl make deps-be
devctl make deps-fe
```

## Quality Gates

Requires the stack to be running (`devctl up`); lint/format/type/test targets
run via `devctl exec` against the live containers.

```bash
devctl make verify
```

Focused gates:

```bash
devctl make skeleton.smoke
devctl make lint
devctl make fmt-check
devctl make types
devctl make test
```

Use:

- `devctl make fix`: apply formatting.
- `devctl make qa`: run `devctl make verify` plus audits.

## Browser Tests

The skeleton ships the runner, not the suite: the `e2e` Compose service exists
because Playwright publishes no Alpine build and must not bloat the Node dev
image. No preset defines browser tests, so there is no `make` target — a project
that adds Playwright to `apps/` runs it directly:

```bash
docker compose --env-file .env -f .docker/compose.yml --profile e2e run --rm e2e
```

Keep the image tag in `.docker/compose.yml` and the `@playwright/test` version
in `apps/package.json` in step; a mismatch fails at runtime, and nothing checks
it for you.

The forum's suite reads the interface by its visible words and takes its content
from the seed, so it needs a database that has had `npm run db:seed` run against
it and nothing renamed since. The browser shares the gateway's network stack
(`network_mode: service:gateway`), which is what lets it reach the forum under
the same address a person uses: Chromium sends every `*.localhost` name to
loopback without asking a resolver, and Better Auth refuses a sign-in that
arrives under a name it does not know.

## Queue Worker

```bash
devctl make queue
```

The `worker` service lives in the `workers` Compose profile and stays down until
asked for. It runs the active preset's `apps/.stack/start-worker`, built from
the same image as `app`, so there is one worker service regardless of language.

Every preset's start-worker idles instead of exiting when there is nothing to
run — no `artisan`, no `queue:work` script, no `cmd/worker` package. A container
that dies would read as a crash in `devctl status`; `devctl logs --service
worker` tells you which case you are in.

## Rebuild

```bash
docker compose --env-file .env -f .docker/compose.yml build --no-cache
devctl restart
```

For direct Compose:

```bash
docker compose --env-file .env -f .docker/compose.yml down
docker compose --env-file .env -f .docker/compose.yml up --build
```

## Data

Volumes:

- `postgres-data` / `mysql-data` (whichever database the preset declared)
- `redis-data`
- `minio-data`
- `app-cache`, `composer-cache` (dependency and build caches, safe to drop)

`.docker/postgres/init/` is applied by PostgreSQL on first boot of an empty
`postgres-data` volume only; changing it later requires
`devctl down` plus removing that volume.

Do not commit database files, raw dumps, Redis snapshots, or runtime storage.
`*.sql` and `dumps/` are gitignored; the one exception is
`.docker/postgres/init/*.sql`, which is schema bootstrap rather than data.

Real projects must document:

- migrations
- seeds
- sanitized import
- anonymization

## Mail

Mailpit: `127.0.0.1:${PORT_MAIL}`.

## Object Storage

MinIO speaks the S3 API on `127.0.0.1:${PORT_S3}` and serves its console on
`127.0.0.1:${PORT_S3_CONSOLE}`. From inside the network use `S3_ENDPOINT`
(`http://minio:9000`), not the published port.

Credentials default to `minioadmin` / `minioadmin` — local only, never reuse
them anywhere else.

The `minio-init` sidecar creates the bucket named in `S3_BUCKET` on every
`devctl up` and exits; it is idempotent, so an existing bucket is left alone.
Seeing it as `Exited (0)` in `devctl status` is the success case, not a
failure. Renaming `S3_BUCKET` creates the new bucket and leaves the old one in
place — drop it from the console if you want it gone.

## Troubleshooting

- `gateway` exits with "apps/.stack/nginx.conf is missing": `APP_PRESET` names a
  preset that was never materialized — re-run `devctl make skeleton.preset use=<name>`.
- A datastore is missing: check `COMPOSE_PROFILES` in `.env` against the
  preset's `services` list; `skeleton.preset` rewrites both together.
- Missing legacy assets: the `assets` container rebuilds `public/theme/dist` on
  save in watch mode; if assets are still stale, run `devctl make legacy-fe-build`.
- `devctl make verify` fails on missing dependencies: run `devctl make setup`.
- Dependency changes: commit updated lock files.
