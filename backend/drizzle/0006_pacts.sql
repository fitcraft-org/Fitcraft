CREATE TABLE "pact_members" (
	"pact_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pact_members_pact_id_user_id_pk" PRIMARY KEY("pact_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "pacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"days_per_week" smallint NOT NULL,
	"min_minutes" smallint DEFAULT 20 NOT NULL,
	"invite_code" text NOT NULL,
	"time_zone" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pacts_invite_code_unique" UNIQUE("invite_code")
);
--> statement-breakpoint
ALTER TABLE "pact_members" ADD CONSTRAINT "pact_members_pact_id_pacts_id_fk" FOREIGN KEY ("pact_id") REFERENCES "public"."pacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pact_members" ADD CONSTRAINT "pact_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pacts" ADD CONSTRAINT "pacts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pact_members_user_idx" ON "pact_members" USING btree ("user_id");--> statement-breakpoint
-- Like every table, pacts are reached only through the backend (see 0001).
ALTER TABLE "pacts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pact_members" ENABLE ROW LEVEL SECURITY;
