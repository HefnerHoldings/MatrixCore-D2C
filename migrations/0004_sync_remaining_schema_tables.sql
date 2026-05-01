-- Sync the remaining tables defined in shared/schema/* that were never created
-- in the database. These caused `npm run db:push -- --force` to block on
-- interactive "create or rename" prompts (the first one was `image_variants`,
-- followed by `campaign_landing_pages`, `click_events`, `ga4_daily_cache`,
-- `video_render_jobs` and `campaign_article_links`). This migration captures
-- their canonical shape so the schema and database stay in sync, following the
-- same idempotent pattern as `0003_blueprints_and_visual_engine.sql`.

-- shared/schema/system.ts :: emailTemplates
-- Created here so that `drizzle-kit migrate` can apply the chain on a fresh
-- DB. The table was previously introduced via `db:push` only, leaving the
-- RENAME CONSTRAINT below referring to a missing relation.
CREATE TABLE IF NOT EXISTS "email_templates" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "type" text NOT NULL,
  "name" text NOT NULL,
  "subject" text NOT NULL,
  "html_content" text NOT NULL,
  "design_json" jsonb,
  "variables" text[] DEFAULT '{}'::text[],
  "is_active" boolean DEFAULT true,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "email_templates_type_key" UNIQUE("type")
);
CREATE INDEX IF NOT EXISTS "email_templates_type_idx" ON "email_templates" ("type");

-- shared/schema/content.ts :: imageVariants
CREATE TABLE IF NOT EXISTS "image_variants" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "article_id" varchar NOT NULL,
  "section_index" integer NOT NULL,
  "section_heading" text,
  "image_type" text DEFAULT 'contextual',
  "image_url" text NOT NULL,
  "alt_text" text,
  "prompt" text NOT NULL,
  "description" text,
  "method" text NOT NULL,
  "embedding" jsonb,
  "quality_score" integer,
  "brand_fit_score" integer,
  "authenticity_score" integer,
  "relevance_score" integer,
  "critic_reason" text,
  "similarity_warning" real,
  "is_selected" boolean DEFAULT false NOT NULL,
  "cost_nok" integer,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "image_variants" ADD CONSTRAINT "image_variants_article_id_articles_id_fk"
    FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "image_variants_article_idx" ON "image_variants" ("article_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "image_variants_section_idx" ON "image_variants" ("article_id", "section_index");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "image_variants_selected_idx" ON "image_variants" ("is_selected");
--> statement-breakpoint

-- shared/schema/marketing.ts :: campaignLandingPages
CREATE TABLE IF NOT EXISTS "campaign_landing_pages" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "campaign_id" varchar NOT NULL,
  "url" text NOT NULL,
  "label" text,
  "is_default" boolean DEFAULT false,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_lp_campaign_idx" ON "campaign_landing_pages" ("campaign_id");
--> statement-breakpoint

-- shared/schema/marketing.ts :: clickEvents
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
CREATE INDEX IF NOT EXISTS "click_events_variant_idx" ON "click_events" ("variant_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "click_events_campaign_idx" ON "click_events" ("campaign_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "click_events_created_idx" ON "click_events" ("created_at");
--> statement-breakpoint

-- shared/schema/marketing.ts :: videoRenderJobs
CREATE TABLE IF NOT EXISTS "video_render_jobs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "template_id" text NOT NULL,
  "format" text DEFAULT '9:16' NOT NULL,
  "duration_sec" integer DEFAULT 6 NOT NULL,
  "props" jsonb NOT NULL,
  "output_path" text,
  "output_url" text,
  "media_asset_id" varchar,
  "campaign_id" varchar,
  "error" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "video_render_status_idx" ON "video_render_jobs" ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "video_render_campaign_idx" ON "video_render_jobs" ("campaign_id");
--> statement-breakpoint

-- shared/schema/marketing.ts :: campaignArticleLinks
CREATE TABLE IF NOT EXISTS "campaign_article_links" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "campaign_id" varchar NOT NULL,
  "article_id" varchar NOT NULL,
  "link_type" text DEFAULT 'related' NOT NULL,
  "notes" text,
  "created_by" varchar,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_article_links_campaign_idx" ON "campaign_article_links" ("campaign_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_article_links_article_idx" ON "campaign_article_links" ("article_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "campaign_article_links_unique" ON "campaign_article_links" ("campaign_id", "article_id");
--> statement-breakpoint

-- shared/schema/system.ts :: ga4DailyCache
CREATE TABLE IF NOT EXISTS "ga4_daily_cache" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "property_id" text NOT NULL,
  "date" timestamp NOT NULL,
  "sessions" integer DEFAULT 0,
  "active_users" integer DEFAULT 0,
  "page_views" integer DEFAULT 0,
  "bounce_rate" real DEFAULT 0,
  "avg_session_duration" real DEFAULT 0,
  "screen_page_views_per_session" real DEFAULT 0,
  "new_users" integer DEFAULT 0,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ga4_cache_property_date_idx" ON "ga4_daily_cache" ("property_id", "date");
--> statement-breakpoint

-- The following ALTER TABLE statements add columns that exist in
-- shared/schema/* but were never added to the database. Without these,
-- `npm run db:push -- --force` blocks on interactive "create or rename column"
-- prompts (e.g. impression_events.ip_address vs the legacy ip_hash column).
-- Each ADD COLUMN uses IF NOT EXISTS so this migration stays idempotent.

-- shared/schema/marketing.ts :: adCreativeVariants
ALTER TABLE "ad_creative_variants"
  ADD COLUMN IF NOT EXISTS "ad_set_id" varchar,
  ADD COLUMN IF NOT EXISTS "landing_page_id" varchar,
  ADD COLUMN IF NOT EXISTS "ad_format" text,
  ADD COLUMN IF NOT EXISTS "banner_size" text,
  ADD COLUMN IF NOT EXISTS "placement_type" text;
--> statement-breakpoint

-- shared/schema/marketing.ts :: adCreatives
ALTER TABLE "ad_creatives"
  ADD COLUMN IF NOT EXISTS "studio_project_id" varchar;
--> statement-breakpoint

-- shared/schema/marketing.ts :: adPerformanceSnapshots
ALTER TABLE "ad_performance_snapshots"
  ADD COLUMN IF NOT EXISTS "platform" text;
--> statement-breakpoint

-- shared/schema/marketing.ts :: adSets
ALTER TABLE "ad_sets"
  ADD COLUMN IF NOT EXISTS "banner_sizes" text[],
  ADD COLUMN IF NOT EXISTS "placement_types" text[],
  ADD COLUMN IF NOT EXISTS "budget" integer;
--> statement-breakpoint

-- shared/schema/marketing.ts :: admarketSyncLog
ALTER TABLE "admarket_sync_log"
  ADD COLUMN IF NOT EXISTS "campaigns_matched" integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "snapshots_created" integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "sync_data" jsonb,
  ADD COLUMN IF NOT EXISTS "created_at" timestamp DEFAULT now() NOT NULL;
--> statement-breakpoint

-- shared/schema/core.ts :: articles (cluster fields)
ALTER TABLE "articles"
  ADD COLUMN IF NOT EXISTS "pillar_article_id" varchar,
  ADD COLUMN IF NOT EXISTS "cluster_role" text;
--> statement-breakpoint

-- shared/schema/intelligence.ts :: autopilotReviewItems
ALTER TABLE "autopilot_review_items"
  ADD COLUMN IF NOT EXISTS "reviewed_by" varchar;
--> statement-breakpoint

-- shared/schema/marketing.ts :: creativeAssets
ALTER TABLE "creative_assets"
  ADD COLUMN IF NOT EXISTS "angle_index" integer,
  ADD COLUMN IF NOT EXISTS "variant_label" text,
  ADD COLUMN IF NOT EXISTS "content" jsonb,
  ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'draft' NOT NULL;
--> statement-breakpoint

-- shared/schema/marketing.ts :: creativeProjects
ALTER TABLE "creative_projects"
  ADD COLUMN IF NOT EXISTS "objective" text,
  ADD COLUMN IF NOT EXISTS "target_audience" text,
  ADD COLUMN IF NOT EXISTS "message" text,
  ADD COLUMN IF NOT EXISTS "platforms" text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS "media_type" text DEFAULT 'text' NOT NULL,
  ADD COLUMN IF NOT EXISTS "tone" text DEFAULT 'professional',
  ADD COLUMN IF NOT EXISTS "num_variants" integer DEFAULT 2 NOT NULL,
  ADD COLUMN IF NOT EXISTS "angles" jsonb,
  ADD COLUMN IF NOT EXISTS "updated_at" timestamp DEFAULT now() NOT NULL;
--> statement-breakpoint

-- shared/schema/content.ts :: imageLog (Visual Engine v2 fields)
ALTER TABLE "image_log"
  ADD COLUMN IF NOT EXISTS "embedding" jsonb,
  ADD COLUMN IF NOT EXISTS "embedding_description" text,
  ADD COLUMN IF NOT EXISTS "section_index" integer,
  ADD COLUMN IF NOT EXISTS "section_heading" text,
  ADD COLUMN IF NOT EXISTS "quality_score" integer,
  ADD COLUMN IF NOT EXISTS "cost_nok" integer;
--> statement-breakpoint

-- shared/schema/marketing.ts :: impressionEvents
-- The legacy `ip_hash` column was renamed to `ip_address` to match the Drizzle
-- schema. The column was empty in production (no historical hashes to
-- preserve), so a straight RENAME removes the drift that previously caused
-- `drizzle-kit push --force` to block on an interactive create-vs-rename
-- prompt. The DO block keeps this migration idempotent: it only renames if
-- the legacy column still exists, otherwise it ensures `ip_address` is
-- present.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'impression_events' AND column_name = 'ip_hash'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'impression_events' AND column_name = 'ip_address'
  ) THEN
    ALTER TABLE "impression_events" RENAME COLUMN "ip_hash" TO "ip_address";
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "impression_events"
  ADD COLUMN IF NOT EXISTS "ip_address" text,
  ADD COLUMN IF NOT EXISTS "ad_set_id" varchar,
  ADD COLUMN IF NOT EXISTS "banner_size" text,
  ADD COLUMN IF NOT EXISTS "placement_type" text,
  ADD COLUMN IF NOT EXISTS "publisher_domain" text,
  ADD COLUMN IF NOT EXISTS "impression_id" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "impression_events_campaign_idx" ON "impression_events" ("campaign_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "impression_events_impression_id_idx" ON "impression_events" ("impression_id");
--> statement-breakpoint

-- Several columns marked `.unique()` in the Drizzle schema were originally
-- created with the PostgreSQL default `<table>_<column>_key` constraint name.
-- Drizzle expects `<table>_<column>_unique` and otherwise prompts to truncate
-- the table to add a duplicate constraint. Rename the existing constraints to
-- the Drizzle-canonical name. ALTER ... RENAME CONSTRAINT is wrapped in
-- DO blocks so the migration stays idempotent across reruns.
DO $$ BEGIN
  ALTER TABLE "ad_campaigns" RENAME CONSTRAINT "ad_campaigns_share_token_key" TO "ad_campaigns_share_token_unique";
EXCEPTION
  WHEN undefined_object THEN null;
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "email_templates" RENAME CONSTRAINT "email_templates_type_key" TO "email_templates_type_unique";
EXCEPTION
  WHEN undefined_object THEN null;
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "generation_engines" RENAME CONSTRAINT "generation_engines_slug_key" TO "generation_engines_slug_unique";
EXCEPTION
  WHEN undefined_object THEN null;
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "orb_memory" RENAME CONSTRAINT "orb_memory_key_key" TO "orb_memory_key_unique";
EXCEPTION
  WHEN undefined_object THEN null;
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "partners" RENAME CONSTRAINT "partners_email_key" TO "partners_email_unique";
EXCEPTION
  WHEN undefined_object THEN null;
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "portal_users" RENAME CONSTRAINT "portal_users_email_key" TO "portal_users_email_unique";
EXCEPTION
  WHEN undefined_object THEN null;
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "products" RENAME CONSTRAINT "products_slug_key" TO "products_slug_unique";
EXCEPTION
  WHEN undefined_object THEN null;
  WHEN duplicate_object THEN null;
END $$;
