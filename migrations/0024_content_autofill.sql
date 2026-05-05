-- Task #1138 — Auto-fyll AI-kø fra SEO-radar og cluster-gap.
--
-- Oppretter to tabeller for auto-fyll-funksjonen:
--   • content_autofill_settings — singleton-konfigurasjon
--   • content_autofill_runs     — historikk over enqueue-forsøk
--
-- Idempotent: kan kjøres trygt på databaser hvor `npm run db:push`
-- allerede har laget tabellene.

CREATE TABLE IF NOT EXISTS "content_autofill_settings" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "threshold" integer DEFAULT 5 NOT NULL,
  "daily_cap" integer DEFAULT 3 NOT NULL,
  "monthly_budget_nok" integer DEFAULT 5000 NOT NULL,
  "sources_enabled" jsonb DEFAULT '{"seoGap": true, "clusterGap": true, "seasonal": true}'::jsonb NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "content_autofill_runs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source" text NOT NULL,
  "topic" text NOT NULL,
  "reason" text,
  "plan_item_id" varchar,
  "article_id" varchar,
  "status" text DEFAULT 'queued' NOT NULL,
  "cost_nok" real DEFAULT 0,
  "error_message" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "content_autofill_runs_created_idx"
  ON "content_autofill_runs" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_autofill_runs_plan_item_idx"
  ON "content_autofill_runs" USING btree ("plan_item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_autofill_runs_article_idx"
  ON "content_autofill_runs" USING btree ("article_id");
