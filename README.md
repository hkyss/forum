# Project Skeleton

Template repo for projects run through [`devctl`](https://github.com/hkyss/devctl) + Docker Compose. Three interchangeable presets, one `.env`, one `Makefile` surface. Local development only — not a production deployment config.

## Presets

| Preset | Stack | Datastores it declares |
|---|---|---|
| `laravel` | PHP 8.5-FPM + nginx | postgres, redis, mail |
| `next` | Next.js + nginx | postgres, redis, s3, mail |
| `legacy` | PHP public-root + Vite frontend | mysql, redis, mail |
| `go` | Go net/http + nginx | postgres, redis |

The active preset lives in `apps/`, materialized from `.presets/<name>/` via `devctl make skeleton.preset use=<name>`. Switching **replaces** `apps/` wholesale. That is cheap while `apps/` still holds the untouched scaffold; once project code lands there the command refuses to run without `--force`. A fresh clone with no preset installed serves a placeholder page.

### Adding a stack

A preset is a folder, not a change to the skeleton. `.presets/<name>/` holds the
scaffold plus two things the service graph reads:

```text
preset.json     runtime dockerfile, optional worker/assets roles, datastores it needs
.stack/         nginx.conf, start-app, start-worker, start-assets -- how this stack runs
```

`devctl make skeleton.preset use=<name>` turns that manifest into
`COMPOSE_PROFILES`, `APP_DOCKERFILE` and the managed port list in
`.devctl.json`. Nothing in `.docker/compose.yml` names a language, so a new
stack needs no new service — only a runtime image under `.docker/<name>/`. The
`go` preset exists to keep that claim honest: it was added without touching
compose, the Makefile template or the tooling.

Available infrastructure lives in [`.docker/services.json`](.docker/services.json);
a preset picks from it by name.

## Quick Start

Starting a real project from the skeleton:

```bash
devctl make skeleton.init name=myproject preset=laravel   # rebrand + install the laravel preset
devctl make setup                                          # install deps for the active preset
devctl up                                                   # boot the stack
```

Switch presets later at any time with `devctl make skeleton.preset use=<name>`.

Working on the skeleton itself:

```bash
cp .env.example .env
devctl make setup
devctl up
```

```text
http://skeleton.localhost
```

## Commands

Lifecycle (start, stop, status, logs, shells) is owned by `devctl` — the Makefile keeps only what devctl does not provide:

```text
devctl up | down | restart | status | logs | exec | open

devctl make help              Full command surface
devctl make skeleton.init     Turn the skeleton into a project (name=<n> preset=<p>)
devctl make setup             Create .env, install dependencies
devctl make verify            smoke + lint + format check + typecheck + test
devctl make skeleton.update   Pull skeleton improvements into this project (to=<tag>)
devctl make qa                verify + audits
devctl make fix               Apply automatic formatting
```

## Layout

```text
apps/            active preset's application code, including its .stack/ contract
.presets/        source for every preset; the active one is materialized into apps/
packages/shared/ code shared across presets
.docker/         compose.yml, services.json, one image per runtime
scripts/         repo tooling
docs/            architecture, ADRs, runbooks, migration notes
.devctl.json     devctl profile (ports, health check)
```

## Runtime

`.docker/compose.yml` names roles, not technologies. Which image fills a role
comes from the active preset's manifest:

| Service | Role | Profile |
|---|---|---|
| `gateway` | nginx, the only HTTP entrypoint | always on |
| `app` | the preset's runtime | `app` |
| `worker` | background worker for the same runtime | `workers` (opt-in) |
| `assets` | second runtime for stacks that build a frontend beside another language | `assets` |
| `postgres` / `mysql` | local relational database | `postgres` / `mysql` |
| `redis` | local Redis | `redis` |
| `minio` + `minio-init` | S3-compatible storage, bucket provisioned on boot | `s3` |
| `mailpit` | local mail capture UI | `mail` |
| `tools` | repo validation utilities | `tools` |
| `e2e` | Playwright runner | `e2e` (opt-in) |

Only the profiles the active preset declared are switched on, so a stack that
never asked for object storage does not run MinIO. `make queue` starts `worker`.

Ports are declared in `.devctl.json` (`http_port_env`, `extra_port_envs`) and bind to loopback only; `devctl` owns allocation, and `skeleton.preset` keeps the list in step with the active preset's services. `devctl exec` without `--service` targets `gateway` (the only service present in every preset, including the placeholder); use `--service app` for an app shell.

## Docs

- Index: [`docs/README.md`](docs/README.md)
- Architecture: [`docs/architecture/overview.md`](docs/architecture/overview.md)
- Local ops: [`docs/operations/local-development.md`](docs/operations/local-development.md)
- Legacy migration: [`docs/migration/legacy-projects.md`](docs/migration/legacy-projects.md)
- ADRs: [`docs/adr/`](docs/adr/)

## Repository Rules

- Commit: source, docs, tests, lock files, config examples, conventions.
- Never commit: `.env`, secrets, `vendor`, `node_modules`, runtime storage, generated bundles, volumes, raw dumps.
- Keep local dev config separate from production deployment config.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) — in particular the skeleton-owned vs
project-owned split, and the preset markers. Security reports:
[SECURITY.md](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE).
