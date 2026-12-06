CREATE TABLE "food_synonyms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"name" text NOT NULL,
	"lang" text
);
--> statement-breakpoint
CREATE TABLE "route_plan_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "route_plan_usage" (
	"user_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "route_plan_usage_user_id_local_date_pk" PRIMARY KEY("user_id","local_date")
);
--> statement-breakpoint
CREATE TABLE "routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"polyline" text NOT NULL,
	"distance_m" double precision NOT NULL,
	"climb_m" real,
	"sport" "sport",
	"source" text NOT NULL,
	"activity_id" uuid,
	"elevation" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_food_portions" (
	"user_id" uuid NOT NULL,
	"food_id" uuid NOT NULL,
	"grams" real NOT NULL,
	"times" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_food_portions_user_id_food_id_pk" PRIMARY KEY("user_id","food_id")
);
--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "sugar_per_100g" real;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "sodium_mg_per_100g" real;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "density_g_per_ml" real;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "typical_piece_g" real;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "serving_g" real;--> statement-breakpoint
ALTER TABLE "food_synonyms" ADD CONSTRAINT "food_synonyms_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_plan_usage" ADD CONSTRAINT "route_plan_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_food_portions" ADD CONSTRAINT "user_food_portions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_food_portions" ADD CONSTRAINT "user_food_portions_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "food_synonyms_food_name_uq" ON "food_synonyms" USING btree ("food_id","name");--> statement-breakpoint
CREATE INDEX "food_synonyms_name_trgm_idx" ON "food_synonyms" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "route_plan_cache_created_idx" ON "route_plan_cache" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "routes_owner_created_idx" ON "routes" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "foods_source_ref_idx" ON "foods" USING btree ("source_ref");--> statement-breakpoint
-- Reached only through the backend (see 0001). Routes, plan usage and usual portions are private to the member;
-- the plan cache and food synonyms are reference data served by the API.
ALTER TABLE "routes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "route_plan_cache" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "route_plan_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "food_synonyms" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_food_portions" ENABLE ROW LEVEL SECURITY;
