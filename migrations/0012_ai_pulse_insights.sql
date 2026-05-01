-- Task #612 — AI-pulsen / Insights-motor (Bolk 6).
--
-- Oppretter `ai_pulse_insights`-tabellen som lagrer dagens daglige
-- AI-anbefaling for PulseToppen 1C. Én rad per (front, dag) — server-
-- sidens insights-engine sjekker eksisterende rad før insert siden
-- NULL-semantikken i Postgres ikke tillater hard UNIQUE på (front_id,
-- date_key). Idempotent (`IF NOT EXISTS`) slik at den er safe å kjøre
-- på databaser som allerede har fått tabellen via `npm run db:push`
-- (primær-kanalen — denne SQL-en er reserve, jf. replit.md).

CREATE TABLE IF NOT EXISTS "ai_pulse_insights" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "front_id" varchar,
  "date_key" text NOT NULL,
  "signal_type" text NOT NULL,
  "signal_score" real DEFAULT 0 NOT NULL,
  "severity" text DEFAULT 'info' NOT NULL,
  "title" text NOT NULL,
  "message" text NOT NULL,
  "action_label" text,
  "action_tab" text,
  "action_hub" text,
  "action_payload" jsonb,
  "signal_data" jsonb,
  "status" text DEFAULT 'pending' NOT NULL,
  "llm_provider" text,
  "llm_model" text,
  "llm_fallback_used" boolean DEFAULT false NOT NULL,
  "shown_at" timestamp,
  "skipped_at" timestamp,
  "acted_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_pulse_date_idx"        ON "ai_pulse_insights" USING btree ("date_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_pulse_front_date_idx"  ON "ai_pulse_insights" USING btree ("front_id","date_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_pulse_status_idx"      ON "ai_pulse_insights" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_pulse_signal_idx"      ON "ai_pulse_insights" USING btree ("signal_type");
