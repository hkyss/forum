-- Both search columns move from the hardcoded `russian` dictionary to the forum's own
-- `forum_search` configuration. Dropping a generated column drops its index with it, so the
-- GIN indexes are recreated here — drizzle-kit does not emit that on its own.

ALTER TABLE "posts" drop column "search_vector";--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('forum_search', coalesce("posts"."body_markdown", ''))) STORED;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "posts_search_idx" ON "posts" USING gin ("search_vector");--> statement-breakpoint
ALTER TABLE "topics" drop column "search_vector";--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('forum_search', coalesce("topics"."title", ''))) STORED;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "topics_search_idx" ON "topics" USING gin ("search_vector");
