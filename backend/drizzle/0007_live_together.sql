CREATE TABLE "live_status" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"sport" "sport" NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"moving_seconds" integer DEFAULT 0 NOT NULL,
	"distance_m" double precision DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "share_live" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "live_status" ADD CONSTRAINT "live_status_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Reached only through the backend (see 0001).
ALTER TABLE "live_status" ENABLE ROW LEVEL SECURITY;
