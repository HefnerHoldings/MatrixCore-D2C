-- Task #1492 — La editor pause auto-sync midlertidig per kilde.
--
-- Legger til `auto_repush_paused` (boolean, default false) på `articles` og
-- `ad_campaigns`. Settes på kilde-raden av editor via knapp i
-- CrossFrontSyncIndicator når en større omskrivning er underveis. Mens true
-- hopper `autoRepushArticle`/`autoRepushCampaign` over alle pushes for
-- denne kilden, uavhengig av per-kopi `auto_repush`-flagg.
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til kolonnen under utvikling.

ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS auto_repush_paused BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ad_campaigns
  ADD COLUMN IF NOT EXISTS auto_repush_paused BOOLEAN NOT NULL DEFAULT FALSE;
