-- Task #1651 — La admin sette antall frames per 360°-spinn i bilde-galleriet.
--
-- Storefront-kontrakten (`shared/contracts/storefront-v1.ts`) støtter
-- `frameCount` på `productGalleryImage` for spin360-rigger. Tidligere ble
-- antall frames utledet fra sprite-dimensjonene (kvadratiske frames antas)
-- som er feil for ikke-kvadratiske rigger. Vi legger nå til en kolonne
-- `media_frame_count` på `product_images` slik at admin kan overstyre
-- antallet eksplisitt.
--
-- NULL = "utled fra bildet" (klientens fall-back, dagens oppførsel).
-- 0 normaliseres til NULL i route-laget før insert/update.
-- 1..360 lagres som overstyring og propageres via storefront-V1-galleriet.
--
-- Kolonnen er valgfri og brukes kun når media_kind = 'spin360'; for
-- image/video ignoreres feltet i applikasjonslaget. Ingen backfill nødvendig
-- — eksisterende rader blir NULL og fortsetter å oppføre seg som før.
--
-- Idempotent for å trygt kunne kjøres etter at `db:push` allerede har
-- lagt til kolonnen i utviklings-DB-en.

ALTER TABLE "product_images"
  ADD COLUMN IF NOT EXISTS "media_frame_count" integer;
