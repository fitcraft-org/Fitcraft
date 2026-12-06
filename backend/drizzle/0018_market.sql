CREATE TABLE "market_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"ref_id" text NOT NULL,
	"item" text NOT NULL,
	"currency" text NOT NULL,
	"total" double precision NOT NULL,
	"tx_hash" text,
	"sneaker_id" uuid,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"qty" smallint NOT NULL,
	"total_inr" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'placed_demo' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"price_inr" integer NOT NULL,
	"image_key" text,
	"gallery" text[] DEFAULT '{}'::text[] NOT NULL,
	"blurb" text NOT NULL,
	"details" text[] DEFAULT '{}'::text[] NOT NULL,
	"equipment" text,
	"position" smallint DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_products_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "sneaker_collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"subtitle" text NOT NULL,
	"hero_key" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sneaker_collections_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "sneaker_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"collection" text DEFAULT 'FitCraft Sneakers' NOT NULL,
	"class" text NOT NULL,
	"rarity" text NOT NULL,
	"efficiency" real NOT NULL,
	"luck" real NOT NULL,
	"comfort" real NOT NULL,
	"resilience" real NOT NULL,
	"price_ftc" double precision NOT NULL,
	"supply" integer NOT NULL,
	"minted" integer DEFAULT 0 NOT NULL,
	"image_key" text,
	"gallery_keys" text[] DEFAULT '{}'::text[] NOT NULL,
	"blurb" text NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sneaker_models_slug_unique" UNIQUE("slug"),
	CONSTRAINT "sneaker_models_minted_ck" CHECK ("sneaker_models"."minted" >= 0 and "sneaker_models"."minted" <= "sneaker_models"."supply")
);
--> statement-breakpoint
ALTER TABLE "web3_sneakers" ADD COLUMN "model_id" uuid;--> statement-breakpoint
ALTER TABLE "market_purchases" ADD CONSTRAINT "market_purchases_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_purchases" ADD CONSTRAINT "market_purchases_sneaker_id_web3_sneakers_id_fk" FOREIGN KEY ("sneaker_id") REFERENCES "public"."web3_sneakers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_product_id_shop_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."shop_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "market_purchases_user_key_uq" ON "market_purchases" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "market_purchases_user_kind_created_idx" ON "market_purchases" USING btree ("user_id","kind","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "shop_orders_user_key_uq" ON "shop_orders" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "shop_orders_user_created_idx" ON "shop_orders" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "shop_products_category_position_idx" ON "shop_products" USING btree ("category","position");--> statement-breakpoint
CREATE INDEX "sneaker_models_position_idx" ON "sneaker_models" USING btree ("position");--> statement-breakpoint
ALTER TABLE "web3_sneakers" ADD CONSTRAINT "web3_sneakers_model_id_sneaker_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."sneaker_models"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "web3_sneakers_model_idx" ON "web3_sneakers" USING btree ("model_id");--> statement-breakpoint
-- Sneaker collections and models, Marketplace purchases, shop products and demo orders are reached only through the backend (see 0001).
ALTER TABLE "sneaker_collections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sneaker_models" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "market_purchases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shop_products" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shop_orders" ENABLE ROW LEVEL SECURITY;
