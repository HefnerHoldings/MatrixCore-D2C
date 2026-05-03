-- Task #784 — Smart inbox-AI. Signal-tabell brukt av
-- `generateInboxSignals()` (scheduler hver 15. min) og admin-widgeten
-- `IssuesInboxWidget`/`InboxAlt`. Idempotent slik at den er trygg å
-- kjøre på databaser hvor `npm run db:push` allerede har laget tabellen.

CREATE TABLE IF NOT EXISTS "inbox_signals" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "front_id" varchar,
  "type" text NOT NULL,
  "severity" text DEFAULT 'info' NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "entity_ids" text[] DEFAULT '{}'::text[],
  "context_key" text,
  "suggestion_id" varchar,
  "context" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "generated_by" text DEFAULT 'rule' NOT NULL,
  "dismissed_by" varchar,
  "dismissed_at" timestamp,
  "snoozed_until" timestamp,
  "expires_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_signals_front_idx"
  ON "inbox_signals" USING btree ("front_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_signals_severity_idx"
  ON "inbox_signals" USING btree ("severity");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_signals_type_idx"
  ON "inbox_signals" USING btree ("type");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_signals_created_at_idx"
  ON "inbox_signals" USING btree ("created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "inbox_signals_active_uq"
  ON "inbox_signals" ("type", "context_key")
  WHERE dismissed_at IS NULL AND context_key IS NOT NULL;
