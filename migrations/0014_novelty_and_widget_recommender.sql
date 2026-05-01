-- Task #637 — Smartere auto-publisering: novelty-sjekk + smart widget-anbefaler.
-- Legger til to nye embedding-tabeller (etter mønster fra image_log/image_variants),
-- jsonb-felter for novelty-rapport på artikler og blueprints, jsonb-felt for widget-
-- forslag på artikler, samt to nye terskel-felter på pipeline_settings.
-- Idempotent: alle endringer bruker IF NOT EXISTS / ADD COLUMN IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS "prompt_embeddings" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "blueprint_id" varchar NOT NULL,
  "prompt_text" text NOT NULL,
  "embedding" jsonb NOT NULL,
  "model" text NOT NULL DEFAULT 'text-embedding-3-small',
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "prompt_embeddings" ADD CONSTRAINT "prompt_embeddings_blueprint_id_article_blueprints_id_fk"
    FOREIGN KEY ("blueprint_id") REFERENCES "article_blueprints"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prompt_embeddings_blueprint_idx" ON "prompt_embeddings" ("blueprint_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prompt_embeddings_created_idx" ON "prompt_embeddings" ("created_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "article_embeddings" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "article_id" varchar NOT NULL,
  "kind" text NOT NULL,
  "source_text" text NOT NULL,
  "embedding" jsonb NOT NULL,
  "model" text NOT NULL DEFAULT 'text-embedding-3-small',
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "article_embeddings" ADD CONSTRAINT "article_embeddings_article_id_articles_id_fk"
    FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "article_embeddings_article_idx" ON "article_embeddings" ("article_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "article_embeddings_kind_idx" ON "article_embeddings" ("kind");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "article_embeddings_created_idx" ON "article_embeddings" ("created_at");
--> statement-breakpoint

ALTER TABLE "articles" ADD COLUMN IF NOT EXISTS "novelty_report" jsonb;
--> statement-breakpoint
ALTER TABLE "articles" ADD COLUMN IF NOT EXISTS "widget_suggestions" jsonb;
--> statement-breakpoint
ALTER TABLE "article_blueprints" ADD COLUMN IF NOT EXISTS "novelty_report" jsonb;
--> statement-breakpoint
ALTER TABLE "pipeline_settings" ADD COLUMN IF NOT EXISTS "prompt_novelty_threshold" real DEFAULT 0.85;
--> statement-breakpoint
ALTER TABLE "pipeline_settings" ADD COLUMN IF NOT EXISTS "article_novelty_threshold" real DEFAULT 0.82;
