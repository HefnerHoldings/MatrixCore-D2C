# Inntekts-forecast 30/60/90 dager

## What & Why
Vi har time-serie-data (daglige ordrer, MRR fra abonnement, annonse-spend, retention) og en AI-orkestrator (Anthropic-primær, OpenAI-fallback), men ingen samlet **inntekts-prognose** som ikke-teknisk daglig leder kan se. Bygg en prognose som projekterer ordrer, abonnements-MRR og total-omsetning 30/60/90 dager fram i tid med konfidens-intervall (P10/P50/P90), splitt mellom engangs-salg og abonnement, og en kort AI-tolkning av risiko og hovedanbefalinger.

## Done looks like
- Ikke-teknisk admin ser en ny **"Inntekts-prognose"**-side under MatrixCore med:
  - Linje-graf: faktiske 90 dager + prognose 30/60/90 fram med skyggelagt konfidens-bånd (P10–P90).
  - Splitt: engangs-salg vs abonnement-MRR vs annonse-drevet salg.
  - Tre KPI-kort: forventet omsetning neste 30 / 60 / 90 dager med konfidens-prosent.
  - Risiko-liste: 3–5 punkter generert av AI ("Annonse-spend er ned 18 %, dette vil dra omsetning ned 90k ...") med "Vis kilde-data"-lenke.
- Prognose oppdateres nattlig via scheduler; eksponert via `/api/admin/forecast/income?front=...&horizon=30|60|90`.
- Modell: enkel sesongjustert lineær regresjon (siste 90 dager vektet, ukedag-mønster) for engangs-salg + naive-forventing av abonnement-MRR fra `subscriptions.nextPaymentDate` og `recurringAmount`. Konfidens-bånd via bootstrap.
- AI-tolkning bruker eksisterende Anthropic-orkestrator med strukturert tool-output; fail-soft til "AI utilgjengelig"-fallback.
- Eksport: knapp for "Last ned CSV" og "Send til e-post" (bruker Resend-integrasjon).

## Out of scope
- Cohort-LTV-prognose (vi har LTV-utregning i `sales-dashboard-service`, men eget prognose-arbeid).
- Per-produkt eller per-kanal-forecast i denne runden.
- Selvlært ML-modell utover regresjons-baseline.

## Steps
1. **Forecast-tjeneste** (`server/services/income-forecast.ts`): henter daglige ordrer og abonnement-MRR siste 180 dager, kjører sesongjustert regresjon, bootstrap for P10/P50/P90, returnerer 30/60/90-horisont.
2. **Tabell** `income_forecast_snapshots` (frontId, horizon, generatedAt, p10/p50/p90 daglig array, splittArray, modelVersion, aiSummary).
3. **Scheduler-jobb** "income-forecast-tick" som kjører nattlig per front og lagrer snapshot.
4. **AI-tolkning** med Anthropic-tool-call: gir modellen siste 30-dagers KPI-trender + forecast og ber om 3–5 punkts risiko-liste i JSON.
5. **Admin-rute** `/api/admin/forecast/income` som henter siste snapshot for front + horisont.
6. **Admin-side** "Inntekts-prognose" med graf (recharts), KPI-kort, risiko-liste, eksport-knapper.
7. **Feature-toggle** `income_forecast` (default off; krever superadmin å aktivere første gang).
8. **Tester:** unit på regresjons-modellen (kjente input → forventede output), bootstrap-konfidens-test, integrasjonstest på snapshot-CRUD med front-isolasjon, AI-fallback-test, regresjon på eksport-CSV-format.

## Relevant files
- `server/services/sales-dashboard-service.ts`
- `server/services/analytics-service.ts`
- `server/services/analytics-advanced-service.ts`
- `server/services/performance-analytics-service.ts`
- `server/services/performance-analytics-ai.ts`
- `server/ai-provider.ts`
- `server/scheduler/index.ts`
- `shared/schema/admin-modules.ts`
- `shared/feature-catalogs/admin-pages.ts`
- `client/src/pages/admin/_routes.ts`
