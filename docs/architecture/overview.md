# Architecture

This repository is a multi-preset local development template.

Rule: a real project runs exactly one active preset in `apps/` at a time. All supported presets remain available under `.presets/` and can be switched via `devctl make skeleton.preset use=<name>`.

## Repository Boundaries

```text
apps/       Active preset's application code (flat; always exactly one preset)
.presets/   Source for every supported preset; the active one is materialized into apps/
.docker/    Local runtime infrastructure only
docs/       Architecture notes, runbooks, and decisions
packages/   Shared code with explicit ownership
```

Rules:

- `apps/` owns product code.
- `.presets/` owns preset source; only the active preset is copied into `apps/`.
- `.docker/` owns local runtime only.
- `packages/` is only for code used by more than one app.
- `docs/adr/` stores accepted architecture decisions.

## Runtime Model

```mermaid
flowchart LR
  Browser[Browser] --> Devctl[devctl local proxy]
  Devctl --> Gateway[nginx gateway]
  Gateway --> App["app (preset runtime)"]
  Assets["assets (optional second runtime)"] -.builds into apps/.-> App
  App --> Datastores
  Worker[worker] --> Datastores
  subgraph Datastores["Datastores (one profile each)"]
    Postgres[PostgreSQL]
    Mysql[MySQL]
    Redis[Redis]
    Minio[MinIO S3]
    Mailpit[Mailpit]
  end
```

Services are named after roles, not technologies. `app` and `worker` are built
from the dockerfile the active preset's manifest names, and started by the
scripts that preset materializes into `apps/.stack/`. `assets` exists only for
presets that declare it -- the `legacy` preset uses it to run a Vite watch build
beside a PHP runtime.

Every app-facing service shares one environment block via YAML anchors, so a
datastore variable is declared once and cannot drift between runtime and worker.
Datastore dependencies are declared `required: false`, which is what lets a
preset leave a service out entirely instead of failing to start.

The `php` image carries both `pdo_pgsql` and `pdo_mysql`, so pointing a project
at either database is a manifest change, not an image rebuild.

`gateway` is the only HTTP entrypoint in Compose.

Routing is owned by the preset, not by the gateway image: each preset ships
`.stack/nginx.conf`, which `install-preset` materializes into `apps/.stack/` and
the gateway entrypoint copies into place. A checkout with no preset installed
has no such file and gets the placeholder page.

- PHP presets: nginx serves `public` and forwards `.php` to `app:9000`.
- Next and Go presets: nginx proxies to `app:3000`.
- `/health`: returns `204` -- directly, or mapped onto the app's own route.

## Preset Manifests

`.presets/<name>/preset.json` is the single description of a stack:

```json
{
  "name": "next",
  "stack": "Next.js + nginx",
  "runtime": {"dockerfile": ".docker/node/Dockerfile"},
  "worker": true,
  "services": ["postgres", "redis", "s3", "mail"],
  "env": ["NODE_ENV"]
}
```

`.docker/services.json` is the other half: it registers each datastore's Compose
profile, the ports it publishes, and the wiring values (`DB_HOST`, `S3_ENDPOINT`
…) that follow from choosing it. A preset picks services by name; nothing else
in the repo decides what a stack runs.

`install-preset` turns the pair into project state — `COMPOSE_PROFILES`,
`APP_DOCKERFILE`, `ASSETS_DOCKERFILE`, the datastore wiring in `.env`, and the
managed port list in `.devctl.json` (ports already allocated are preserved, so a
preset switch never moves a running site). `smoke.py` reads the same two files,
so its checks cover a preset added after it was written.

Each preset must ship a `.stack/` directory:

| File | Required when |
|---|---|
| `nginx.conf` | always |
| `start-app` | always |
| `start-worker` | manifest sets `"worker": true` |
| `start-assets` | manifest declares `"assets"` |

That contract is enforced at install time and in smoke, so a half-added stack
fails immediately rather than at `devctl up`.

## Preset Boundaries

### `APP_PRESET=laravel`

Path: `.presets/laravel` (materialized into `apps/` via `devctl make skeleton.preset use=laravel`)

Minimal PHP front controller with Laravel-compatible public-root shape. It is not a Laravel install.

Contract:

- Public web root: `apps/public`
- Health endpoint: `/health`
- Runtime role: `app`, built from `.docker/php/Dockerfile`

### `APP_PRESET=next`

Path: `.presets/next` (materialized into `apps/` via `devctl make skeleton.preset use=next`)

Contract:

- Dev server listens on `0.0.0.0:3000`
- Health endpoint: `/api/health`
- Public access goes through `gateway`, not directly through the app port

### `APP_PRESET=legacy`

Path: `.presets/legacy` (materialized into `apps/` via `devctl make skeleton.preset use=legacy`)

Contract:

- Public web root: `apps/public`
- PHP source: `apps/src`
- Frontend source: `apps/frontend`
- Build output: `apps/public/theme/dist`

Generated frontend assets are not source of truth unless deployment requires committing them.
This is the one preset that declares the `assets` role: `app` runs PHP while
`assets` runs the Vite watch build.

### `APP_PRESET=go`

