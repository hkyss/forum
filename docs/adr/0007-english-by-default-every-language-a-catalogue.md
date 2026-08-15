# English by default, every language a catalogue

The interface ships in English. Any other language is a message catalogue under
`apps/messages/`, and a member picks their language in their profile rather than through a
URL prefix, so every topic keeps one canonical address. The Postgres text-search dictionary
is the one part of language support that is not a runtime setting: it is chosen when the
forum is installed.

## Alternatives considered

- **Russian by default.** The engine was written Russian-first and its first communities
  speak Russian. Rejected: one installation serves one community, but the engine serves
  communities of any kind, and a repository whose glossary, decisions and comments are in a
  single language quietly makes every other community a guest in it.
- **Locale in the URL** (`/en/t/...`, `/ru/t/...`), the usual Next.js arrangement. Rejected:
  it multiplies every topic's address by the number of languages, splits search-engine
  weight across the copies, and makes a shared link carry the sender's language instead of
  the reader's.
- **A text-search dictionary read from forum settings at runtime.** Rejected: `search_vector`
  is a `GENERATED ALWAYS` column, and a generated column cannot depend on a runtime value.
  Writing the vector from the application instead would move indexing out of the database
  and back into every write path.
- **The `simple` dictionary for everyone.** Language-neutral and never wrong. Rejected as the
  default: it drops stemming entirely, and for morphologically rich languages stemming is
  most of what full-text search does. It stays available for communities that post in
  several languages at once.

## Consequences

- Adding a language means adding a catalogue. No new routes, no schema change, no new
  addresses.
- Interface language and content language are independent. A member reading an English
  interface may post in Russian, so the search dictionary is chosen for the content the
  community writes, not for the interface it reads.
- Changing the dictionary after install is a migration that rewrites both generated columns.
  On a large forum that means downtime, so the choice belongs in the installation checklist
  rather than in the admin panel.
- The glossary in `CONTEXT.md` is English. Russian names for the same concepts live in the
  message catalogue, where they can be revised without touching the domain model.
- Trigram search (`pg_trgm`) does not depend on the dictionary, so typo tolerance keeps
  working in every language regardless of the choice.
