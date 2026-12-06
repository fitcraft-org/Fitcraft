CREATE TABLE "intel_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"insight_id" uuid,
	"rule_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "intel_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"insight_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "intel_insights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"rule_key" text NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"observation" text NOT NULL,
	"meaning" text,
	"action" jsonb NOT NULL,
	"evidence" jsonb NOT NULL,
	"why" text NOT NULL,
	"limits" text,
	"window_start" date NOT NULL,
	"window_end" date NOT NULL,
	"confidence" text NOT NULL,
	"score" real NOT NULL,
	"fingerprint" text NOT NULL,
	"domains" text[] NOT NULL,
	"shown_at" timestamp with time zone,
	"review_after" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "intel_plan_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"detail" text,
	"local_date" date NOT NULL,
	"minutes" integer,
	"state" text DEFAULT 'accepted' NOT NULL,
	"source_insight_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "intel_pulses" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"insight_id" uuid,
	"pulse" jsonb NOT NULL,
	"stamp" text NOT NULL,
	"computed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sleep_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"minutes" integer NOT NULL,
	"bedtime" text,
	"wake_time" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_conversations" ADD COLUMN "insight_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "intel_domains" jsonb DEFAULT '{"activity":true,"nutrition":true,"sleep_water":true,"body":true,"community":true}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "moment_post_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "intel_events" ADD CONSTRAINT "intel_events_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intel_events" ADD CONSTRAINT "intel_events_insight_id_intel_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."intel_insights"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intel_feedback" ADD CONSTRAINT "intel_feedback_insight_id_intel_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."intel_insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intel_feedback" ADD CONSTRAINT "intel_feedback_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intel_insights" ADD CONSTRAINT "intel_insights_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intel_plan_items" ADD CONSTRAINT "intel_plan_items_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intel_plan_items" ADD CONSTRAINT "intel_plan_items_source_insight_id_intel_insights_id_fk" FOREIGN KEY ("source_insight_id") REFERENCES "public"."intel_insights"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intel_pulses" ADD CONSTRAINT "intel_pulses_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intel_pulses" ADD CONSTRAINT "intel_pulses_insight_id_intel_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."intel_insights"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sleep_logs" ADD CONSTRAINT "sleep_logs_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "intel_events_owner_created_idx" ON "intel_events" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "intel_feedback_owner_created_idx" ON "intel_feedback" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "intel_feedback_insight_idx" ON "intel_feedback" USING btree ("insight_id");--> statement-breakpoint
CREATE UNIQUE INDEX "intel_insights_owner_fingerprint_uq" ON "intel_insights" USING btree ("owner_id","fingerprint");--> statement-breakpoint
CREATE INDEX "intel_insights_owner_created_idx" ON "intel_insights" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "intel_plan_items_owner_date_idx" ON "intel_plan_items" USING btree ("owner_id","local_date");--> statement-breakpoint
CREATE UNIQUE INDEX "sleep_logs_owner_date_source_uq" ON "sleep_logs" USING btree ("owner_id","local_date","source");--> statement-breakpoint
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_insight_id_intel_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."intel_insights"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Sleep logs and Intelligence are private to their owner and reached only through the backend (see 0001).
ALTER TABLE "sleep_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intel_insights" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intel_feedback" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intel_plan_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intel_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intel_pulses" ENABLE ROW LEVEL SECURITY;