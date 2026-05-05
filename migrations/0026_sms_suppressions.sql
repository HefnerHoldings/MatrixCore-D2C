-- Task #634 — sms_suppressions: single source of truth for opted-out
-- MSISDNs (kunder som har svart STOP til Twilio). Konsulteres av
-- sms-dispatcher før Twilio-kall, og populeres automatisk av Twilio
-- StatusCallback (DLR) når ErrorCode 21610 mottas.
--
-- Phone er primærnøkkel (idempotent upsert ved gjentatte STOP-events).
-- E.164-formatert (samme normaliseringsregel som dispatcher.formatNorwegianPhone).
CREATE TABLE IF NOT EXISTS "sms_suppressions" (
  "phone" text PRIMARY KEY,
  "reason" text NOT NULL,
  "source" text NOT NULL DEFAULT 'twilio_dlr',
  "provider_sid" text,
  "metadata" jsonb DEFAULT '{}'::jsonb,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "sms_suppressions_created_idx"
  ON "sms_suppressions" USING btree ("created_at");
