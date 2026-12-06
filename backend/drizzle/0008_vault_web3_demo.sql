CREATE TABLE "web3_boosts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "web3_earnings" (
	"activity_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"eligible" boolean NOT NULL,
	"reason" text,
	"profit" double precision DEFAULT 0 NOT NULL,
	"burn" double precision DEFAULT 0 NOT NULL,
	"durability_loss" real DEFAULT 0 NOT NULL,
	"sneaker_token_id" integer,
	"drop" text,
	"attestation_hash" text,
	"tx_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "web3_items" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"qty" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "web3_items_user_id_kind_pk" PRIMARY KEY("user_id","kind")
);
--> statement-breakpoint
CREATE TABLE "web3_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"asset" text NOT NULL,
	"amount" double precision NOT NULL,
	"reason" text NOT NULL,
	"ref_type" text,
	"ref_id" text,
	"idempotency_key" text,
	"tx_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web3_ledger_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "web3_listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sneaker_id" uuid NOT NULL,
	"seller_id" uuid NOT NULL,
	"price_ftc" double precision NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"buyer_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "web3_marathon_entries" (
	"marathon_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"rank" integer,
	"score" double precision,
	"payout" double precision,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web3_marathon_entries_marathon_id_user_id_pk" PRIMARY KEY("marathon_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "web3_marathons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"tier" text NOT NULL,
	"format" text NOT NULL,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"entry_fee" double precision DEFAULT 0 NOT NULL,
	"sponsor_pool" double precision DEFAULT 0 NOT NULL,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web3_marathons_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "web3_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"options" text[] NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "web3_sneakers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_id" integer NOT NULL,
	"owner_id" uuid NOT NULL,
	"class" text NOT NULL,
	"rarity" text NOT NULL,
	"level" smallint DEFAULT 1 NOT NULL,
	"efficiency" real NOT NULL,
	"luck" real NOT NULL,
	"comfort" real NOT NULL,
	"resilience" real NOT NULL,
	"durability" real DEFAULT 100 NOT NULL,
	"projenations" smallint DEFAULT 0 NOT NULL,
	"soulbound" boolean DEFAULT false NOT NULL,
	"equipped" boolean DEFAULT false NOT NULL,
	"parent_a" integer,
	"parent_b" integer,
	"hatch_at" timestamp with time zone,
	"seed" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web3_sneakers_token_id_unique" UNIQUE("token_id")
);
--> statement-breakpoint
CREATE TABLE "web3_stakes" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"amount" double precision DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "web3_txs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" text NOT NULL,
	"block" integer NOT NULL,
	"kind" text NOT NULL,
	"summary" text NOT NULL,
	"from_addr" text NOT NULL,
	"to_addr" text NOT NULL,
	"asset" text,
	"amount" double precision,
	"token_id" integer,
	"user_id" uuid,
	"counterparty_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web3_txs_hash_unique" UNIQUE("hash")
);
--> statement-breakpoint
CREATE TABLE "web3_votes" (
	"proposal_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"choice" smallint NOT NULL,
	"weight" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web3_votes_proposal_id_user_id_pk" PRIMARY KEY("proposal_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "web3_wallets" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"starter_claimed_at" timestamp with time zone,
	"fitpoints_accrued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"faucet_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web3_wallets_address_unique" UNIQUE("address")
);
--> statement-breakpoint
ALTER TABLE "web3_boosts" ADD CONSTRAINT "web3_boosts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_earnings" ADD CONSTRAINT "web3_earnings_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_earnings" ADD CONSTRAINT "web3_earnings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_items" ADD CONSTRAINT "web3_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_ledger" ADD CONSTRAINT "web3_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_listings" ADD CONSTRAINT "web3_listings_sneaker_id_web3_sneakers_id_fk" FOREIGN KEY ("sneaker_id") REFERENCES "public"."web3_sneakers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_listings" ADD CONSTRAINT "web3_listings_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_listings" ADD CONSTRAINT "web3_listings_buyer_id_users_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_marathon_entries" ADD CONSTRAINT "web3_marathon_entries_marathon_id_web3_marathons_id_fk" FOREIGN KEY ("marathon_id") REFERENCES "public"."web3_marathons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_marathon_entries" ADD CONSTRAINT "web3_marathon_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_proposals" ADD CONSTRAINT "web3_proposals_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_sneakers" ADD CONSTRAINT "web3_sneakers_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_stakes" ADD CONSTRAINT "web3_stakes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_txs" ADD CONSTRAINT "web3_txs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_txs" ADD CONSTRAINT "web3_txs_counterparty_id_users_id_fk" FOREIGN KEY ("counterparty_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_votes" ADD CONSTRAINT "web3_votes_proposal_id_web3_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."web3_proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_votes" ADD CONSTRAINT "web3_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web3_wallets" ADD CONSTRAINT "web3_wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "web3_boosts_user_idx" ON "web3_boosts" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE INDEX "web3_earnings_user_created_idx" ON "web3_earnings" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "web3_ledger_user_asset_idx" ON "web3_ledger" USING btree ("user_id","asset");--> statement-breakpoint
CREATE INDEX "web3_ledger_user_created_idx" ON "web3_ledger" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "web3_listings_status_idx" ON "web3_listings" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "web3_listings_sneaker_idx" ON "web3_listings" USING btree ("sneaker_id");--> statement-breakpoint
CREATE INDEX "web3_marathon_entries_user_idx" ON "web3_marathon_entries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "web3_sneakers_owner_idx" ON "web3_sneakers" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "web3_txs_user_created_idx" ON "web3_txs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "web3_txs_token_idx" ON "web3_txs" USING btree ("token_id");--> statement-breakpoint
-- Like every table, the Vault tables are reached only through the backend (see 0001).
ALTER TABLE "web3_wallets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_ledger" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_txs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_sneakers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_boosts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_listings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_marathons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_marathon_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_stakes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_proposals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_votes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "web3_earnings" ENABLE ROW LEVEL SECURITY;
