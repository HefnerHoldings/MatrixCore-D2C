-- Task #1999 (S-3) — drawer-løft, trigger-flows og CSV import/eksport.
-- Tre nye tabeller for audience-segments. Idempotent.

CREATE TABLE IF NOT EXISTS "audience_segment_size_snapshots" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "segment_id" varchar NOT NULL REFERENCES "audience_segments"("id") ON DELETE CASCADE,
  "day" text NOT NULL,
  "member_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "audience_segment_size_snapshots_seg_day_uniq"
  ON "audience_segment_size_snapshots" ("segment_id", "day");
CREATE INDEX IF NOT EXISTS "audience_segment_size_snapshots_seg_idx"
  ON "audience_segment_size_snapshots" ("segment_id", "day");

CREATE TABLE IF NOT EXISTS "audience_segment_triggers" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "segment_id" varchar NOT NULL REFERENCES "audience_segments"("id") ON DELETE CASCADE,
  "event_type" text NOT NULL,
  "flow_kind" text NOT NULL DEFAULT 'automation',
  "flow_id" varchar NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "last_consumed_at" timestamp,
  "consumed_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "audience_segment_triggers_segment_idx"
  ON "audience_segment_triggers" ("segment_id", "event_type");

CREATE TABLE IF NOT EXISTS "data_export_audit" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "purpose" text NOT NULL,
  "segment_id" varchar,
  "exported_by" varchar,
  "row_count" integer NOT NULL DEFAULT 0,
  "format" text NOT NULL DEFAULT 'csv',
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "data_export_audit_purpose_idx"
  ON "data_export_audit" ("purpose", "created_at");
CREATE INDEX IF NOT EXISTS "data_export_audit_segment_idx"
  ON "data_export_audit" ("segment_id", "created_at");
