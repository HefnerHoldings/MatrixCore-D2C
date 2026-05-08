-- Task #34 — Per-artikkel-overstyring av Bilde-AI 2.0.
--
-- Pilot-redaktører kan slå Bilde-AI 2.0 av/på per artikkel uten å endre
-- den globale `pipeline_settings.use_visual_engine_v2`-bryteren.
--
-- `use_visual_engine_v2_override` semantikk:
--   NULL  = følg global innstilling (default; eksisterende oppførsel)
--   TRUE  = tving motoren PÅ kun for denne artikkelen
--   FALSE = tving motoren AV kun for denne artikkelen
--
-- `visual_engine_v2_variants_override` brukes kun når override = TRUE.
-- NULL = bruk globalt antall varianter; ellers 1-5 (validert i route).
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til kolonnene under utvikling.

ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS use_visual_engine_v2_override BOOLEAN;

ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS visual_engine_v2_variants_override INTEGER;
