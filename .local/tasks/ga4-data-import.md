# GA4-dataimport — Berik Dashboard med Analytics

## What & Why
All analytics i admin er basert på intern tracking (egne page_views, sessions, conversions). Med Google Analytics Data API (GA4) aktivert, kan vi hente utvalgte metrikker fra GA4 og vise dem som et ekstra panel i dashboardet. Dette gir to uavhengige datakilder — nyttig for å verifisere intern tracking og få tilgang til metrikker GA4 beregner bedre (bounce rate, engasjement, sanntidsbrukere).

## Done looks like
- Et nytt "Google Analytics"-panel i Analyse-seksjonen som viser GA4-data
- Metrikker vist: aktive brukere (sanntid), sessioner, bounce rate, gjennomsnittlig sesjonsvarighet, og sidevisninger per sesjon
- Tidsperiode-velger (7d, 30d, 90d) som matcher resten av dashboardet
- Sammenligning mellom intern tracking og GA4-tall for nøkkelmetrikker (sidevisninger, sessioner)
- Automatisk daglig synkronisering av GA4-data til lokal cache-tabell
- Kobles via samme OAuth-klient som GSC (krever analytics.readonly scope)

## Out of scope
- Migrering bort fra intern tracking (begge skal eksistere parallelt)
- GA4 Realtime API (krever spesielle tillatelser)
- GA4 skrivetilgang (ingen oppretting av events via API)

## Tasks
1. **GA4 API-klient** — Bygge en tjeneste som bruker OAuth-tokens til å hente data fra Google Analytics Data API v1 (analyticsdata.googleapis.com).
2. **OAuth-scope-utvidelse** — Utvide GSC OAuth-flyten til å inkludere analytics.readonly scope slik at samme token gir tilgang til både GSC og GA4.
3. **GA4-dashboard-panel** — Lage et nytt panel i Analyse-seksjonen med KPI-kort for GA4-metrikker og en sammenligning mot interne tall.
4. **Daglig synkronisering** — Legge til en schedulert jobb som henter gårsdagens GA4-data og lagrer i en lokal cache-tabell for historisk visning.
5. **Property-velger** — Ved første tilkobling, hente liste over GA4-properties og la admin velge riktig property.

## Relevant files
- `server/google-search-console.ts:1-80`
- `server/routes/marketing.ts:627-750`
- `server/routes/analytics.ts`
- `server/services/analytics-service.ts`
- `client/src/components/admin/AnalyseDashboard.tsx`
- `client/src/components/admin/AdvancedAnalyticsTab.tsx`
- `server/scheduler/marketing-jobs.ts`
