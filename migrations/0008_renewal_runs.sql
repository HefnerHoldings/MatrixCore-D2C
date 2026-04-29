-- Task #387 — Logger hver kjøring av fornyelses-jobben.
--
-- Brukes av admin-panelet "Fornyelses-kontroll" for å vise et "Siste-kjøring"-
-- kort + 20-historikk slik at kundeservice ser om jobben går som den skal.
-- Idempotent: kan kjøres flere ganger uten å feile.

CREATE TABLE IF NOT EXISTS "renewal_runs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "started_at" timestamp DEFAULT now() NOT NULL,
  "finished_at" timestamp,
  "processed" integer DEFAULT 0 NOT NULL,
  "succeeded" integer DEFAULT 0 NOT NULL,
  "failed" integer DEFAULT 0 NOT NULL,
  "skipped" integer DEFAULT 0 NOT NULL,
  "total_amount_ore" integer DEFAULT 0 NOT NULL,
  "dry_run" boolean DEFAULT false NOT NULL,
  "subscription_id" varchar,
  "triggered_by_user_id" varchar,
  "trigger_source" text DEFAULT 'scheduler' NOT NULL,
  "notes" text
);

CREATE INDEX IF NOT EXISTS "renewal_runs_started_idx" ON "renewal_runs" ("started_at");
CREATE INDEX IF NOT EXISTS "renewal_runs_dry_run_idx" ON "renewal_runs" ("dry_run");
