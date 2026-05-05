-- Task #633 — Admin-overstyrte SMS-maler.
-- Speiler `email_templates` (0024_*) men SMS har bare body — ingen subject,
-- ingen html, ingen designJson. `getResolvedSmsTemplate` i
-- `server/sms-templates-defaults.ts` slår opp denne tabellen før den faller
-- tilbake til de hard-koda defaultene.

CREATE TABLE IF NOT EXISTS "sms_templates" (
  "id"         varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "type"       text NOT NULL UNIQUE,
  "name"       text NOT NULL,
  "body"       text NOT NULL,
  "variables"  text[] DEFAULT '{}'::text[],
  "is_active"  boolean DEFAULT true,
  "updated_at" timestamp NOT NULL DEFAULT now(),
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "sms_templates_type_idx" ON "sms_templates" ("type");
