# Checkout-polish: E.164 og lønnsomhets-fallback

## What & Why
To små men irriterende prod-hull funnet i analysen:
- `server/checkout/normalize.ts` har en TODO om E.164 telefon-
  normalisering. Resultatet: SMS-verifisering kan slå ut og lagre
  telefon-numre i blandet format.
- Lønnsomhets-rapporten krever innkjøpspris på SKU, men feiler stille
  eller viser feil margin når den mangler. Skal vise "Mangler
  innkjøpspris" med en lenke for å fikse, ikke late som om margin er 0.

## Done looks like
- Alle telefon-numre som lagres via checkout er på E.164 (`+47…`,
  `+46…`, …). Eksisterende rader røres ikke.
- Lønnsomhets-rapport-siden viser en eksplisitt advarsel pr. ordrelinje
  hvor innkjøpspris mangler, med snarvei til PIM for å fylle inn.
  Ingen falsk 100% margin.

## Out of scope
- Backfill-jobb for gamle telefon-numre.
- Endring av selve lønnsomhets-modellen.

## Steps
1. **E.164-normalisering** — Bruk libphonenumber eller intern helper
   til å konvertere til E.164 før lagring; reject ugyldige med tydelig
   feilmelding i checkout.
2. **Lønnsomhet-mangler-flagg** — La rapport-tjenesten returnere
   `missingCostPrice: true` pr. linje når sku mangler; UI viser tydelig
   advarselsstripe i stedet for falskt tall.

## Relevant files
- `server/checkout/normalize.ts`
- `client/src/pages/admin/_shell/nettbutikk/LonnsomhetRapport.tsx`
- `server/services/profit-engine/`
