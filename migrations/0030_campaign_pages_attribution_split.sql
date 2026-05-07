-- Task #1544 — Splitt direkte vs indirekte konverteringer pr landings-side.
--
-- `recordCampaignPageConversion` returnerte `source: "direct" | "touchpoint"`
-- etter Task #1543, men vi lagret aldri hvilken andel av konverteringene
-- som kom fra "lekkasje-stien" (LP -> produkt-side -> kjøp). Marketing
-- trenger å se direkte vs indirekte side om side i Segment-rapporten for
-- å vurdere om landings-sider underrapporterer eller om produkt-siden
-- tar æren urettferdig.
--
-- Summen av direct_conversions + indirect_conversions = conversions for
-- alle nye konverteringer. Historiske rader får 0 på begge nye kolonner
-- inntil neste konvertering bumper riktig teller — vi backfiller ikke
-- siden klassifisering krever re-prosessering av `touchpoints`.
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til kolonnene under utvikling.

ALTER TABLE campaign_pages
  ADD COLUMN IF NOT EXISTS direct_conversions INTEGER NOT NULL DEFAULT 0;

ALTER TABLE campaign_pages
  ADD COLUMN IF NOT EXISTS indirect_conversions INTEGER NOT NULL DEFAULT 0;
