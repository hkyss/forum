# A semantic layer on pgvector with a local model

Similar topics, a duplicate warning while the title is still being typed, and tag suggestions
all run on vectors that live in the same Postgres through `pgvector`. What gets vectorised is
a topic — its title together with its first post. Embeddings are computed by a local
multilingual model in the worker; an external provider is connected through a variable,
exactly as S3 storage is connected in place of a local volume. There is no text generation.

## Alternatives considered

- **A dedicated vector or search engine** (Meilisearch, Qdrant). Rejected for the same reason
  as in [ADR 0001](0001-postgres-as-the-only-datastore.md): a third service in every
  installation forever, plus perpetual synchronisation of an index with the database.
- **An external embeddings API only.** Better quality, a lighter image, no wrangling weights.
  Rejected: the forum would stop working out of the box, and part of the interface would come
  to depend on somebody else's uptime and somebody else's bill.
- **A vector per post.** It would give semantic search inside long discussions. Rejected for
  now: long posts have to be cut into chunks, the number of vectors grows by an order of
  magnitude, reindexing stretches into hours, and full-text search with a language dictionary
  already covers most of those queries.
- **A generative layer** — summarising a thread, drafting a reply, moderating by meaning.
  Rejected: locally that means a GPU, remotely it means somebody else's key, and above all a
  wrong summary on a forum costs more than no summary at all. People would read it instead of
  the topic and quote it as their opponent's position, while a moderator answers for it.

## Consequences

- The model and the dimension are stored beside every vector. Changing the model invalidates
  the whole index, so switching provider is a background reindex of the entire forum, not an
  edit to a variable.
- The model has to be multilingual: with a single-language one, half of a bilingual
  community's semantic search simply does not work.
- Out of the box the quality is lower than an external provider's. That is the deliberate
  price of an installation that needs no third-party key.
- Post-level vectors can be added as an addition rather than a migration: a vector lives in
  its own table with a reference to its target, not as a column on `topics`.
- The duplicate warning leans on the "duplicate" state and on topic merging: without them a
  discovered repeat has nowhere to go.
- Postgres has to carry `pgvector`, which the stock image does not. The image is chosen by
  `POSTGRES_IMAGE`, defaulting to `pgvector/pgvector` in production and set to it locally.
- The local model runs on the WebAssembly build of ONNX Runtime, not the native one.
  `onnxruntime-node` ships binaries linked against glibc and will not load on the Alpine images
  this project uses; the WASM build has no native binary and runs wherever Node runs. That is
  why `package.json` resolves `onnxruntime-node` to `onnxruntime-web` — transformers.js imports
  the native package statically, so the substitution has to happen at resolution time. It costs
  tens of milliseconds per topic in a background job and saves around 200 MB in every image.
- Both distance thresholds belong to the model rather than to cosine distance in general: e5
  packs unrelated forum topics into a band around 0.17–0.24, not near 1.0. They are recorded,
  with the measurements behind them, in `lib/embeddings/config.ts`.
