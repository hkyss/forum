# Forum

A self-hosted forum engine: one installation serves one community. Categories with tags,
topics as a linear feed of posts, moderation, reputation, search that survives morphology and
typos — all of it on a single Postgres, with no Redis and no external search engine.

The interface ships in English; any other language is a message catalogue
([why](docs/adr/0007-english-by-default-every-language-a-catalogue.md)).

Local development runs through [`devctl`](https://github.com/hkyss/devctl) on top of
[skeleton](https://github.com/hkyss/skeleton) (the `next` preset). The production delivery
lives separately in [`deploy/`](deploy/).

## What is inside

**Discussions.** Categories up to two levels deep plus crosswise tags. A topic is a
chronological feed of posts with a permanent link to each; a reply to a specific post exists
as a quote, not as a node in a tree
([why](docs/adr/0002-categories-and-tags-not-a-forum-tree.md)). A category carries two
independent axes — mode (discussion or question-and-answer, which is where a marked solution
comes from) and view (a list or a gallery of covers)
([why two](docs/adr/0004-two-axes-mode-and-view.md)).

**Text.** Markdown with a toolbar and a preview rendered by the same pipeline as a published
post. Code highlighting, tables, quotes, `@name` mentions. HTML is always sanitised on the
server — that is the only place user text becomes markup.

**People.** Sign-in by email and password, with address confirmation, password reset and
two-factor confirmation over TOTP. There are deliberately no external providers: the forum has
to work without a single third-party key. Roles are guest, member, moderator, admin — plus a
minimum role on each category separately for reading, starting topics and replying
([why not an ACL](docs/adr/0003-roles-with-per-category-rights.md)).

**Invites.** The forum can be closed and entered by code. A member issues a code within a
quota, or a moderator issues one that is reusable and has any lifetime; an addressed code goes
out by mail and is accepted only by the mailbox it was written for. The code is checked and
spent when the member is created rather than in the form, so calling the API around the form
gains nothing, and two people arriving on the last remaining use get in one at a time. A
revoked invite stays in the list: who brought whom outlives the revocation.

**Moderation.** Reports with a review queue, pre-moderation of a newcomer's first posts, stop
words, rate limits, sanctions (warning, mute, ban), pinning, locking, moving, merging and
splitting topics. Rearranging never breaks links: a merged topic stays at its own address and
leads to the one it was merged into, the positions of posts left after a split do not change,
and `/p/<id>` reaches a post wherever it now lives. Every moderator action writes an audit
entry in the same transaction as the change itself.

**Attention.** Subscriptions to topics and categories, bookmarks, an unread counter, live
in-app notifications over a stream, mail for what matters and Web Push. Emoji reactions with
no downvotes, reputation and badges.

**Mail.** Every letter the forum writes is written down: what it was for, whom it went to and
how it ended — queued, sent, refused by the mail server, or stopped on the way out. Two
controls stand over the whole channel: sending can be turned off entirely, and an allowlist can
name the addresses the forum may write to — empty by default, which means everyone. Both are
checked twice, when a letter is queued and again before it leaves, so turning sending off stops
what is already in the queue. A stopped letter still reaches the log, so a forum with its mail
off can be asked what it would have sent.

**Private exchange.** Conversations between two people or more, outside the categories and
outside moderation's view. An ignore is one-sided and placed by the member themselves: the
ignored person can neither start a new conversation nor add to an old one — unlike a ban,
which a moderator places and which holds for everyone. A conversation can be left while its
contents stay readable.

**Files.** Avatars and attachments through one storage with two implementations: a local
volume by default, S3-compatible by switching a variable. Images are re-encoded on upload, so
EXIF with a geotag never reaches the forum and the canvas size is bounded. SVG and HTML are
refused under any settings. A file can be picked with a button, dragged into the editor or
pasted from the clipboard.

**Search.** Postgres full text with a dictionary chosen at install time and typo tolerance
through trigrams. No separate search engine needed.

**Meaning.** Beside the words, the forum keeps what a topic is *about*: a vector per topic,
in the same Postgres through `pgvector` ([why](docs/adr/0005-semantic-layer-on-pgvector.md)).
That is what powers the block of related reading under a topic, the tag suggestions in the
composer, and the warning that fires while a title is still being typed — before a duplicate is
published rather than after a moderator has to merge it. The model is multilingual and runs
locally, so none of it needs an account or a key; an OpenAI-compatible endpoint can take over
by setting one variable, and `EMBEDDINGS_DRIVER=off` removes the whole layer without touching
anything else.

**Interface.** A typographic system: what a person wrote is set in a serif, what the engine
drew is set in a grotesque, and figures are monospaced with tabular digits. The engine itself
is greyscale — the only colour on screen belongs to the community
([why](docs/adr/0006-colour-belongs-to-the-community.md)). Tailwind and Radix, light and dark
themes, mobile layout, and a language chosen in the profile rather than as a prefix in the
address, so a topic has one canonical URL.

## Running it locally

You need Docker with Compose v2 and `devctl` installed. Node does not have to be on the host —
everything lives in containers.

```bash
devctl make setup     # .env and dependencies
devctl up             # bring the stack up
devctl exec -T --service app -- sh -lc 'cd /workspace/apps && npm run db:migrate && npm run db:seed'
```

Open [http://forum.localhost](http://forum.localhost). Beside it come up Mailpit
(`http://mail.forum.localhost`), where every letter is visible, and the MinIO console
(`http://s3.forum.localhost`).

The seed creates an administrator from `FORUM_ADMIN_EMAIL` / `FORUM_ADMIN_PASSWORD`
(`admin@example.com` / `changeme` by default), three members, a tree of categories including a
closed section, and a few live discussions.

`FORUM_SEARCH_LANGUAGE` picks the Postgres dictionary that stems forum text — `english` by
default. Changing it later rewrites both search columns, so choose it before the community
arrives ([why](docs/adr/0007-english-by-default-every-language-a-catalogue.md)).

The semantic layer needs `pgvector`, which the stock postgres image does not carry —
`POSTGRES_IMAGE` in `.env` points at one that does. On first use the local model downloads its
weights (a little over a hundred megabytes) into `storage/models`, once. A forum that already
has content can fill in its vectors without waiting for the nightly pass:

```bash
devctl exec -T --service app -- sh -lc 'cd /workspace/apps && npm run embed:topics'
```

The background worker — mail, notification fan-out, push, maintenance:

```bash
devctl make queue
```

## Checking it

```bash
devctl make verify    # smoke + lint + format + types + tests
devctl make qa        # the same plus a dependency audit
```

Run a production build locally only with the dev server stopped: both write to `.next`, and
building against a live server wrecks Turbopack's incremental state — which looks like "the
application stopped by itself". The target refuses to start while the stack is up rather than
leave that state behind, so the two steps are in this order:

```bash
devctl down
make next-build
```

It builds in a one-off container, which is what makes it work with the stack down — `devctl
exec` needs a running one. To reproduce the build that goes into the production image, pass
its output mode:

```bash
docker compose --env-file .env -f .docker/compose.yml --profile app run --rm app \
  sh -lc 'cd /workspace/apps && NODE_ENV=production NEXT_OUTPUT=standalone npm run build'
```

When that state is already spoiled — a page arrives without its styles, a chunk 404s, an edit
changes nothing on screen — throw the cache away and let the stack come back up cold:

```bash
make cache.clear
```

Unit tests cover Markdown sanitisation and the access rules; integration tests hit a real
Postgres — post numbering under simultaneous replies, counters, and the visibility of closed
categories. End-to-end scenarios live in `apps/e2e` and run against a running stack:

```bash
devctl exec -T --service app -- sh -lc 'cd /workspace/apps && npm run e2e'
```

## Deployment

See [`deploy/README.md`](deploy/README.md). In short:

```bash
cp deploy/.env.prod.example deploy/.env
$EDITOR deploy/.env
docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d --build
```

The application waits for the database, applies migrations and starts. A TLS reverse proxy
goes outside. Backups: `./deploy/backup.sh`, restore: `./deploy/restore.sh`.

## Layout

```text
apps/
  app/            Next.js routes: pages, server actions, API
  components/     UI primitives and forum components
  lib/
    db/schema/    Drizzle tables grouped by area of the domain
    auth/         Better Auth configuration, sessions, member names
    forum/        reading, writing, interactions, search, anti-spam
    moderation/   moderator actions and the audit trail
    notifications/fan-out and the notification queue
    markdown/     the single path from text to HTML
    permissions.ts  every access decision
  messages/       message catalogues, one file per language
  worker/         the background process on pg-boss
  drizzle/        migrations
deploy/           production: image, compose, backups
docs/adr/         decisions that are expensive to walk back
CONTEXT.md        the glossary: what things are called in this project
```

`CONTEXT.md` is worth reading first: it records that a "ban" is placed by a moderator while an
"ignore" is placed by the member, and that the word "tag" belongs to topics, which is why
`@name` is a mention.

One rule that is easy to trip over: a client component cannot import a **value** from a module
that reaches `lib/db` or `lib/permissions` — the whole server layer would ride into the browser
bundle with it and the build would fail on `next/headers`. A type import is safe; it is erased.
So constants both sides need live in modules with no dependencies:
`lib/moderation/labels.ts`, `lib/forum/poll-limits.ts`. The `server-only` package will not do
here: the worker and the tests use those same domain modules, and it breaks any import outside
a server component.

## Boundaries

- One application instance. Scaling out horizontally would mean bringing Redis back: events
  are delivered over `LISTEN`/`NOTIFY`
  ([ADR 0001](docs/adr/0001-postgres-as-the-only-datastore.md)).
- No multi-tenancy: one installation, one community.
- Skeleton-owned files (`.docker/**`, `Makefile`, `scripts/**`, `.github/**`) are left alone so
  that `devctl make skeleton.update` keeps working.
