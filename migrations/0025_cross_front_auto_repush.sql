-- Task #1086 — Auto-re-push når kilden oppdateres.
--
-- Legger til opt-in `auto_repush` boolean på `articles` og `ad_campaigns`.
-- Når flagget er satt til true på en kopi-rad (en rad med
-- source_article_id / source_campaign_id IS NOT NULL), vil oppdateringer
-- av kilde-raden automatisk re-pushe innholdsfeltene til denne kopien.
-- Per-front overrides (title/slug/featuredImageUrl for artikler, name for
-- kampanjer) bevares. Default false — opt-in per kopi via UI-toggle i
-- CrossFrontSyncIndicator.
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til kolonnene under utvikling.

ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS auto_repush BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ad_campaigns
  ADD COLUMN IF NOT EXISTS auto_repush BOOLEAN NOT NULL DEFAULT FALSE;
