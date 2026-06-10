# Lager: Stykk-forecast-engine (P1)

## What & Why
Dagens `income-forecast.ts` forecaster kroner, ikke stykk per SKU. Innkjøp trenger "vi trenger 4500 bokser i juni på lager NO", ikke "1.2 MNOK omsetning". Bygg en stykk-basert demand-forecast per SKU per warehouse som gjenbruker eksisterende Holt-Winters-kjerne, og klassifiser SKU-er via ABC/XYZ.

## Done looks like
- Ny `server/services/demand-forecast.ts` produserer P50/P90 stykk-prognose per SKU per warehouse per dag/uke for valgt horisont (default 90 dager).
- Forecast-input kombinerer historisk salg per SKU + sesong + abo-MRR omsatt til stykk via gjennomsnittsstørrelse + kommende kampanjer (markert i kalender).
- Endepunkt `GET /api/admin/inventory/forecast?sku=...&warehouseId=...&horizon=90` returnerer prognosen.
- Daglig scheduler-jobb persisterer prognoser i ny `demand_forecasts`-tabell (for cache + senere treffsikkerhets-måling).
- Ukentlig jobb beregner ABC- og XYZ-klasse per SKU og lagrer på/ved siden av SKU-en.
- Admin kan se stykk-prognose for en SKU i en enkel readonly-visning i lager-drawer (uten å erstatte eksisterende "Foreslått PO" ennå).

## Out of scope
- Auto-generering av PO-er fra prognose (L-4).
- Routing av ordre til warehouse (L-3).
- Stock-out-risk-dashbord på tvers av hele katalogen (L-5).
- Treffsikkerhets-rapport (faktisk vs. predikert) — kun datagrunnlaget legges, rapporten kommer i L-5.

## Steps
1. **Forecast-tjeneste** — Bygg `demand-forecast.ts` som henter salgshistorikk per SKU per warehouse, kjører Holt-Winters (gjenbruk fra `income-forecast.ts`) og returnerer P50/P90-bånd. Konverter abo-MRR til stykk via gjennomsnittlig pakkestørrelse.
2. **Persistering + scheduler** — Legg `demand_forecasts`-tabell, daglig job som forecaster topp-N SKU-er per warehouse, og ukentlig ABC/XYZ-klassifisering.
3. **API + drawer-visning** — Eksponer `GET /api/admin/inventory/forecast`, og vis prognose-graf (P50/P90) i `LagerDetaljDrawer.tsx` ved siden av eksisterende sparkline.
4. **Verifisering** — Sammenlign prognose mot siste 30 dagers faktiske tall for et knippe SKU-er, dokumenter MAPE i kort notat.

## Relevant files
- `server/services/income-forecast.ts`
- `server/services/inventory-service.ts`
- `server/scheduler/`
- `client/src/pages/admin/_shell/LagerDetaljDrawer.tsx`
- `shared/schema/inventory-ext.ts`
