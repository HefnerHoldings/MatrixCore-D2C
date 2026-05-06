-- Task #1231 — La auto-sync hoppe over kopier som er manuelt redigert siden forrige push.
--
-- Legger til `last_auto_repushed_at` på `articles` og `ad_campaigns` slik at
-- auto-repush kan sammenligne mot `updated_at` og hoppe over kopier som har
-- divergert lokalt. NULL = kopien er aldri pushet etter opprettelse, og
-- auto-repush kan trygt skrive (ingen lokale endringer å beskytte).
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til kolonnene under utvikling.

ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS last_auto_repushed_at TIMESTAMP;

ALTER TABLE ad_campaigns
  ADD COLUMN IF NOT EXISTS last_auto_repushed_at TIMESTAMP;

-- Backfill: eksisterende kopier (rader med source_*_id) får baseline =
-- created_at slik at auto-repush har et gyldig sammenligningspunkt mot
-- updated_at. Originaler (source_*_id IS NULL) får NULL — de er ikke
-- kopier og treffes aldri av auto-repush-logikken.
UPDATE articles
   SET last_auto_repushed_at = created_at
 WHERE source_article_id IS NOT NULL
   AND last_auto_repushed_at IS NULL;

UPDATE ad_campaigns
   SET last_auto_repushed_at = created_at
 WHERE source_campaign_id IS NOT NULL
   AND last_auto_repushed_at IS NULL;
