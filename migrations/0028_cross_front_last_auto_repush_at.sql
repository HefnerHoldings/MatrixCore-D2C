-- Task #1230 — Vis varsel når auto-sync har pushet til kopier.
--
-- Legger til `last_auto_repush_at` (nullable timestamp) på `articles` og
-- `ad_campaigns`. Settes av cross-front-auto-repush-tjenesten på hver
-- kopi som faktisk blir oppdatert. Brukes av CrossFrontSyncIndicator i
-- editor-UI til å vise "Sist auto-synket: ..." per kopi og til å
-- trigge en kort toast når en lagring har forplantet seg.
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til kolonnen under utvikling.

ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS last_auto_repush_at TIMESTAMP;

ALTER TABLE ad_campaigns
  ADD COLUMN IF NOT EXISTS last_auto_repush_at TIMESTAMP;
