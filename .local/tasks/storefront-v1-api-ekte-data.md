# Storefront V1 API: erstatt stubs med ekte data

## What & Why
Flere endepunkter i `server/routes/storefront-v1.ts` returnerer "V1-stub" med tomme lister eller hardkodede ID-er. Dette er den faktiske dataflyten ut til Ditt Produkt-fronten — uten ekte data viser fronten samme tomme tall som admin-en. Bør prioriteres før mer dashboard-arbeid for å sikre at Norsk Ditt Produkt kan lansere med ekte produkt- og kategori-data.

## Done looks like
- Alle handlere i storefront-v1 som i dag returnerer stub leverer ekte data fra storage-laget (produkter, kategorier, navigasjon, hero-blokker, etc.).
- Tester dekker hver erstattet handler med både tomt og populert datasett.
- Ditt Produkt-fronten (eller mockup-sandbox-ekvivalent) viser ekte data fra admin-en.
- Alle eksisterende V1-kontrakter (URL-form, response-shape) er bevart — kun innmaten endres.

## Out of scope
- Nye V1-endepunkter eller -felter (kun erstatte stubs i eksisterende endepunkter).
- V2 API-design.
- Frontside-endringer utover å verifisere at data vises.

## Steps
1. **Kartlegg stubs** — List alle handlere i storefront-v1.ts som returnerer hardkodet/tomt data; rangér etter kritikalitet for Ditt Produkt-lansering.
2. **Erstatt én og én** — Implementér ekte storage-spørringer per handler, med tester før/etter.
3. **Kontrakttester** — Sikre at response-shape er identisk med stubben slik at frontside-koden ikke knekker.
4. **End-to-end-validering** — Last fronten mot ekte admin-data og verifiser visning.

## Relevant files
- `server/routes/storefront-v1.ts`
- `server/storage.ts`
- `shared/schema/`
- `artifacts/storefront-template/`
