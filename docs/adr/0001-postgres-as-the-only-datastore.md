# Postgres as the only store of state

The forum is meant to be self-hosted: someone installs it and then fixes whatever breaks
themselves. So the background queue (pg-boss), the delivery of live events for SSE
(`LISTEN`/`NOTIFY`), rate limits and full-text search all live in the same Postgres as the
forum's data — instead of in Redis and a separate search engine.

## Alternatives considered

- **Postgres + Redis** (BullMQ, pub/sub, limits in memory). Faster, and it scales honestly to
  several application instances. Rejected: it makes every installation a three-service
  installation forever, and the load of a single community does not call for that.
- **Postgres + Redis + Meilisearch.** Better search: typo tolerance, facets, instant results.
  Rejected for the same reason, plus the permanent job of keeping an index in step with the
  database.

## Consequences

- One backup, one point of failure, one service beside the application in `compose.prod.yml`.
- The ceiling is roughly one application instance. Scaling out horizontally would mean
  bringing Redis back: `LISTEN`/`NOTIFY` reaches only clients connected to the same database,
  which works, but runs into the connection limit.
- Search survives morphology (a language dictionary) and typos (`pg_trgm`), but will not
  match a dedicated search engine on large volumes.
