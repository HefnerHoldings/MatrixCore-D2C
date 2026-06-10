# SS-5: Dashboard-redesign + Autopilot-loop for no-results

## What & Why
Når SS-3 og SS-4 leverer synonym-vedlikehold og en rik event-modell med attribusjon, må admin-dashbordet redesignes for å bruke det. I dag er Sokeanalyse.tsx en flat liste med 30-dagers vindu; vi trenger faner, periode-sammenligning, funnel, frustrasjons-signaler, CSV-eksport og en automatisk loop som forvandler hot no-results til Autopilot-tasks.

## Done looks like
- `/admin/nettbutikk/sokeanalyse` har faner: Oversikt, Topp-spørringer, No-results, Frustrasjon, Konvertering, Synonymer & Redirects (fra SS-3), Trender.
- Oversikt viser KPI-kort med delta vs. forrige periode + sparkline + tidsserie.
- Funnel-kort viser søk → klikk → produktside → kjøp med dropoff-prosent og inntekts-attribusjon (fra SS-4).
- Frustrasjons-fane lister queries med `refined > 2` eller høy abandon-rate, med posisjons-bias-varmekart for klikk pr. posisjon.
- Fri date-picker og multi-front-velger fungerer på alle faner.
- CSV-eksport pr. fane.
- Nightly cron lager Autopilot-task for no-results-queries med volum > terskel siste 7 dg, dedupet pr. uke. Admin kan slå av/justere terskel.
- Når storefront-søk gir 0 treff, vises "Spør Orb om dette" med pre-fylt prompt.

## Out of scope
- Personalisering, A/B-rammeverk, bot-deteksjon, language-detect (SS-6).

## Steps
1. **Server-aggregater** — Utvid `admin-search-analytics.ts` med endepunkter for tidsserie, periode-sammenligning, funnel (søk→klikk→ordre via attribusjon fra SS-4), frustrasjons-metrikker (refined-count, abandon-rate, dwell-til-exit), posisjons-bias (CTR pr. posisjon).
2. **Fri periode + multi-front** — Alle endepunkter aksepterer `from`/`to`/`compareFrom`/`compareTo`/`frontId`. Standard 30 dg, sammenligning forrige tilsvarende periode.
3. **Refaktor klient** — Splitt `Sokeanalyse.tsx` i fane-komponenter under `client/src/pages/admin/_shell/sokeanalyse/`. Bruk eksisterende `formatCurrency` (ØRE) for inntekts-attribusjon.
4. **CSV-eksport** — Hver fane får eksport-knapp som streamer CSV fra serveren (gjenbruk eksisterende eksport-mønster i admin).
5. **Autopilot-loop** — Ny cron i `server/scheduler/jobs/` som finner no-results-queries med volum > konfigurerbar terskel, oppretter `autopilot_tasks` (eller tilsvarende) med queryen som keyword, idempotent pr. ISO-uke (samme mønster som connector_weekly_report). Admin-toggle + terskel under `system_settings`.
6. **Orb-fallback** — I tom-tilstand på storefront-søk (royal-tan + template), vis "Spør Orb om dette"-knapp som pre-fyller Orb-prompten med queryen.
7. **Tester** — Aggregat-korrekthet (delta-beregning, funnel-dropoff, attribusjons-revenue), CSV-format, cron-idempotens.

## Relevant files
- `client/src/pages/admin/_shell/Sokeanalyse.tsx`
- `server/routes/admin-search-analytics.ts`
- `server/scheduler`
- `client/src/hooks/useAdminApi.ts`
- `artifacts/storefront-royal-tan/src/pages/Home.tsx`
- `artifacts/storefront-template/src/pages/Sok.tsx`
