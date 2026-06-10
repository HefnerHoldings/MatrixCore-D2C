# Multi-tenant partner-portal

## What & Why
I dag bor partner-portalen i `artifacts/portal-vita-pura-ads/` som en egen Vite-app hardkodet for én partner. Hver ny partner krever en ny kopi, en ny build og en ny deploy — det skalerer ikke. Server-API-et `/api/partner/*` og `/api/portal/*` er allerede tenant-aware (henter alt ut fra innlogget partner-id), så det er kun front-appen som må generaliseres.

## Done looks like
- En generisk `artifacts/portal/` (eller omdøpt eksisterende mappe) leser front-id fra subdomene, sti-prefiks eller URL-parameter ved oppstart.
- Appen henter merke, farger og logo fra `/api/storefront/v1/theme` ved første render — ingen hardkodet Vita-Pura-styling igjen.
- Login-skjermen, navigasjon og alle seksjoner (Oversikt, Kampanjer, AI-analyse, Rapporter osv.) er identiske for alle partnere; kun data og merke endres.
- En kort `README.md` i artifact-mappen forklarer hvordan en ny partner får tilgang: opprett portal-bruker i admin, sett subdomene/URL i front-konfig, ferdig — uten ny build.
- Eksisterende Vita-Pura-konfigurasjon migreres som default tenant slik at den fortsatt virker.

## Out of scope
- Auto-provisjonering av subdomene + DNS — admin setter URL-en manuelt.
- Endringer i partner-API-et eller `/api/portal/*` — kun front-appen.
- Kundeservice-/innboks-funksjoner i portalen.

## Steps
1. Generaliser front-app: fjern hardkodede merke-konstanter og les tenant fra URL.
2. Hent og cache tema fra `/api/storefront/v1/theme` ved første mount; bruk det som CSS-variable for hele appen.
3. Oppdater login-flyt og sesjonshåndtering så cookie-en fungerer på tvers av subdomener uten kollisjon.
4. Migrer eksisterende Vita-Pura som default tenant for bakoverkompatibilitet.
5. Skriv ny README som forklarer onboarding-stegene for en ny partner.

## Relevant files
- `artifacts/portal-vita-pura-ads/src/main.tsx`
- `artifacts/portal-vita-pura-ads/src/PartnerPortal.tsx`
- `artifacts/portal-vita-pura-ads/src/App.tsx`
- `artifacts/portal-vita-pura-ads/src/sections/`
- `server/routes/storefront-v1.ts:438-460`
- `server/routes/partner.ts:1-110`
- `server/routes/portal.ts:1-100`
