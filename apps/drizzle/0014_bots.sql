CREATE TYPE "public"."bot_mode" AS ENUM('off', 'observing', 'active');--> statement-breakpoint
CREATE TYPE "public"."bot_trigger" AS ENUM('post_saving', 'post_published', 'report_filed');--> statement-breakpoint
ALTER TYPE "public"."report_state" ADD VALUE 'observed';--> statement-breakpoint
CREATE TABLE "bots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"explanation" text,
	"trigger" "bot_trigger" NOT NULL,
	"mode" "bot_mode" DEFAULT 'observing' NOT NULL,
	"is_preinstalled" boolean DEFAULT false NOT NULL,
	"created_by_id" text,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bot_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bot_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"reason" "report_reason",
	"target_category_id" uuid,
	"note" text,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bot_conditions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bot_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"number_value" integer,
	"flag_value" boolean,
	"text_values" text[],
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bot_condition_categories" (
	"condition_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	CONSTRAINT "bot_condition_categories_condition_id_category_id_pk" PRIMARY KEY("condition_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "bot_condition_tags" (
	"condition_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "bot_condition_tags_condition_id_tag_id_pk" PRIMARY KEY("condition_id","tag_id")
);
--> statement-breakpoint
ALTER TABLE "moderation_actions" ADD COLUMN "bot_id" uuid;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "bot_id" uuid;--> statement-breakpoint
ALTER TABLE "bots" ADD CONSTRAINT "bots_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_actions" ADD CONSTRAINT "bot_actions_bot_id_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."bots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_actions" ADD CONSTRAINT "bot_actions_target_category_id_categories_id_fk" FOREIGN KEY ("target_category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_conditions" ADD CONSTRAINT "bot_conditions_bot_id_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."bots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_condition_categories" ADD CONSTRAINT "bot_condition_categories_condition_id_bot_conditions_id_fk" FOREIGN KEY ("condition_id") REFERENCES "public"."bot_conditions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_condition_categories" ADD CONSTRAINT "bot_condition_categories_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_condition_tags" ADD CONSTRAINT "bot_condition_tags_condition_id_bot_conditions_id_fk" FOREIGN KEY ("condition_id") REFERENCES "public"."bot_conditions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_condition_tags" ADD CONSTRAINT "bot_condition_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bots_dispatch_idx" ON "bots" USING btree ("trigger","mode","retired_at");--> statement-breakpoint
CREATE INDEX "bot_actions_bot_idx" ON "bot_actions" USING btree ("bot_id","position");--> statement-breakpoint
CREATE INDEX "bot_actions_target_category_idx" ON "bot_actions" USING btree ("target_category_id");--> statement-breakpoint
CREATE INDEX "bot_conditions_bot_idx" ON "bot_conditions" USING btree ("bot_id","position");--> statement-breakpoint
CREATE INDEX "bot_condition_categories_category_idx" ON "bot_condition_categories" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "bot_condition_tags_tag_idx" ON "bot_condition_tags" USING btree ("tag_id");--> statement-breakpoint
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_bot_id_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."bots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_bot_id_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."bots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "moderation_actions_bot_idx" ON "moderation_actions" USING btree ("bot_id","created_at");--> statement-breakpoint
CREATE INDEX "reports_bot_idx" ON "reports" USING btree ("bot_id","created_at");--> statement-breakpoint
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_single_actor" CHECK (num_nonnulls("moderation_actions"."actor_id", "moderation_actions"."bot_id") <= 1);--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_single_source" CHECK (num_nonnulls("reports"."reporter_id", "reports"."bot_id") <= 1);