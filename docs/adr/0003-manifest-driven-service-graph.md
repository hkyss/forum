# 3. Manifest-driven service graph

Date: 2026-08-14

## Status

Accepted. Extends [0002](0002-switchable-presets.md).

## Context

ADR 0002 made presets switchable, but a preset was only a folder of application
code. Everything a stack needed beyond that was spread through skeleton-owned
files: a runtime service in `compose.yml` named after its language (`php`,
`node`), a marker block in the nginx entrypoint, start scripts baked into the
runtime images, and a worker service per language (`queue`, `queue-node`).

Three separate places also described the same environment contract by hand —
`.env.example`, `extra_port_envs` in `.devctl.json`, and constants in
`smoke.py`. They agreed only because someone kept them in step.

The result: adding a stack meant editing five shared files, and every preset
booted the same datastores whether or not it used them. The template supported
switching between the presets it shipped with, but not being a template for
arbitrary stacks.

## Decision

A stack is described by data it owns, and the skeleton derives the rest.

- `.presets/<name>/preset.json` declares the runtime dockerfile, whether the
  stack has a worker, an optional second `assets` runtime, and which
  infrastructure services it needs.
- `.presets/<name>/.stack/` holds `nginx.conf`, `start-app`, and (when declared)
  `start-worker` / `start-assets`. These are materialized into `apps/` alongside
  the scaffold, so how a stack serves and starts is the stack's business.
- `.docker/services.json` registers the available infrastructure: Compose
  profile, published ports, and the wiring values that follow from choosing it.
- Compose services are named for roles — `gateway`, `app`, `worker`, `assets` —
  and built from `${APP_DOCKERFILE}` / `${ASSETS_DOCKERFILE}`. Every datastore
  sits behind its own profile and is depended on with `required: false`.
- `install-preset` is the only writer of derived state: `COMPOSE_PROFILES`, the
  dockerfile variables, datastore wiring in `.env`, and the managed port list in
  `.devctl.json` (preserving ports devctl already allocated).
- `smoke.py` and `preset_markers.py` read the manifests instead of hardcoding
  preset names, ports or env keys.

## Consequences

Adding a stack is adding `.presets/<name>/` plus a runtime image under
`.docker/`. The `go` preset was added exactly that way and is kept in CI as the
standing proof; the per-preset CI job installs each preset, boots only the
services its manifest declares, and requires `/health` to answer `204`.

Presets now differ in infrastructure, not just in code: `legacy` runs MySQL
while `next` runs Postgres plus MinIO, and neither starts the other's services.

The cost is a breaking change for projects generated before this ADR. Service
names moved (`php`/`node` → `app`, `queue`/`queue-node` → `worker`), so
`devctl exec --service php` and any project-local Compose overrides need
updating, and `COMPOSE_PROFILES` no longer equals the preset name. `.env` keys
that used to be hand-written are now generated — editing them by hand is what
smoke now catches.

Two things stay deliberately unsplit: `.env.example` keeps the union of all
presets' keys rather than a per-preset subset, so a switch never blocks on
editing `.env`; and runtime dockerfiles stay under `.docker/` rather than inside
each preset, so `skeleton.update` can still ship image fixes to existing
projects.
