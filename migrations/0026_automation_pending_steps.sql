-- Task #656 — Pending steps for automation flows.
--
-- Når en `delay`-node treffes i en flow-graf persisterer runneren
-- hver downstream-edge som en separat rad her. Scheduler-jobben
-- `processPendingAutomationStepsJob` plukker rader der `scheduled_at`
-- har passert nå-tidspunktet, sletter dem og resumerer traverseringen
-- fra `next_node_id` med samme `context` + `entity` som ved
-- opprinnelig kjøring.
CREATE TABLE IF NOT EXISTS "automation_pending_steps" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "flow_id" varchar NOT NULL,
  "front_id" varchar,
  "delay_node_id" varchar NOT NULL,
  "next_node_id" varchar NOT NULL,
  "context" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "entity" jsonb,
  "scheduled_at" timestamp NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "automation_pending_steps_due_idx"
  ON "automation_pending_steps" ("scheduled_at");
CREATE INDEX IF NOT EXISTS "automation_pending_steps_flow_idx"
  ON "automation_pending_steps" ("flow_id");
