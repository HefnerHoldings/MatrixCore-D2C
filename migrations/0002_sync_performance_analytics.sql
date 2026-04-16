-- Fix ad_demographic_performance: add missing columns and adjust types
ALTER TABLE "ad_demographic_performance"
  ADD COLUMN IF NOT EXISTS "platform" text NOT NULL DEFAULT 'custom',
  ADD COLUMN IF NOT EXISTS "campaign_name" text,
  ADD COLUMN IF NOT EXISTS "ad_id" text,
  ADD COLUMN IF NOT EXISTS "ad_name" text,
  ADD COLUMN IF NOT EXISTS "region" text NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS "device" text NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS "placement" text NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS "revenue" integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "ctr" text DEFAULT '0',
  ADD COLUMN IF NOT EXISTS "cpa" integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "roas" text DEFAULT '0',
  ADD COLUMN IF NOT EXISTS "synced_at" timestamp NOT NULL DEFAULT now();
--> statement-breakpoint
ALTER TABLE "ad_demographic_performance"
  ALTER COLUMN "age_range" TYPE text,
  ALTER COLUMN "age_range" SET NOT NULL,
  ALTER COLUMN "age_range" SET DEFAULT 'all',
  ALTER COLUMN "gender" TYPE text,
  ALTER COLUMN "gender" SET NOT NULL,
  ALTER COLUMN "gender" SET DEFAULT 'all';
--> statement-breakpoint
ALTER TABLE "ad_demographic_performance"
  ALTER COLUMN "date" TYPE timestamp WITHOUT TIME ZONE USING "date"::timestamp,
  ALTER COLUMN "date" SET NOT NULL,
  ALTER COLUMN "date" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "ad_demographic_performance"
  ALTER COLUMN "spend" TYPE integer USING "spend"::integer;
--> statement-breakpoint
ALTER TABLE "ad_demographic_performance"
  ALTER COLUMN "campaign_id" TYPE text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ad_demo_perf_platform_date_idx" ON "ad_demographic_performance" USING btree ("platform","date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ad_demo_perf_ad_idx" ON "ad_demographic_performance" USING btree ("ad_id","date");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ad_demo_perf_uniq" ON "ad_demographic_performance" USING btree ("platform","ad_id","date","age_range","gender","region","device","placement");
--> statement-breakpoint
ALTER TABLE "ad_demographic_performance" DROP COLUMN IF EXISTS "created_at";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "campaign_landing_pages" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "campaign_id" varchar NOT NULL,
        "url" text NOT NULL,
        "label" text,
        "is_default" boolean DEFAULT false,
        "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_lp_campaign_idx" ON "campaign_landing_pages" USING btree ("campaign_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "click_events" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "variant_id" varchar NOT NULL,
        "campaign_id" varchar NOT NULL,
        "ad_set_id" varchar,
        "landing_page_url" text,
        "utm_source" text,
        "utm_medium" text,
        "utm_campaign" text,
        "utm_content" text,
        "ad_format" text,
        "banner_size" text,
        "placement_type" text,
        "ip_address" text,
        "user_agent" text,
        "referer" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "click_events_variant_idx" ON "click_events" USING btree ("variant_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "click_events_campaign_idx" ON "click_events" USING btree ("campaign_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "click_events_created_idx" ON "click_events" USING btree ("created_at");
--> statement-breakpoint
ALTER TABLE "ad_creative_variants"
  ADD COLUMN IF NOT EXISTS "ad_set_id" varchar,
  ADD COLUMN IF NOT EXISTS "landing_page_id" varchar,
  ADD COLUMN IF NOT EXISTS "ad_format" text,
  ADD COLUMN IF NOT EXISTS "banner_size" text,
  ADD COLUMN IF NOT EXISTS "placement_type" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ad_variants_adset_idx" ON "ad_creative_variants" USING btree ("ad_set_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "campaign_packs" (
        "id" varchar PRIMARY KEY NOT NULL,
        "brief" jsonb NOT NULL,
        "status" text DEFAULT 'pending' NOT NULL,
        "progress" integer DEFAULT 0 NOT NULL,
        "status_message" text DEFAULT '' NOT NULL,
        "angles" jsonb DEFAULT '[]'::jsonb,
        "platform_copy" jsonb DEFAULT '[]'::jsonb,
        "main_image_url" text,
        "image_exports" jsonb DEFAULT '[]'::jsonb,
        "videos" jsonb DEFAULT '[]'::jsonb,
        "error" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "completed_at" timestamp
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_packs_status_idx" ON "campaign_packs" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_packs_created_idx" ON "campaign_packs" USING btree ("created_at");
