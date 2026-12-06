CREATE TABLE "challenge_defs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"goal" text NOT NULL,
	"title" text NOT NULL,
	"rule" text NOT NULL,
	"unit" text NOT NULL,
	"target" double precision NOT NULL,
	"target_is_change" boolean DEFAULT false NOT NULL,
	"per_week" smallint,
	"weeks" smallint NOT NULL,
	"days" integer[] NOT NULL,
	"variation" text,
	"body_data" boolean DEFAULT false NOT NULL,
	"win_condition" text NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "challenge_invites" (
	"def_id" uuid NOT NULL,
	"from_user" uuid NOT NULL,
	"to_user" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenge_invites_def_id_to_user_pk" PRIMARY KEY("def_id","to_user")
);
--> statement-breakpoint
CREATE TABLE "challenge_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"value" double precision NOT NULL,
	"local_date" date NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"activity_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "challenge_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"def_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"start_value" double precision,
	"goal_value" double precision NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"days" integer[] NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"started_from" text NOT NULL,
	"source_post_id" uuid,
	"with_friends" boolean DEFAULT false NOT NULL,
	"won_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"result" text NOT NULL,
	"completed_on" date NOT NULL,
	"ref_id" uuid NOT NULL,
	"marathon" jsonb,
	"body_data" boolean DEFAULT false NOT NULL,
	"shared_post_id" uuid,
	"shared_numbers" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "web3_marathon_entries" ADD COLUMN "completed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "web3_marathon_entries" ADD COLUMN "result" text;--> statement-breakpoint
ALTER TABLE "web3_marathon_entries" ADD COLUMN "terms_accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "challenge_defs" ADD CONSTRAINT "challenge_defs_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_invites" ADD CONSTRAINT "challenge_invites_def_id_challenge_defs_id_fk" FOREIGN KEY ("def_id") REFERENCES "public"."challenge_defs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_invites" ADD CONSTRAINT "challenge_invites_from_user_users_id_fk" FOREIGN KEY ("from_user") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_invites" ADD CONSTRAINT "challenge_invites_to_user_users_id_fk" FOREIGN KEY ("to_user") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_logs" ADD CONSTRAINT "challenge_logs_run_id_challenge_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."challenge_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_logs" ADD CONSTRAINT "challenge_logs_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_runs" ADD CONSTRAINT "challenge_runs_def_id_challenge_defs_id_fk" FOREIGN KEY ("def_id") REFERENCES "public"."challenge_defs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_runs" ADD CONSTRAINT "challenge_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_runs" ADD CONSTRAINT "challenge_runs_source_post_id_posts_id_fk" FOREIGN KEY ("source_post_id") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wins" ADD CONSTRAINT "wins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wins" ADD CONSTRAINT "wins_shared_post_id_posts_id_fk" FOREIGN KEY ("shared_post_id") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "challenge_defs_creator_idx" ON "challenge_defs" USING btree ("creator_id","created_at");--> statement-breakpoint
CREATE INDEX "challenge_invites_to_idx" ON "challenge_invites" USING btree ("to_user");--> statement-breakpoint
CREATE INDEX "challenge_logs_run_date_idx" ON "challenge_logs" USING btree ("run_id","local_date");--> statement-breakpoint
CREATE UNIQUE INDEX "challenge_logs_health_day_uq" ON "challenge_logs" USING btree ("run_id","local_date") WHERE "challenge_logs"."source" = 'health';--> statement-breakpoint
CREATE UNIQUE INDEX "challenge_runs_def_user_uq" ON "challenge_runs" USING btree ("def_id","user_id");--> statement-breakpoint
CREATE INDEX "challenge_runs_user_state_idx" ON "challenge_runs" USING btree ("user_id","state");--> statement-breakpoint
CREATE INDEX "challenge_runs_source_post_idx" ON "challenge_runs" USING btree ("source_post_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wins_user_kind_ref_uq" ON "wins" USING btree ("user_id","kind","ref_id");--> statement-breakpoint
CREATE INDEX "wins_user_completed_idx" ON "wins" USING btree ("user_id","completed_on");--> statement-breakpoint
CREATE INDEX "wins_shared_post_idx" ON "wins" USING btree ("shared_post_id");--> statement-breakpoint
-- Personalised challenges, their logs and invites, and My Wins are private to their owners and reached only through the backend (see 0001).
ALTER TABLE "challenge_defs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "challenge_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "challenge_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "challenge_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "wins" ENABLE ROW LEVEL SECURITY;
