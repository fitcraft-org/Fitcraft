-- Explore, round 2: Explore review for reels (explore_state, flags, note), soft trim, form checks
-- (ask_form_check, reply_to), reel collections, real-story updates and cached AI translations.
CREATE TABLE "life_story_translations" (
	"story_id" uuid NOT NULL,
	"language" text NOT NULL,
	"content_hash" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "life_story_translations_story_id_language_pk" PRIMARY KEY("story_id","language")
);
--> statement-breakpoint
CREATE TABLE "life_story_updates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"story_id" uuid NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"body" text NOT NULL,
	"state" text DEFAULT 'in_review' NOT NULL,
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"review_note" text,
	"reviewed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "reel_collection_items" (
	"collection_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reel_collection_items_collection_id_post_id_pk" PRIMARY KEY("collection_id","post_id")
);
--> statement-breakpoint
CREATE TABLE "reel_collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "trim_start" real;--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "trim_end" real;--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "explore_state" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
-- Reels posted before Explore review existed (sample reels included) stay in Explore.
UPDATE "reels" SET "explore_state" = 'approved';--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "explore_flags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "explore_note" text;--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "explore_reviewed_by" uuid;--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "explore_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "ask_form_check" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reels" ADD COLUMN "reply_to" uuid;--> statement-breakpoint
ALTER TABLE "life_story_translations" ADD CONSTRAINT "life_story_translations_story_id_life_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."life_stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_story_updates" ADD CONSTRAINT "life_story_updates_story_id_life_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."life_stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_story_updates" ADD CONSTRAINT "life_story_updates_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reel_collection_items" ADD CONSTRAINT "reel_collection_items_collection_id_reel_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."reel_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reel_collection_items" ADD CONSTRAINT "reel_collection_items_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reel_collections" ADD CONSTRAINT "reel_collections_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "life_story_updates_story_idx" ON "life_story_updates" USING btree ("story_id","created_at");--> statement-breakpoint
CREATE INDEX "life_story_updates_state_idx" ON "life_story_updates" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "reel_collection_items_post_idx" ON "reel_collection_items" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "reel_collections_owner_idx" ON "reel_collections" USING btree ("owner_id","updated_at");--> statement-breakpoint
ALTER TABLE "reels" ADD CONSTRAINT "reels_explore_reviewed_by_users_id_fk" FOREIGN KEY ("explore_reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reels" ADD CONSTRAINT "reels_reply_to_posts_id_fk" FOREIGN KEY ("reply_to") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reels_explore_state_idx" ON "reels" USING btree ("explore_state","created_at");--> statement-breakpoint
CREATE INDEX "reels_reply_to_idx" ON "reels" USING btree ("reply_to","created_at");
--> statement-breakpoint
-- Reached only through the backend (see 0001). Collections are private to the member; updates and
-- translations follow their story.
ALTER TABLE "reel_collections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reel_collection_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "life_story_updates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "life_story_translations" ENABLE ROW LEVEL SECURITY;
