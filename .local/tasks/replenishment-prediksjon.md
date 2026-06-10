# Replenishment-prediksjon med ferdig handlekurv-lenke

## What & Why
Vi har allerede `reorder-pattern-detector` som finner faste gjenkjøps-mønstre og sender ut engangs-invitasjoner via `reorder-service`. Det treffer kun pluss/minus 3 dager rundt selve forbruks-datoen. Vi vil bli **proaktive**: varsle kunden ~7 dager FØR antatt tomt-dato med en ferdig handlekurv-lenke, slik at de kan re-bestille før de går tom og før de søker hos en konkurrent. Bransje-data tilsier 8–15 % løft i gjenkjøps-rate.

## Done looks like
- Ikke-teknisk admin ser en ny side **"Tomt-snart-prognose"** i Nettbutikk-hubben med kunder gruppert etter dager til antatt tomt (0–7 / 8–14 / 15–30) og kan se prognose, sist-bestilt-dato og hvilket varsel som er sendt.
- Kunder med faste mønstre får e-post (og SMS dersom marketing-consent finnes) ~7 dager før antatt tomt-dato med en lenke som åpner storefront med produktet allerede i handlekurven.
- Lenken er en signert engangs-token; klikk legger produktet i kurven og redirecter til `/kasse` med riktig antall.
- Throttling: maks ett proaktivt varsel per (kunde, produkt) per syklus; hopper over hvis det allerede finnes en aktiv `reorder_invitations`-rad eller hvis kunden har bestilt produktet siste 7 dager.
- Funksjonen er gated bak en ny feature-toggle `replenishment_prediction` (default off) og kan slås på per front via Funksjoner-siden.

## Out of scope
- ML-basert prognose; vi bruker median-intervall fra eksisterende detektor.
- Push-varsler eller in-app-popup; bare e-post/SMS i denne runden.
- Auto-bestilling uten kunde-bekreftelse.

## Steps
1. **Utvid pattern-detektor** med `predictedRunoutDate` og en `proactiveWindowDays`-variant som returnerer kandidater 5–10 dager før forventet tomt.
2. **Ny tabell `replenishment_predictions`** (frontId, customerId, productId, predictedRunoutAt, notifiedAt, prefillToken, status). Idempotens via app-styrt cooldown over `notifiedAt`.
3. **Prefill-token** signert med HMAC (samme mønster som `referral-token.ts`) og verifiseringsendepunkt som returnerer prefilled cart-payload (produkt, antall basert på sist ordre, evt. siste leveringsadresse).
4. **Storefront-rute** `/forhandsfyll/:token` som validerer tokenet, fyller localStorage-kurven via `addProductToCart` og redirecter til `/kasse`.
5. **Daglig scheduler-jobb** kjører detektoren med proaktivt vindu, sender e-post (Resend-mal "Snart tom") og evt. SMS via eksisterende dispatcher med consent-sjekk.
6. **Admin-side** `/admin/nettbutikk/tomt-snart` som lister prognoser med filter på vindu, søk på kunde/produkt, og knapper for "Send nå" / "Hopp over denne syklusen".
7. **Feature-toggle** registrert i `STOREFRONT_FEATURE_CATALOG` og `ADMIN_PAGE_CATALOG`; gating på både scheduler og admin-side.
8. **Tester:** unit på prediksjons-vinduet, integrasjonstest på prefill-token-flyten (gyldig/utløpt/brukt), integrasjonstest på admin-CRUD med front-isolasjon, smoke som verifiserer at scheduler hopper over duplikat-kandidater.

## Relevant files
- `server/services/reorder-pattern-detector.ts`
- `server/services/reorder-service.ts`
- `server/services/referral-token.ts`
- `server/scheduler/index.ts`
- `server/services/email/dispatcher.ts`
- `server/services/sms/dispatcher.ts`
- `shared/schema/admin-modules.ts`
- `shared/feature-catalogs/admin-pages.ts`
- `shared/schema/fronts.ts`
- `artifacts/storefront-template/src/lib/cart.ts`
- `artifacts/storefront-template/src/pages/Checkout.tsx`
