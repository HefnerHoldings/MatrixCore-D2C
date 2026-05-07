-- Task #1585 — Splitt direkte vs indirekte konverteringer pr (side × segment).
--
-- Etter Task #1544 har `campaign_pages.direct_conversions` /
-- `indirect_conversions` totaler pr side, og Segment-rapport-kortet
-- viser splitten aggregert. Men vi vet ikke hvordan splitten ser ut
-- pr segment — om f.eks. abonnenter konverterer mest via indirekte
-- attribusjon (besøker LP, går til produkt-side, kjøper) mens
-- anonyme er mer "rene LP-kjøp". Det signalet er nyttig for å
-- vurdere om varianter for returnerende/abonnenter faktisk bidrar,
-- eller om de bare høster trafikk fra produkt-siden.
--
-- Strukturen pr segment speiler totalkolonnene:
--   { anonymous: { direct: n, indirect: n }, returning: {...}, subscriber: {...} }
-- Summen av direct + indirect pr segment = `conversions_by_segment`-verdien.
--
-- Idempotent: trygg å kjøre på databaser hvor `drizzle-kit push` allerede
-- har lagt til kolonnen under utvikling.

ALTER TABLE campaign_pages
  ADD COLUMN IF NOT EXISTS conversions_by_segment_attribution JSONB NOT NULL DEFAULT '{}'::jsonb;
