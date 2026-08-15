-- A topic closed as a repeat of another. Unlike a merge it keeps its posts and its address:
-- what it gains is a lock and a pointer at the original. See CONTEXT.md and ADR 0005.

ALTER TABLE "topics" ADD COLUMN IF NOT EXISTS "duplicate_of_id" uuid;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN IF NOT EXISTS "marked_duplicate_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_duplicate_of_id_topics_id_fk" FOREIGN KEY ("duplicate_of_id") REFERENCES "public"."topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Reading a duplicate means following its pointer, and the semantic queries skip duplicates
-- outright, so both want this column indexed.
CREATE INDEX IF NOT EXISTS "topics_duplicate_of_idx" ON "topics" USING btree ("duplicate_of_id");
