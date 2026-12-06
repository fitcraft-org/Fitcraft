-- Explore: reels (a post with type 'reel' plus a reels row) and real stories (life_stories).
-- The new post_type value is appended (0004 precedent) and never used in this file: Postgres
-- refuses a new enum value inside the transaction that added it.
ALTER TYPE "public"."post_type" ADD VALUE 'reel';--> statement-breakpoint
CREATE TABLE "explore_hides" (
	"user_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "explore_hides_user_id_target_type_target_id_pk" PRIMARY KEY("user_id","target_type","target_id")
);
--> statement-breakpoint
CREATE TABLE "life_stories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" uuid NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"cover_key" text,
	"theme" text DEFAULT 'first_steps' NOT NULL,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"milestones" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"helped" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"visibility" "visibility" DEFAULT 'everyone' NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"place" text,
	"show_age_range" boolean DEFAULT false NOT NULL,
	"content_note" text,
	"language" text DEFAULT 'en' NOT NULL,
	"ai_edited" boolean DEFAULT false NOT NULL,
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"review_note" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"featured_at" timestamp with time zone,
	"read_count" integer DEFAULT 0 NOT NULL,
	"helped_count" integer DEFAULT 0 NOT NULL,
	"kind_word_count" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "life_story_kind_words" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"story_id" uuid NOT NULL,
	"from_id" uuid NOT NULL,
	"body" text NOT NULL,
	"moderation" "moderation_state" DEFAULT 'visible' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "life_story_reactions" (
	"story_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text DEFAULT 'helped' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "life_story_reactions_story_id_user_id_kind_pk" PRIMARY KEY("story_id","user_id","kind")
);
--> statement-breakpoint
CREATE TABLE "life_story_reads" (
	"story_id" uuid NOT NULL,
	"reader_id" uuid NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "life_story_reads_story_id_reader_id_pk" PRIMARY KEY("story_id","reader_id")
);
--> statement-breakpoint
CREATE TABLE "post_saves" (
	"post_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_saves_post_id_user_id_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "reel_views" (
	"post_id" uuid NOT NULL,
	"viewer_id" uuid NOT NULL,
	"watched_seconds" real DEFAULT 0 NOT NULL,
	"finished" boolean DEFAULT false NOT NULL,
	"first_viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "reel_views_post_id_viewer_id_pk" PRIMARY KEY("post_id","viewer_id")
);
--> statement-breakpoint
CREATE TABLE "reels" (
	"post_id" uuid PRIMARY KEY NOT NULL,
	"video_key" text NOT NULL,
	"poster_key" text,
	"duration_seconds" real NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"activity_id" uuid,
	"show_stats" boolean DEFAULT true NOT NULL,
	"allow_comments" boolean DEFAULT true NOT NULL,
	"next_step_type" text,
	"next_step_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "moderation" "moderation_state" DEFAULT 'visible' NOT NULL;--> statement-breakpoint
ALTER TABLE "explore_hides" ADD CONSTRAINT "explore_hides_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_stories" ADD CONSTRAINT "life_stories_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_stories" ADD CONSTRAINT "life_stories_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_story_kind_words" ADD CONSTRAINT "life_story_kind_words_story_id_life_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."life_stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_story_kind_words" ADD CONSTRAINT "life_story_kind_words_from_id_users_id_fk" FOREIGN KEY ("from_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_story_reactions" ADD CONSTRAINT "life_story_reactions_story_id_life_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."life_stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_story_reactions" ADD CONSTRAINT "life_story_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_story_reads" ADD CONSTRAINT "life_story_reads_story_id_life_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."life_stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "life_story_reads" ADD CONSTRAINT "life_story_reads_reader_id_users_id_fk" FOREIGN KEY ("reader_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_saves" ADD CONSTRAINT "post_saves_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_saves" ADD CONSTRAINT "post_saves_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reel_views" ADD CONSTRAINT "reel_views_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reel_views" ADD CONSTRAINT "reel_views_viewer_id_users_id_fk" FOREIGN KEY ("viewer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reels" ADD CONSTRAINT "reels_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reels" ADD CONSTRAINT "reels_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "life_stories_author_uq" ON "life_stories" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "life_stories_state_published_idx" ON "life_stories" USING btree ("state","visibility","published_at");--> statement-breakpoint
CREATE INDEX "life_stories_featured_idx" ON "life_stories" USING btree ("featured_at");--> statement-breakpoint
CREATE INDEX "life_story_kind_words_story_created_idx" ON "life_story_kind_words" USING btree ("story_id","created_at");--> statement-breakpoint
CREATE INDEX "life_story_reads_reader_idx" ON "life_story_reads" USING btree ("reader_id");--> statement-breakpoint
CREATE INDEX "post_saves_user_created_idx" ON "post_saves" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "reel_views_viewer_idx" ON "reel_views" USING btree ("viewer_id","first_viewed_at");--> statement-breakpoint
CREATE INDEX "reels_created_idx" ON "reels" USING btree ("created_at","post_id");--> statement-breakpoint
CREATE INDEX "reels_activity_idx" ON "reels" USING btree ("activity_id");
--> statement-breakpoint
-- Explore tables are reached only through the backend (see 0001). Saves, hides and views are private to the member.
ALTER TABLE "reels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reel_views" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "post_saves" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "explore_hides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "life_stories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "life_story_reactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "life_story_reads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "life_story_kind_words" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Reel videos live in the public Storage bucket `reels` (posters stay in
-- `media`, kind `reel`). As with `media` (0003), the phone uploads with the
-- member's own access token to `users/{userId}/reel/{uuid}.mp4|.mov`, and these
-- policies let a member write only inside their own `users/{id}/` folder.
-- Reads need no policy: the bucket is public. 50 MB (the Free plan's per-file
-- cap), MP4 and QuickTime only.
--
-- Plain Postgres (CI) has no `storage` schema, so the whole block is skipped
-- there. Safe to run again: the bucket is upserted and policies are recreated.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'storage') THEN
    RAISE NOTICE 'No storage schema; skipping reels bucket setup';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('reels', 'reels', true, 52428800, ARRAY['video/mp4', 'video/quicktime'])
  ON CONFLICT (id) DO UPDATE
    SET public = EXCLUDED.public,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

  EXECUTE 'DROP POLICY IF EXISTS reels_insert_own ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS reels_update_own ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS reels_delete_own ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS reels_select_own ON storage.objects';

  EXECUTE $p$
    CREATE POLICY reels_insert_own ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'reels'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
  $p$;
  EXECUTE $p$
    CREATE POLICY reels_update_own ON storage.objects FOR UPDATE TO authenticated
    USING (
      bucket_id = 'reels'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
    WITH CHECK (
      bucket_id = 'reels'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
  $p$;
  EXECUTE $p$
    CREATE POLICY reels_delete_own ON storage.objects FOR DELETE TO authenticated
    USING (
      bucket_id = 'reels'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
  $p$;
  -- Storage reads the row back on upsert and delete, so those need a matching
  -- select policy (own folder only; the bucket is public through its URL anyway).
  EXECUTE $p$
    CREATE POLICY reels_select_own ON storage.objects FOR SELECT TO authenticated
    USING (
      bucket_id = 'reels'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
  $p$;
END $$;
