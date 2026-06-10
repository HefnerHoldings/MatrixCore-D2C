# Forhåndsutfylt re-bestilling fra e-post / SMS

## Mål
"Det er 28 dager siden du kjøpte X — trykk her for å bestille igjen med ett klikk." Lenken inneholder en signert nonce som forhåndsfyller hele kassen (produkt, leveringsadresse, betalingsmetode hvis kunden har valgt å lagre den).

## Hvorfor
For engangskjøps-kunder som ikke vil ha abo, men som har et tydelig mønster (28-dagers Ditt Produkt, 60-dagers tilskudd osv.). Senker friksjonen fra "tenke på det" til "én knapp".

## Trigger
- Ny scheduler-jobb `generateReorderInvitations` (1x daglig):
  - Spør orders + customers etter mønster: ≥2 ordre på samme produkt med konsistent intervall (median ± 20%).
  - Genererer signert nonce + link med 7 dagers gyldighet.
  - Kjøre via eksisterende e-post + SMS-system med ny mal `reorder_invitation`.
  - Idempotent på (customerId, productId, intervalDays) per kalenderperiode.

## Schema
- Ny tabell `reorder_invitations`:
  - `id`, `customerId`, `productId`, `nonce` (unique), `expiresAt`, `usedAt`, `intervalDays`, `createdAt`.

## API
- `GET /api/storefront/v1/reorder/:nonce` — slå opp og returner forhåndsutfylt cart-payload (signert).
- `POST /api/storefront/v1/reorder/:nonce/confirm` — opprett ordre via eksisterende checkout-pipeline.

## Klient
- Ny side `Rebestill.tsx` i storefront-template:
  - Henter cart-payload fra nonce.
  - Viser "Bestill X til [adresse], betal med [metode]" med små redigeringsknapper.
  - Én "Bekreft og send"-knapp.
- Hvis nonce er brukt eller utgått: vis informativ feilmelding + lenke til vanlig produktside.

## Sikkerhet
- Nonce-er er random 32 bytes, lagres hashet (SHA-256) i DB.
- Lookup gjøres med konstant-tid-sammenligning.
- Brukes-én-gang (atomisk UPDATE WHERE used_at IS NULL).
- E-post-sending er throttlet per kunde (maks 1 reorder-invitasjon per produkt per 14 dager).

## Acceptance
- `reorder_invitations` + scheduler + e-post + SMS-mal.
- Storefront-side fungerer end-to-end.
- 8+ tester (signering, expiry, brukt-én-gang, throttle, mønster-deteksjon).

## Out of scope
- Auto-konvertering til abo (eget arbeid).
- AI-anbefaling av komplementære produkter ved re-bestilling (eget arbeid).

## Filer som røres
- `shared/schema/admin-modules.ts` (reorder_invitations)
- `server/services/reorder-service.ts` (NY)
- `server/services/reorder-pattern-detector.ts` (NY)
- `server/routes/storefront-v1.ts` (reorder-endepunkter)
- `server/scheduler/index.ts` (registrer daglig jobb)
- `shared/contracts/storefront-v1.ts` (Zod-skjema)
- `shared/email-templates/reorder_invitation.{html,txt}` (NY)
- `artifacts/storefront-template/src/pages/Rebestill.tsx` (NY)
