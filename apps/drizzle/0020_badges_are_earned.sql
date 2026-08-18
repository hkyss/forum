ALTER TABLE "badges" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
-- A badge with no rule was awarded by hand and can no longer be awarded at all.
-- It retires; whoever holds it keeps it.
UPDATE "badges" SET "retired_at" = now() WHERE "rule" IS NULL AND "retired_at" IS NULL;--> statement-breakpoint
ALTER TABLE "user_badges" DROP CONSTRAINT "user_badges_awarded_by_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "days_visited" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "badges" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "user_badges" DROP COLUMN "awarded_by_id";--> statement-breakpoint
DROP TYPE "public"."badge_kind";
