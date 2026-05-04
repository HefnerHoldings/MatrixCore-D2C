-- Task #740 — Cross-front bulk-publishing av artikler og kampanjer.
--
-- Lar admin publisere samme artikkel/kampanje til flere fronter
-- samtidig fra Article Hub og Kampanje-Hub. Hver målfront får sin egen
-- rad i `articles` / `ad_campaigns` med per-front overrides for tittel,
-- slug og hovedbilde — koblet tilbake til original-raden via
-- `source_article_id` / `source_campaign_id`. Hvis kilden senere endres,
-- kan editor velge å re-pushe innholdet til kopiene eller la dem leve
-- uavhengig.
--
-- Endringer:
--   articles.front_id            VARCHAR FK -> fronts(id) ON DELETE SET NULL
--                                NULL = global/legacy artikkel.
--   articles.source_article_id   VARCHAR FK -> articles(id) ON DELETE SET NULL
--                                Self-FK; sletting av kilden tar ikke ned
--                                kopiene (de lever videre uavhengig).
--   ad_campaigns.source_campaign_id  Tilsvarende for kampanjer.
--
-- Migrasjonen er idempotent — kjøres trygt på databaser hvor
-- `drizzle-kit push` allerede har lagt til kolonnene under utvikling.

-- ===========================================================
-- articles.front_id + articles.source_article_id
-- ===========================================================

ALTER TABLE articles ADD COLUMN IF NOT EXISTS front_id VARCHAR;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS source_article_id VARCHAR;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'articles'
      AND constraint_name = 'articles_front_id_fronts_id_fk'
  ) THEN
    ALTER TABLE articles
      ADD CONSTRAINT articles_front_id_fronts_id_fk
      FOREIGN KEY (front_id) REFERENCES fronts(id) ON DELETE SET NULL;
  END IF;
END$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'articles'
      AND constraint_name = 'articles_source_article_id_articles_id_fk'
  ) THEN
    ALTER TABLE articles
      ADD CONSTRAINT articles_source_article_id_articles_id_fk
      FOREIGN KEY (source_article_id) REFERENCES articles(id) ON DELETE SET NULL;
  END IF;
END$$;

CREATE INDEX IF NOT EXISTS articles_front_idx ON articles (front_id);
CREATE INDEX IF NOT EXISTS articles_source_article_idx ON articles (source_article_id);

-- ===========================================================
-- ad_campaigns.source_campaign_id (front_id finnes allerede via 0017)
-- ===========================================================

ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS source_campaign_id VARCHAR;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'ad_campaigns'
      AND constraint_name = 'ad_campaigns_source_campaign_id_ad_campaigns_id_fk'
  ) THEN
    ALTER TABLE ad_campaigns
      ADD CONSTRAINT ad_campaigns_source_campaign_id_ad_campaigns_id_fk
      FOREIGN KEY (source_campaign_id) REFERENCES ad_campaigns(id) ON DELETE SET NULL;
  END IF;
END$$;

CREATE INDEX IF NOT EXISTS ad_campaigns_source_campaign_idx
  ON ad_campaigns (source_campaign_id);
