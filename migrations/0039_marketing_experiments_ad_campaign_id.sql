-- Task #2118 — koble marketing_experiments til en konkret ad-kampanje
-- slik at KampanjeDetalj-eksperiment-panelet kan filtrere på kampanjen
-- og create-modalen kan prefille adCampaignId. Nullable for bakover-
-- kompatibilitet med eksperimenter som ikke er kampanje-spesifikke.

ALTER TABLE marketing_experiments
  ADD COLUMN IF NOT EXISTS ad_campaign_id varchar;

CREATE INDEX IF NOT EXISTS mkt_experiments_ad_campaign_idx
  ON marketing_experiments (ad_campaign_id);
