-- Task #664 — Marker pipeline-versjon-bytter som linjer i tidsserien.
--
-- Ny historikk-tabell `pipeline_settings_changes` som logger hver endring
-- av et sporet felt i `pipeline_settings`. Brukes som datakilde for de
-- vertikale markørlinjene i kvalitets-dashboardets tidsserie, slik at
-- redaksjonen kan korrelere regresjoner i novelty-fordelingen med en
-- konkret konfig-endring (f.eks. terskler eller modellnavn).
--
-- `summary` er en kort, lesbar oppsummering ("promptNoveltyThreshold:
-- 0.85 → 0.90") som vises i tooltip på markøren. `changed_fields` er
-- en jsonb-diff { feltnavn: { from, to } } for full drill-down.
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push`
-- allerede har lagt til tabellen under utvikling.

CREATE TABLE IF NOT EXISTS "pipeline_settings_changes" (
  "id"             VARCHAR     PRIMARY KEY DEFAULT gen_random_uuid(),
  "changed_at"     TIMESTAMP   NOT NULL    DEFAULT NOW(),
  "summary"        TEXT        NOT NULL,
  "changed_fields" JSONB       NOT NULL    DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS "pipeline_settings_changes_changed_at_idx"
  ON "pipeline_settings_changes" ("changed_at");
