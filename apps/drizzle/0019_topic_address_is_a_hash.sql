-- A topic address becomes the topic's own hash — the first eight characters of the identifier,
-- with no title in front of it.
--
-- The address a topic had until now is kept beside it. Addresses made of titles have nothing
-- in common with hashes, so an old link cannot be worked out from the new address, only
-- remembered; and such links sit in search engines and in other people's posts. Only the rows
-- that predate this migration carry one — a topic started afterwards has no older address.
--
-- Deriving the slug from the identifier makes this repeatable: a topic already addressed by
-- its hash is left alone, and what it used to be called is not overwritten.

ALTER TABLE "topics" ADD COLUMN "former_slug" text;--> statement-breakpoint
CREATE UNIQUE INDEX "topics_former_slug_key" ON "topics" USING btree ("former_slug");--> statement-breakpoint

UPDATE topics
SET former_slug = slug,
    slug = substr(replace(id::text, '-', ''), 1, 8)
WHERE slug <> substr(replace(id::text, '-', ''), 1, 8);
