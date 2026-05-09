-- Runde 5 (2026-05-09): Formell migrasjonsfil for indekser som speiler
-- shared/schema/system.ts (auditLogs) og server/routes.ts (ensurePerformanceIndexes).
-- Runtime-ensure i ensurePerformanceIndexes() rullet allerede ut indeksene
-- mot eksisterende databaser; denne fila eksisterer for langsiktig
-- driftssporbarhet og for friske miljøer som kjører migrasjoner i rekkefølge.

-- Hot-pattern: WHERE entity_type=X AND entity_id=Y ORDER BY created_at DESC
-- (engine-api, inbox-admin, cross-front-publishing).
CREATE INDEX IF NOT EXISTS audit_logs_entity_lookup_idx
  ON audit_logs (entity_type, entity_id, created_at DESC);

-- Hot-pattern: WHERE action=X AND entity_type=Y AND created_at >= Z
-- (i18n.ai_translate månedstotal, cross-front auto-repush feed).
CREATE INDEX IF NOT EXISTS audit_logs_action_entity_created_idx
  ON audit_logs (action, entity_type, created_at DESC);

-- Multi-front-isolasjon: brukere filtreres ofte på front_id i admin-API
-- (faktura/betaling/ordre).
CREATE INDEX IF NOT EXISTS idx_users_front_id
  ON users (front_id);
