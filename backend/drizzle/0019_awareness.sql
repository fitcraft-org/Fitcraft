CREATE TABLE "aw_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"format" text NOT NULL,
	"section" text,
	"title" text NOT NULL,
	"subject" text,
	"summary" text DEFAULT '' NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"duration_seconds" integer,
	"speaker_id" uuid,
	"panel" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"organiser" text,
	"date" date,
	"publication" text,
	"year" smallint,
	"source_name" text,
	"source_url" text,
	"study_name" text,
	"study_url" text,
	"video_key" text,
	"poster_key" text,
	"chapters" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recipe" jsonb,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aw_speakers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"credentials" text,
	"avatar_key" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aw_topic_items" (
	"topic_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"role" text NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"chapter" jsonb,
	CONSTRAINT "aw_topic_items_topic_id_item_id_pk" PRIMARY KEY("topic_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "aw_topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"red_flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"popular" boolean DEFAULT false NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"plan_club_slug" text,
	"plan_program_slug" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aw_topics_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "aw_items" ADD CONSTRAINT "aw_items_speaker_id_aw_speakers_id_fk" FOREIGN KEY ("speaker_id") REFERENCES "public"."aw_speakers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aw_topic_items" ADD CONSTRAINT "aw_topic_items_topic_id_aw_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."aw_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aw_topic_items" ADD CONSTRAINT "aw_topic_items_item_id_aw_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."aw_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aw_items_section_position_idx" ON "aw_items" USING btree ("section","position");--> statement-breakpoint
CREATE INDEX "aw_items_kind_published_idx" ON "aw_items" USING btree ("kind","published_at");--> statement-breakpoint
CREATE INDEX "aw_topic_items_item_idx" ON "aw_topic_items" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "aw_topics_popular_position_idx" ON "aw_topics" USING btree ("popular","position");--> statement-breakpoint
-- Awareness speakers, items, topics and topic links are content reached only through the backend (see 0001). Searches are never stored.
ALTER TABLE "aw_speakers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "aw_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "aw_topics" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "aw_topic_items" ENABLE ROW LEVEL SECURITY;
