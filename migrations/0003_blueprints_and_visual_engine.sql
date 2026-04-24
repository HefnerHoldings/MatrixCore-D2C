-- Sync blueprint tables and visual engine v2 columns with the Drizzle schema in
-- shared/schema/content.ts. The tables `topic_clusters` and `article_blueprints`
-- were originally created ad-hoc via psql because `npm run db:push` blocked on
-- an interactive rename prompt; this migration captures the canonical shape so
-- the schema and database stay in sync. The pipeline_settings columns related
-- to Visual Engine v2 are also added here so the scheduler stops logging the
-- "column \"use_visual_engine_v2\" does not exist" error.

CREATE TABLE IF NOT EXISTS "topic_clusters" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "primary_keyword" text NOT NULL,
  "description" text,
  "pillar_article_id" varchar,
  "owner_id" varchar,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "topic_clusters" ADD CONSTRAINT "topic_clusters_pillar_article_id_articles_id_fk"
    FOREIGN KEY ("pillar_article_id") REFERENCES "articles"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "topic_clusters" ADD CONSTRAINT "topic_clusters_owner_id_users_id_fk"
    FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "topic_clusters_pillar_idx" ON "topic_clusters" ("pillar_article_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "article_blueprints" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "content_plan_item_id" varchar NOT NULL,
  "article_id" varchar,
  "parent_blueprint_id" varchar,
  "variant_label" text,
  "topic" text NOT NULL,
  "primary_keyword" text NOT NULL,
  "angle_title" text,
  "angle_hook" text,
  "angle_alternatives" jsonb,
  "audience_segment" text,
  "funnel_stage" text DEFAULT 'MOFU',
  "intent_type" text DEFAULT 'informational',
  "topic_cluster_id" varchar,
  "cluster_role" text DEFAULT 'standalone',
  "tone_override" text,
  "article_length_override" text,
  "suggested_widgets" jsonb,
  "external_sources" jsonb,
  "internal_links" jsonb,
  "image_concept" jsonb,
  "image_concept_alternatives" jsonb,
  "estimated_cost_nok" integer,
  "estimated_time_minutes" integer,
  "variants_count" integer DEFAULT 1,
  "variant_instructions" jsonb,
  "notes" text,
  "status" text DEFAULT 'draft' NOT NULL,
  "approved_at" timestamp,
  "used_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "article_blueprints" ADD CONSTRAINT "article_blueprints_content_plan_item_id_content_plan_items_id_fk"
    FOREIGN KEY ("content_plan_item_id") REFERENCES "content_plan_items"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "article_blueprints" ADD CONSTRAINT "article_blueprints_article_id_articles_id_fk"
    FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "article_blueprints" ADD CONSTRAINT "article_blueprints_topic_cluster_id_topic_clusters_id_fk"
    FOREIGN KEY ("topic_cluster_id") REFERENCES "topic_clusters"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "article_blueprints_plan_item_idx" ON "article_blueprints" ("content_plan_item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "article_blueprints_article_idx" ON "article_blueprints" ("article_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "article_blueprints_status_idx" ON "article_blueprints" ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "article_blueprints_parent_idx" ON "article_blueprints" ("parent_blueprint_id");
--> statement-breakpoint
ALTER TABLE "pipeline_settings"
  ADD COLUMN IF NOT EXISTS "use_visual_engine_v2" boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS "visual_engine_v2_variants" integer DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "visual_engine_v2_similarity_threshold" real DEFAULT 0.85;
--> statement-breakpoint
-- content_plan_items gained per-item overrides that drive blueprint generation
-- (tone, audience, length, widgets, sources, variants, cluster role, pillar
-- linking). The scheduler queries these columns; without them, scheduled
-- publishing fails with "column tone_override does not exist".
ALTER TABLE "content_plan_items"
  ADD COLUMN IF NOT EXISTS "tone_override" text,
  ADD COLUMN IF NOT EXISTS "target_audience_override" text,
  ADD COLUMN IF NOT EXISTS "article_length_override" text,
  ADD COLUMN IF NOT EXISTS "image_count_override" integer,
  ADD COLUMN IF NOT EXISTS "internal_link_count_override" integer,
  ADD COLUMN IF NOT EXISTS "widget_set_override" text,
  ADD COLUMN IF NOT EXISTS "external_sources_override" text,
  ADD COLUMN IF NOT EXISTS "variants_count" integer DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "pillar_article_id" varchar,
  ADD COLUMN IF NOT EXISTS "cluster_role" text DEFAULT 'standalone';
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "content_plan_items" ADD CONSTRAINT "content_plan_items_pillar_article_id_articles_id_fk"
    FOREIGN KEY ("pillar_article_id") REFERENCES "articles"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_plan_items_pillar_idx" ON "content_plan_items" ("pillar_article_id");
