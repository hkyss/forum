CREATE TYPE "public"."category_view" AS ENUM('list', 'gallery');--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "view" "category_view" DEFAULT 'list' NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "cover_url" text;