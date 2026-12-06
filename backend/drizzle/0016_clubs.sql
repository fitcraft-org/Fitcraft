CREATE TABLE "circle_checkin_cheers" (
	"checkin_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "circle_checkin_cheers_checkin_id_user_id_pk" PRIMARY KEY("checkin_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "circle_checkins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"circle_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"body" text NOT NULL,
	"minutes" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "circle_members" (
	"circle_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"note" text,
	"sample" boolean DEFAULT false NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "circle_members_circle_id_user_id_pk" PRIMARY KEY("circle_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "circles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"name" text NOT NULL,
	"purpose" text NOT NULL,
	"capacity" smallint NOT NULL,
	"organiser_id" uuid NOT NULL,
	"conversation_id" uuid,
	"state" text DEFAULT 'active' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "club_checkpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"day" smallint NOT NULL,
	"answers" jsonb NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note_body" text,
	"note_author_id" uuid,
	"note_at" timestamp with time zone,
	"note_sample" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_cohorts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"label" text NOT NULL,
	"starts_on" date NOT NULL,
	"capacity" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_members" (
	"club_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"time_zone" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	CONSTRAINT "club_members_club_id_user_id_pk" PRIMARY KEY("club_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "club_session_reminders" (
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_session_reminders_session_id_user_id_pk" PRIMARY KEY("session_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "club_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"expert_id" uuid NOT NULL,
	"created_by" uuid,
	"topic" text NOT NULL,
	"description" text,
	"starts_at" timestamp with time zone NOT NULL,
	"duration_min" smallint NOT NULL,
	"access" text NOT NULL,
	"meeting_url" text NOT NULL,
	"cancelled_at" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kind" text DEFAULT 'community' NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "goal" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "for_who" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "includes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "tracks" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "organiser_id" uuid;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "is_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "enrolments" ADD COLUMN "cohort_id" uuid;--> statement-breakpoint
ALTER TABLE "enrolments" ADD COLUMN "premium" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "enrolments" ADD COLUMN "plan" text DEFAULT 'keep' NOT NULL;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "phases" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "premium_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "demo_expert_view" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "circle_checkin_cheers" ADD CONSTRAINT "circle_checkin_cheers_checkin_id_circle_checkins_id_fk" FOREIGN KEY ("checkin_id") REFERENCES "public"."circle_checkins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_checkin_cheers" ADD CONSTRAINT "circle_checkin_cheers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_checkins" ADD CONSTRAINT "circle_checkins_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_checkins" ADD CONSTRAINT "circle_checkins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_members" ADD CONSTRAINT "circle_members_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_members" ADD CONSTRAINT "circle_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circles" ADD CONSTRAINT "circles_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circles" ADD CONSTRAINT "circles_organiser_id_users_id_fk" FOREIGN KEY ("organiser_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circles" ADD CONSTRAINT "circles_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_checkpoints" ADD CONSTRAINT "club_checkpoints_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_checkpoints" ADD CONSTRAINT "club_checkpoints_note_author_id_users_id_fk" FOREIGN KEY ("note_author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_cohorts" ADD CONSTRAINT "club_cohorts_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_members" ADD CONSTRAINT "club_members_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_members" ADD CONSTRAINT "club_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_session_reminders" ADD CONSTRAINT "club_session_reminders_session_id_club_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."club_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_session_reminders" ADD CONSTRAINT "club_session_reminders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_sessions" ADD CONSTRAINT "club_sessions_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_sessions" ADD CONSTRAINT "club_sessions_expert_id_users_id_fk" FOREIGN KEY ("expert_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_sessions" ADD CONSTRAINT "club_sessions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "circle_checkins_circle_created_idx" ON "circle_checkins" USING btree ("circle_id","created_at");--> statement-breakpoint
CREATE INDEX "circle_members_user_status_idx" ON "circle_members" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "circle_members_circle_status_idx" ON "circle_members" USING btree ("circle_id","status","requested_at");--> statement-breakpoint
CREATE INDEX "circles_club_state_idx" ON "circles" USING btree ("club_id","state");--> statement-breakpoint
CREATE INDEX "circles_organiser_state_idx" ON "circles" USING btree ("organiser_id","state");--> statement-breakpoint
CREATE UNIQUE INDEX "club_checkpoints_enrolment_day_uq" ON "club_checkpoints" USING btree ("enrolment_id","day");--> statement-breakpoint
CREATE INDEX "club_cohorts_club_starts_idx" ON "club_cohorts" USING btree ("club_id","starts_on");--> statement-breakpoint
CREATE INDEX "club_members_user_status_idx" ON "club_members" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "club_members_club_status_idx" ON "club_members" USING btree ("club_id","status","joined_at");--> statement-breakpoint
CREATE INDEX "club_session_reminders_user_idx" ON "club_session_reminders" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "club_sessions_club_starts_idx" ON "club_sessions" USING btree ("club_id","starts_at");--> statement-breakpoint
CREATE INDEX "club_sessions_starts_idx" ON "club_sessions" USING btree ("starts_at");--> statement-breakpoint
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_organiser_id_users_id_fk" FOREIGN KEY ("organiser_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_cohort_id_club_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."club_cohorts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clubs_organiser_idx" ON "clubs" USING btree ("organiser_id");--> statement-breakpoint
CREATE INDEX "clubs_state_kind_idx" ON "clubs" USING btree ("state","kind");--> statement-breakpoint
CREATE INDEX "enrolments_club_state_idx" ON "enrolments" USING btree ("club_id","state");--> statement-breakpoint
CREATE INDEX "enrolments_cohort_idx" ON "enrolments" USING btree ("cohort_id");--> statement-breakpoint
-- Free club membership (the discussion): everyone enrolled today becomes a member, and member_count now counts active members.
INSERT INTO "club_members" ("club_id", "user_id", "status", "time_zone", "joined_at")
SELECT DISTINCT ON ("club_id", "user_id") "club_id", "user_id", 'active', "time_zone", "created_at"
FROM "enrolments" WHERE "state" = 'active'
ORDER BY "club_id", "user_id", "created_at"
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "clubs" SET "member_count" = (SELECT count(*)::int FROM "club_members" m WHERE m."club_id" = "clubs"."id" AND m."status" = 'active');--> statement-breakpoint
-- The guided previews are expert-led clubs (still previews).
UPDATE "clubs" SET "kind" = 'expert' WHERE "is_preview" AND "access_tier" = 'paid';--> statement-breakpoint
-- Club memberships, cohorts, checkpoints, Circles and expert sessions are reached only through the backend (see 0001).
ALTER TABLE "club_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_cohorts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_checkpoints" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "circles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "circle_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "circle_checkins" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "circle_checkin_cheers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_session_reminders" ENABLE ROW LEVEL SECURITY;
