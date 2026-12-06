ALTER TABLE "activities" ADD COLUMN "device_name" text;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "device_model" text;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "device_kind" text;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "trust_level" text DEFAULT 'self_reported' NOT NULL;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "proof_flags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "activities_owner_source_external_uq" ON "activities" USING btree ("owner_id","source","external_id") WHERE "activities"."external_id" is not null;--> statement-breakpoint
-- Existing activities get the trust level their source implies.
UPDATE "activities" SET "trust_level" = CASE
  WHEN "source" IN ('healthkit', 'health_connect', 'garmin', 'ble_device', 'fitbit', 'polar', 'strava') THEN 'device'
  WHEN "source" = 'recorded' THEN 'gps'
  WHEN "source" = 'session' THEN 'in_app'
  ELSE 'self_reported'
END;
