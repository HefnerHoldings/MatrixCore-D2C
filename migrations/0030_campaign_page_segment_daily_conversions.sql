-- Task #1540 — Logg konverteringer pr dag pr segment, ikke bare visninger.
--
-- `campaign_page_segment_views_daily` lagrer daglige views pr (page, segment)
-- (Task #1535). For å kunne tegne CVR-trend pr segment — og oppdage at en
-- variant slutter å konvertere selv om trafikken holder seg — legger vi til
-- en parallell `conversions`-teller på samme rad. `recordCampaignPageConversion`
-- (server/services/campaign-page-conversion-service.ts) bumper denne via
-- INSERT ... ON CONFLICT samtidig som den oppdaterer
-- `campaign_pages.conversions_by_segment`.
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til kolonnen under utvikling. NOT NULL er trygt fordi default er
-- 0 og kolonnen er ny — eksisterende rader får 0 automatisk.

ALTER TABLE campaign_page_segment_views_daily
  ADD COLUMN IF NOT EXISTS conversions INTEGER NOT NULL DEFAULT 0;
