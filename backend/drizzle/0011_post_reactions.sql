CREATE TABLE "post_cheers" (
	"post_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_cheers_post_id_user_id_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "challenge_entries" ADD COLUMN "source_post_id" uuid;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "cheer_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "post_cheers" ADD CONSTRAINT "post_cheers_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_cheers" ADD CONSTRAINT "post_cheers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_entries" ADD CONSTRAINT "challenge_entries_source_post_id_posts_id_fk" FOREIGN KEY ("source_post_id") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "challenge_entries_source_post_idx" ON "challenge_entries" USING btree ("source_post_id");--> statement-breakpoint
-- Cheers are reached only through the backend (see 0001).
ALTER TABLE "post_cheers" ENABLE ROW LEVEL SECURITY;
