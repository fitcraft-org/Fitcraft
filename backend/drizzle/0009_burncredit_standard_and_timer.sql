ALTER TYPE "public"."activity_source" ADD VALUE 'timer';--> statement-breakpoint
ALTER TABLE "web3_earnings" ADD COLUMN "burn_grade" text;--> statement-breakpoint
ALTER TABLE "web3_earnings" ADD COLUMN "active_kcal" real;--> statement-breakpoint
ALTER TABLE "web3_earnings" ADD COLUMN "credited_kcal" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "web3_earnings" ADD COLUMN "kcal_bank_after" real;--> statement-breakpoint
ALTER TABLE "web3_earnings" ADD COLUMN "burn_note" text;--> statement-breakpoint
ALTER TABLE "web3_wallets" ADD COLUMN "kcal_bank" double precision DEFAULT 0 NOT NULL;