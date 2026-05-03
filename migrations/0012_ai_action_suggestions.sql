-- Task #751 — AI-copilot. Forslags-tabell for admin-widgeten.
-- Idempotent (`IF NOT EXISTS`) slik at den er trygg å kjøre på databaser
-- som allerede har fått tabellen via `npm run db:push` (primær-kanalen).

CREATE TABLE IF NOT EXISTS "ai_action_suggestions" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "type" text NOT NULL,
  "context_key" text,
  "title" text NOT NULL,
  "context" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "consequence_text" text NOT NULL,
  "score" integer DEFAULT 0 NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "executed_by" varchar,
  "executed_at" timestamp,
  "dismissed_at" timestamp,
  "reversal_token" text,
  "reverted_at" timestamp,
  "revert_payload" jsonb,
  "audit_log_id" varchar
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_action_suggestions_status_idx"
  ON "ai_action_suggestions" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_action_suggestions_type_idx"
  ON "ai_action_suggestions" USING btree ("type");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ai_action_suggestions_pending_uq"
  ON "ai_action_suggestions" ("type", "context_key")
  WHERE status = 'pending';
