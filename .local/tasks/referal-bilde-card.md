# In-app referal-deling med bilde-kort

## Mål
Når en kunde fullfører en ordre, generer et personlig delbart bilde-kort med kundens fornavn, referal-koden, og 100 kr verdi til venn. Vis dette på Takk-siden + i kunde-portalen, med dele-knapper for SMS, WhatsApp, e-post, Instagram-story.

## Hvorfor
Vi har allerede `referral-service` + kreditt-ledger fra #748. Det som mangler er en visuell krok som gjør delingen enkel. Bilde-kort fungerer betydelig bedre enn ren tekst-link på sosiale flater.

## Schema
- Ingen ny tabell. Bygger på eksisterende `referrals`-tabell og `customer_credits`.
- Bilde-kort genereres on-demand og caches i object storage med `referral_card_<code>.png` som key.

## API
- `GET /api/storefront/v1/referral/card/:code.png` — returnerer PNG (cache-buster ?v=updatedAt).
- `GET /api/storefront/v1/referral/share-payload?code=xxx` — returnerer `{ url, title, body, imageUrl }` for native share-API.

## Bilde-generering
- Server-side med `@napi-rs/canvas` eller `satori` (lett, ingen ekstra system-deps).
- Mal lastes fra admin-konfig (header-bilde, font-farge, logo) per front.
- Brand-default i kode hvis admin-mal mangler.

## Klient
- Ny komponent `ReferralShareCard.tsx`:
  - Viser bilde-kortet.
  - Knapper for: native share (mobil), kopier link, åpne i e-post-klient, åpne i WhatsApp.
  - Vises på Takk-siden under bekreftelsen, og i Portal under "Inviter en venn".
- Mockup-sandbox-preview-rute: `/preview/blocks/referral-share-card`.

## Acceptance
- Bilde-generering fungerer for alle fronter.
- Caching (304 Not Modified) basert på etag.
- ReferralShareCard rendrer på Takk + Portal.
- Native share-API brukes på mobil; fallback-knapper på desktop.
- 6+ tester (bilde-generering, caching, share-payload-format, ulike fronter).
- Mockup-sandbox-preview rendrer placeholder-variant.

## Out of scope
- A/B-test av kort-design (eget arbeid, krever experimentation-platform).
- Animerte / video-kort for Instagram Reels (eget arbeid).

## Filer som røres
- `server/services/referral-card-renderer.ts` (NY)
- `server/routes/storefront-v1.ts` (card-endepunkter)
- `shared/contracts/storefront-v1.ts` (Zod-skjema)
- `artifacts/storefront-template/src/components/ReferralShareCard.tsx` (NY)
- `artifacts/storefront-template/src/components/blocks/ReferralKortBlokk.tsx` (NY placeholder)
- `artifacts/storefront-template/src/pages/Takk.tsx` (legg inn kortet)
- `artifacts/storefront-template/src/pages/Portal.tsx` (legg inn kortet)
- `artifacts/mockup-sandbox/src/preview/blocks/referral-share-card.tsx` (NY)