Path: `.presets/go` (materialized into `apps/` via `devctl make skeleton.preset use=go`)

The leanest preset, and the proof that a stack is only a folder: it was added
without editing `compose.yml`, the Makefile template or any script.

Contract:

- Server listens on `0.0.0.0:3000`
- Health endpoint: `/health`
- Quality gates use the toolchain's own `gofmt`, `go vet`, `go build`, `go test`,
  so the preset needs no dependencies to satisfy `devctl make verify`

## Preset Markers

Shared infrastructure files carry lines that belong to only some presets.
`scripts/preset_markers.py` prunes them: `install-preset.py` renders
`.presets/_infra/Makefile.tmpl` down to `.make/active.mk`, and `init-project.py`
strips the rest on `skeleton.init`. Both read the same grammar.

Block form, for whole regions:

```sh
# >>> preset:laravel,legacy
run-php-thing:
	$(APP) 'echo hi'
# <<< preset
```

Line form, for a single trailing line:

```make
ASSETS := devctl exec -T --service assets -- sh -lc # preset:legacy
```

Markdown files use `<!-- >>> preset:next -->` / `<!-- <<< preset -->` and
`<!-- preset:next -->`.

Rules:

- Valid tags are the directory names under `.presets/` (today `go`, `laravel`,
  `legacy`, `next`), plus `template`. A `template` region
  is removed by every `skeleton.init`, whichever preset is chosen — use it for
  lines that only make sense in the skeleton repo itself.
- No nesting, and every open marker needs a close. Both are hard errors, not
  warnings.
- Never put a marker inside a heredoc; the pruner works line by line and cannot
  tell the difference.

The markers are load-bearing. Reformatting or "tidying" them away silently
changes what a generated project gets.

## Configuration Contract

Required files:

- `.docker/services.json`: the infrastructure registry — profile, ports and
  wiring for every datastore a preset may ask for.
- `.presets/<name>/preset.json`: what one stack is made of.
- `.devctl.json`: project name, Compose adapter, managed port variables, and health check.
- `.env.example`: documented runtime variables, the union across all presets.
- `.env`: local uncommitted overrides.
- `.docker/compose.yml`: the role graph and container wiring.

Utility runtime:

- `tools`: containerized repository validation utilities, gated behind the
  `tools` Compose profile so it never starts with `devctl up`.

Managed ports come from the registry, not from a list kept by hand: `PORT_HTTP`
belongs to the gateway, and every other entry is contributed by a datastore the
active preset declared (`PORT_DB` by postgres *or* mysql, `PORT_REDIS`,
`PORT_MAIL`, `PORT_S3`, `PORT_S3_CONSOLE`). `install-preset` writes the list
into `.devctl.json` and `smoke.py` checks it still matches the manifest, so the
three files cannot drift apart by hand-editing one.

`.env.example` deliberately keeps the union of every preset's keys rather than
the active subset: switching presets must not require editing `.env` before the
stack will boot.

Published ports bind to `127.0.0.1`. Public browser access should go through the `devctl` local domain or the loopback port.

## Quality Gates

Local gates:

- `devctl make skeleton.smoke`: validates every preset manifest and its `.stack/`
  contract, `.devctl.json`, `.env.example`, and the Compose service graph.
- `devctl make lint` / `fmt-check` / `types` / `test`: run whichever tools the
  active preset registered in `.presets/_infra/Makefile.tmpl`.
- `devctl make verify`: runs the full local gate.
- `devctl make qa`: runs the full local gate plus security audits.

CI mirrors local gates without production secrets or destructive Docker cleanup,
and adds a per-preset job that installs each preset, boots exactly the services
its manifest declares, and asserts the gateway answers `/health` with `204`.

## Updating an Initialized Project

`devctl make skeleton.update [to=<tag>]` pulls upstream skeleton improvements
into an already-initialized project. It only touches paths listed as
`skeleton_owned` in `skeleton.manifest.json` (infrastructure: `.docker/`,
specific `scripts/*.py` tooling files, `Makefile`, `.presets/_infra/`, CI,
ops docs — see the manifest for the exact list) — `apps/`,
`.presets/{laravel,next,legacy}/`, `packages/`, and project docs are never
read or written by this command.

Mechanics:

- `.versions/current.json` records the skeleton tag/SHA the project was last
  synced from; it is the `base` for a per-file 3-way merge (`git merge-file`).
- Conflicts surface as ordinary `<<<<<<<` / `=======` / `>>>>>>>` markers
  inside the affected file — the same UX as a normal `git merge` conflict.
- Nothing is committed or pushed automatically; review with `git diff` and
  commit once conflicts (if any) are resolved.
- Files the upstream skeleton no longer manages are reported, not deleted.

Preset switching is handled by `devctl make skeleton.preset use=<name>` (materializes
`.presets/<name>` into `apps/`), not by `skeleton.update`. `skeleton.update`
only syncs skeleton-owned infrastructure files — including the shared
`.presets/_infra/Makefile.tmpl` template — and never changes which preset is
currently active.

## Production Boundary

Do not reuse this Compose stack as production deployment.

Production must define separate project names, secrets, reverse proxy, service scaling, image build flow, database policy, backups, and observability.
