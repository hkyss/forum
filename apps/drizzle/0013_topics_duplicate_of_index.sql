-- The index itself arrived with 0012, written by hand; what was missing was its declaration
-- in the drizzle schema, and so from the snapshots — which left the generator unaware of an
-- index that exists. Guarded, because every database that has run 0012 already has it.

CREATE INDEX IF NOT EXISTS "topics_duplicate_of_idx" ON "topics" USING btree ("duplicate_of_id");
