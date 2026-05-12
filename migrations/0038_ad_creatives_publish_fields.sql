-- Task #2113 — Utgående publisering av interne kreativer til Meta/Google.
-- Lagrer ekstern annonse-ID, plattform, kampanje, publiseringstidspunkt
-- og status så read-side-sync (`processAdSync` → `matchExternalAds`) kan
-- matche spend tilbake. Idempotent (IF NOT EXISTS) så både `db:push` og
-- direkte migrasjon kan kjøres trygt.
ALTER TABLE "ad_creatives"
  ADD COLUMN IF NOT EXISTS "external_platform" text,
  ADD COLUMN IF NOT EXISTS "external_ad_id" text,
  ADD COLUMN IF NOT EXISTS "external_campaign_id" text,
  ADD COLUMN IF NOT EXISTS "published_at" timestamp,
  ADD COLUMN IF NOT EXISTS "published_by" text,
  ADD COLUMN IF NOT EXISTS "publish_status" text,
  ADD COLUMN IF NOT EXISTS "publish_error" text;

CREATE INDEX IF NOT EXISTS "ad_creatives_external_idx"
  ON "ad_creatives" ("external_platform", "external_ad_id");
