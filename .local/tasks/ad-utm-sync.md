# Annonse-UTM synk og historisk ordrematching

## What & Why

Kampanjeoversikten i MatrixCORE viser "–" for alle konverteringer og omsetning, selv om det finnes reelle salg i systemet med UTM-parametere. Det er fordi den eksisterende sync-logikken (`POST /api/admin/ads/sync-performance`) aldri trigges automatisk fra UI — det finnes ingen knapp, og det er heller ingen periodicsk jobb som kaller den.

I tillegg gjøres matchingen kun på eksakt `utmContent`-felt. Varianter laget fra lim-inn-skjemaet i Annonsestudio bruker kortere verdier (f.eks. `start`, `lab`) fra lenkene, men historiske ordre kan ha andre UTM-kombinasjoner. En fallback som matcher på `utmId` i tillegg øker treffprosenten.

## Done looks like

- En "Synk salgsdata"-knapp finnes i kampanjeoversikten (øverst til høyre, ved siden av "Ny kampanje"-knappen)
- Knappen kaller sync-endepunktet og viser "Synkroniserer…" → "Ferdig – X kampanjer oppdatert" som tilbakemelding
- Sync-logikken matcher ordrer mot varianter på **enten** `utmContent` eller `utmId` (OR-logikk, prioriterer utmContent-match)
- En "Siste synkronisert: kl. HH:MM"-status vises diskret under KPI-kortene etter en vellykket synk
- Sync-logikken kjøres også automatisk én gang ved oppstart av admin-dashboardet (silent, ingen spinner)

## Out of scope

- Automatisk periodisk bakgrunnssynk (for ikke å øke serverbelastning unødvendig)
- Visning av hvilke ordre-UTMer som _ikke_ ble matchet
- Google Ads / Meta Ads datasynd (eksisterer allerede som separat scheduler-jobb)

## Tasks

1. **Utvid sync-matching i backend** — Oppdater `POST /api/admin/ads/sync-performance` i `server/routes/ads.ts` til å matche ordrer på `utmContent` ELLER `utmId`, unngå dobbeltelling ved overlappende treff. Returner oppsummering `{ synced: number, totalConversions: number, totalRevenue: number }` i responsen.

2. **Synk-knapp i kampanjeoversikten** — Legg til en "Synk salgsdata"-knapp i `AdCreativeStudioTab.tsx` (oversikt-visning, ved siden av "Ny kampanje") med loading-state og bekreftelsestekst. Vis "Siste synkronisert: kl. HH:MM"-status under KPI-kortene etter vellykket synk. Kall sync-endepunktet automatisk (uten spinner) én gang ved første lasting av oversikten.

## Relevant files

- `server/routes/ads.ts:474-520` (sync-performance endepunkt)
- `client/src/components/admin/AdCreativeStudioTab.tsx:1367-1600` (oversikt-komponent med KPI-kort og ny kampanje-knapp)
