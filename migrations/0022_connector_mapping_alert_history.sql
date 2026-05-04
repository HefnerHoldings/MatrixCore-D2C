-- Task #989 — Historikk over friskmeldte mapping-alarmer.
--
-- `connector_mapping_alerts` deduper aktive alarmer ved å slette raden
-- når en mapping friskner. Drift hadde dermed ingen måte å se mønstre i
-- ettertid ("denne mappingen har alarmert tre ganger denne uken").
--
-- Denne tabellen er append-only og fylles av
-- `runMappingHealthMonitor()` (server/services/connectors/
-- mapping-health-monitor.ts) i recovery-grenen rett før den aktive
-- alarm-raden slettes. Vi snapshotter både hitRate ved utløsning og ved
-- friskmelding (i basispunkter, 0–10000, for stabilitet) sammen med
-- triggeredAt/resolvedAt slik at UI-en kan vise varighet og før/etter
-- treffrate i Mapping-helse-fanen uten å måtte joine mot
-- admin_notifications-feeden.
--
-- Migrasjonen er idempotent (IF NOT EXISTS) slik at den er trygg å kjøre
-- på databaser hvor `npm run db:push` allerede har opprettet tabellen.

CREATE TABLE IF NOT EXISTS "connector_mapping_alert_history" (
  "id"                       varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "mapping_id"               varchar NOT NULL,
  "connector_id"             varchar NOT NULL,
  "threshold_bp"             integer NOT NULL,
  "hit_rate_at_trigger_bp"   integer NOT NULL,
  "hit_rate_at_recovery_bp"  integer NOT NULL,
  "evaluated_at_trigger"     integer NOT NULL,
  "hits_at_trigger"          integer NOT NULL,
  "evaluated_at_recovery"    integer NOT NULL,
  "hits_at_recovery"         integer NOT NULL,
  "triggered_at"             timestamp NOT NULL,
  "resolved_at"              timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connector_mapping_alert_history_connector_idx"
  ON "connector_mapping_alert_history" ("connector_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connector_mapping_alert_history_mapping_idx"
  ON "connector_mapping_alert_history" ("mapping_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connector_mapping_alert_history_resolved_idx"
  ON "connector_mapping_alert_history" ("resolved_at");
