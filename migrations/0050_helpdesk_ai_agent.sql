-- Task #3016
ALTER TABLE helpdesk_kb_articles ADD COLUMN IF NOT EXISTS front_id varchar;
ALTER TABLE helpdesk_kb_articles ADD COLUMN IF NOT EXISTS language text;
CREATE INDEX IF NOT EXISTS helpdesk_kb_articles_front_idx ON helpdesk_kb_articles (tenant_id, front_id);
CREATE INDEX IF NOT EXISTS helpdesk_kb_articles_lang_idx ON helpdesk_kb_articles (tenant_id, language);

-- Task #3016 — AI-helpdesk-agent
-- Tre nye tabeller for agent-runs, HITL-kø og KB-gap-logg.

CREATE TABLE IF NOT EXISTS "helpdesk_agent_runs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" varchar NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "ticket_id" varchar NOT NULL REFERENCES "helpdesk_tickets"("id") ON DELETE CASCADE,
  "decision" text NOT NULL,
  "intent" text,
  "confidence" real,
  "sentiment_bucket" text,
  "tools_invoked" jsonb DEFAULT '[]'::jsonb,
  "kb_hits" integer NOT NULL DEFAULT 0,
  "input_tokens" integer NOT NULL DEFAULT 0,
  "output_tokens" integer NOT NULL DEFAULT 0,
  "cost_ore" integer NOT NULL DEFAULT 0,
  "latency_ms" integer NOT NULL DEFAULT 0,
  "deflected" boolean NOT NULL DEFAULT false,
  "error_message" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "helpdesk_agent_runs_tenant_idx"
  ON "helpdesk_agent_runs" ("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "helpdesk_agent_runs_ticket_idx"
  ON "helpdesk_agent_runs" ("ticket_id");
CREATE INDEX IF NOT EXISTS "helpdesk_agent_runs_tenant_decision_idx"
  ON "helpdesk_agent_runs" ("tenant_id", "decision", "created_at");

CREATE TABLE IF NOT EXISTS "helpdesk_agent_actions_pending" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" varchar NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "ticket_id" varchar NOT NULL REFERENCES "helpdesk_tickets"("id") ON DELETE CASCADE,
  "run_id" varchar REFERENCES "helpdesk_agent_runs"("id") ON DELETE SET NULL,
  "tool" text NOT NULL,
  "reason" text,
  "input" jsonb NOT NULL,
  "preview" text,
  "status" text NOT NULL DEFAULT 'pending',
  "expires_at" timestamp NOT NULL,
  "reviewed_by" varchar,
  "reviewed_at" timestamp,
  "reviewer_comment" text,
  "execution_result" jsonb,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "helpdesk_agent_actions_tenant_status_idx"
  ON "helpdesk_agent_actions_pending" ("tenant_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "helpdesk_agent_actions_ticket_idx"
  ON "helpdesk_agent_actions_pending" ("ticket_id");
CREATE INDEX IF NOT EXISTS "helpdesk_agent_actions_expires_idx"
  ON "helpdesk_agent_actions_pending" ("expires_at");

CREATE TABLE IF NOT EXISTS "helpdesk_kb_gaps" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" varchar NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "ticket_id" varchar REFERENCES "helpdesk_tickets"("id") ON DELETE SET NULL,
  "query" text NOT NULL,
  "intent" text,
  "occurrences" integer NOT NULL DEFAULT 1,
  "last_seen_at" timestamp NOT NULL DEFAULT now(),
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "helpdesk_kb_gaps_tenant_query_uq"
  ON "helpdesk_kb_gaps" ("tenant_id", "query");
CREATE INDEX IF NOT EXISTS "helpdesk_kb_gaps_tenant_last_seen_idx"
  ON "helpdesk_kb_gaps" ("tenant_id", "last_seen_at");
