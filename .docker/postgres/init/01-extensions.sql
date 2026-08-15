-- Trigram matching backs typo-tolerant search; unaccent normalises diacritics.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
