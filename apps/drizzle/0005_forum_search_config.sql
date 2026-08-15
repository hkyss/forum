-- A text search configuration owned by the forum. The generated search columns bind to it
-- by OID, so a community can change the language it stems for by remapping this one object
-- instead of rebuilding the column definitions. See ADR 0007.
--
-- Created as a copy of `english`. `scripts/set-search-language.ts` remaps it to
-- FORUM_SEARCH_LANGUAGE immediately after migrations run, which is what makes the choice an
-- install-time setting rather than a code change.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'forum_search') THEN
    EXECUTE 'CREATE TEXT SEARCH CONFIGURATION public.forum_search (COPY = pg_catalog.english)';
  END IF;
END
$$;
