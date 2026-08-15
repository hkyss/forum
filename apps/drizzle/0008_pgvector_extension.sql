-- The semantic layer lives in this same database rather than in a search engine of its own
-- (ADR 0005). That needs pgvector, which the stock postgres image does not carry — see
-- POSTGRES_IMAGE in .env.example.

CREATE EXTENSION IF NOT EXISTS vector;
