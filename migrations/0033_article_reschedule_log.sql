-- Task #1192 — Logg over alle omplanlegginger (drag-drop og POSTs til
-- /api/admin/content/upcoming/:id/reschedule og /postpone). Vises i
-- artikkel-hub-sidebaren slik at redaktørene ser hvem som flyttet
-- artikkelen, fra hvilket tidspunkt til hvilket og når.
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til tabellen/indekset under utvikling.

CREATE TABLE IF NOT EXISTS article_reschedule_log (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id VARCHAR NOT NULL,
  old_scheduled_at TIMESTAMP,
  new_scheduled_at TIMESTAMP NOT NULL,
  user_id VARCHAR,
  source TEXT NOT NULL DEFAULT 'reschedule',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS article_reschedule_log_article_idx
  ON article_reschedule_log (article_id, created_at);
