# Skille front fra admin-plattform: kontrakt, mal og toggling

## What & Why
I dag bor storefront-sidene (hjem, kategori, produkt, checkout, landings, kunde-portal, partner-portal) i samme Vite-app og deler samme Express-server som admin. Det gjør det praktisk talt umulig å spinne opp en ny butikk-front (f.eks. Ditt Selskap, Nova Dea, OptiSleep eller en helt ny kunde) uten å forstå hele admin-koden, og det er ingen tydelig kontrakt mellom de to lagene. Målet er at admin-plattformen blir en gjenbrukbar "kjerne" (på samme måte som WordPress-kjernen er gjenbrukbar) og at hver ny front blir et lite, enkelt prosjekt som kobler seg på via en stabil og dokumentert kontrakt. All admin-funksjonalitet ligger klar i bakgrunnen og kan skrus av eller på per front, slik at man velger hva den nye butikken faktisk skal bruke.

## Done looks like
- Det finnes ett tydelig dokumentert kontrakt-lag `/api/storefront/v1/*` som er den eneste måten en front snakker med admin-plattformen på (produkter, priser, checkout, kunde-data, anmeldelser, landings-innhold, tracking, samtykker)
- Kontrakten er publisert som en TypeScript-pakke `@matrixcore/storefront-sdk` (intern, men versjonert) som nye fronter installerer og bruker som et SDK
- Alle eksisterende public-API-endepunkter er flyttet inn i denne kontrakten eller alias-ert med en deprecation-melding i loggen
- Storefront-koden ligger i sin egen mappe (`artifacts/storefront-royal-tan/`) og admin-koden ligger i sin egen (`artifacts/admin/` eller fortsatt `client/src/pages/admin/` med klart skille fra public)
- Det finnes en mal `artifacts/storefront-template/` med minimum sider for en ny butikk (hjem, produkt-detalj, kategori, checkout, takk, kunde-portal-skall, vilkår), nøytral styling som leser tema fra admin, og en README med 5-stegs oppsett
- Ny side i admin "Funksjoner per front" lar admin krysse av hvilke admin-funksjoner som er aktive for hver front: abonnementer, lojalitet, anmeldelser, kunde-portal, partner-portal, refusjoner-selvbetjening, AI-anbefalinger, exit-intent-chat, csat, retur-portal — kontrakt-API-et returnerer 404 (ikke 500) for funksjoner som er av
- Et arkitektur-dokument forklarer skille, kontrakten, hvordan koble på ny front, og hvordan toggle features
- Demo: en helt tom front (`storefront-demo-merke`) er provisjonert via malen, peker mot eksisterende admin, og fungerer end-to-end (kan vises produkter, ta imot bestilling, sende kvittering) uten at noen admin-kode er endret
- Eksisterende Ditt Produkt-front fortsetter å fungere identisk etter migrasjonen

## Out of scope
- Hvit-merket admin-domene (admin.kunde.no) — dekkes i front-provisjonering-bolken
- Ekte multi-tenant-isolering på databasenivå (alle fronter deler fortsatt én database, men kontrakten skjuler det)
- Mobile native-app (React Native/Expo) som front — kan komme som artifact senere
- Markedsplass for tredjeparts-fronter — ikke relevant nå

## Steps
1. **Audit av nåværende kobling** — Kartlegg hvert sted en public-side leser fra backend. Skill mellom: (a) ren visnings-data (produkt, kategori), (b) bestilling-API (checkout, ordre), (c) kunde-data (portal, samtykke), (d) tracking/analytics, (e) marketing-pixler. Skriv ned funn i et arkitektur-notat.
2. **Definer storefront-kontrakt** — Beskriv hver kontrakt-rute (verb, sti, request-skjema, respons-skjema, status-koder, idempotens) i én sentral fil med Zod-skjemaer som genererer TypeScript-typer. Versjons-namespace `v1`.
3. **Refaktorering av server-routes** — Flytt eller alias-ér alle eksisterende public-endepunkter inn i `/api/storefront/v1/*`. Behold gamle stier som tynne forwarding-stubs som logger en deprecation-advarsel.
4. **SDK-pakke** — Pakk kontrakt-typene + en tynn fetch-klient som `@matrixcore/storefront-sdk` (intern monorepo-pakke). Pakken har en `createStorefrontClient({ baseUrl, frontSlug, apiKey })`-fabrikk.
5. **Storefront-mappestruktur** — Flytt alle public-sider fra `client/src/pages/*` (utenom admin/) til `artifacts/storefront-royal-tan/` med egen Vite-config. Eksisterende admin blir værende. Vite/build-skript bygger begge artifactene.
6. **Mal-katalog** — Opprett `artifacts/storefront-template/` med skeleton: hjem, produkt-detalj, kategori, checkout, takk, kunde-portal-skall, vilkår, README og .env-eksempel. Bruker SDK-pakken og leser tema fra admin.
7. **Funksjoner-per-front-toggling** — Ny tabell `front_feature_flags` (front_id, feature_key, is_enabled). Storefront-API-middleware sjekker flagget før den serverer en feature; av-feature returnerer 404 med tydelig melding. Admin-side for å krysse av/på.
8. **Arkitektur-dokument** — `docs/architecture/14-front-vs-admin.md` med (a) ansvarsfordeling, (b) kontrakt-oversikt, (c) hvordan starte en ny front fra malen i 5 steg, (d) hvordan skru funksjoner av/på, (e) testing-strategi.
9. **Demo-front** — Opprett `storefront-demo-merke` fra malen, registrer i fronts-tabellen, bekreft at den kan vise produkter, ta en test-bestilling, og at toggling skrur av/på funksjoner uten kode-endring.
10. **Tester** — Dekk: kontrakt-typene roundtrip Zod-validering, deprecation-stubs returnerer korrekt, feature-flag-middleware (av/på), demo-front end-to-end-røyk-test.

## Relevant files
- `client/src/App.tsx`
- `client/src/pages/home.tsx`
- `client/src/pages/landing/`
- `client/src/pages/customer-facade/`
- `client/src/pages/min-side/`
- `client/src/pages/partner/`
- `client/src/pages/portal/`
- `client/src/pages/bestill.tsx`
- `client/src/pages/category.tsx`
- `client/src/pages/article.tsx`
- `vite.config.ts`
- `server/routes.ts`
- `server/routes/`
- `server/services/front-resolver.ts`
- `server/middleware/front.ts`
- `shared/schema/fronts.ts`
- `artifacts/mockup-sandbox/`
- `docs/architecture/00-overview.md`
- `docs/architecture/01-multi-front.md`
- `docs/architecture/04-front-resolver.md`
