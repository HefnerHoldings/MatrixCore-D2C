# AR-lett: før-etter-overlay for fargevalg på Ditt Produkt

## Mål
Lett "før og etter"-funksjon der kunden laster opp eller tar et bilde, velger en Ditt Produkt-fargenyanse, og ser et generert resultat-bilde. Senker uskerheten ved kjøp og er en differensiator mot konkurrenter.

## Hvorfor
Bransjedata viser 90%+ av forbrukere åpne for AR; 43% forventer det i kosmetikk. Ditt Produkt er nettopp det produkt-segmentet hvor "hvilken passer meg?" stopper folk fra å kjøpe. Vi trenger ikke full 3D — generativ AI-overlay holder.

## Flyt
1. På produktsiden (`Product.tsx`) ny knapp "Se på meg" under fargevalg (gated på ny feature `try_on`).
2. Klikk åpner modal:
   - Last opp bilde (eller ta bilde via getUserMedia).
   - Velg ønsket nyanse (forhånds-valgt fra produktet).
   - "Generer".
3. Server kaller OpenAI image-edit-endpoint med strukturert prompt og produktets fargehex.
4. Returnerer generert bilde + lagrer som signed temporary URL i object storage.
5. Modal viser før/etter side-om-side med slider.
6. "Legg til kurv"-knapp under.

## Schema
- Ny tabell `try_on_sessions`:
  - `id`, `frontId`, `customerId` (nullable), `productId`, `inputImageKey`, `outputImageKey`, `colorHex`, `status` (`pending|ready|failed`), `createdAt`, `expiresAt` (24t).
- Bilder lagres i private object storage; serveres via signed URL.

## API
- `POST /api/storefront/v1/try-on/session` — last opp bilde + farge, returnerer session-id.
- `GET /api/storefront/v1/try-on/session/:id` — poll for resultat.

## Begrensninger og sikkerhet
- Kun 3 sesjoner per IP per time (rate-limit).
- Maks 5 MB input-bilde, kun JPEG/PNG.
- Auto-slett bilder etter 24t (cron-jobb).
- Ansikts-deteksjon med rate-limited fallback hvis bilde ikke er gyldig.
- GDPR: tydelig samtykke-tekst om at bilde brukes til generering og slettes.
- Feature-flagget `try_on` i `STOREFRONT_FEATURE_CATALOG`, default `off`.

## Klient
- Ny komponent `TryOnModal.tsx` i `artifacts/storefront-template/src/components/`.
- Knapp "Se på meg" i `Product.tsx` (gated på capability).
- Placeholder-variant i mockup-sandbox: viser stiplet ramme + "Try-on slot".

## Acceptance
- `try_on_sessions`-tabell + endepunkter + GDPR-samtykke.
- TryOnModal fungerer end-to-end mot OpenAI image-edit.
- Auto-slett-cron kjører.
- Rate-limit fungerer.
- 8+ server-tester (rate-limit, GDPR-samtykke, expire, image-validation, signed URL).
- Klient-test som mocker SDK.

## Out of scope
- Native iOS/Android AR (Tier 3, krever app).
- Flere produktkategorier (kun Ditt Produkt-nyanser i v1).
- Sanntids-video-overlay (kun stillbilde).

## Filer som røres
- `shared/schema/admin-modules.ts` (try_on_sessions)
- `server/services/try-on-service.ts` (NY)
- `server/routes/storefront-v1.ts` (try-on-endepunkter)
- `shared/contracts/storefront-v1.ts` (Zod-skjema)
- `shared/schema/fronts.ts` (legg til try_on i STOREFRONT_FEATURE_CATALOG)
- `artifacts/storefront-template/src/components/TryOnModal.tsx` (NY)
- `artifacts/storefront-template/src/pages/Product.tsx` (knapp)
- `artifacts/storefront-template/src/components/blocks/TryOnBlokk.tsx` (NY placeholder for mockup-sandbox)
