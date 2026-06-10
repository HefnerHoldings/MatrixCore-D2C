# Blended attribution og SKU-profitt-dashboard

## What & Why
Lønnsomhetsmotoren (#2375) gir oss råstoffet — COGS, fakturerings-data, ad-konnektorer for Meta/Google/TikTok, ordre- og marginer-per-linje. Men DTC-merker betaler 2-5k USD/mnd for Triple Whale eller Northbeam fordi de mangler ett unified dashboard som blander ad-spend, COGS, refunds og frakt til en sann nCAC og MER per kanal og per SKU, med cohort-LTV oppå.

Vi skal bygge dette dashboardet inn i admin — en "Lønnsomhets-konsoll" som:
1. Henter ad-spend fra alle aktive ad-konnektorer per døgn, kobler dette mot ordrer via blended modell (Last Touch + Time-Decay + Position-Based) og viser MER, nCAC, ROAS per kanal/kampanje/kreativ,
2. Beregner sann SKU-profitt per uke (revenue minus COGS minus tilskrevet ad-spend minus frakt minus refusjoner minus retur-cost) og rangerer SKUer fra mest til minst lønnsom,
3. Eksponerer cohort-LTV-tabell (kohorter etter første-kjøp-måned, kolonner = måneder siden første kjøp, celler = kumulativ revenue per kunde), og
4. Lar admin sette regler ("varsle meg hvis en SKU har negativ profitt 3 uker på rad" eller "varsle hvis kreativ X faller > 30 % i ROAS uke-over-uke") med AI-genererte "creative insights" oppå.

Dette gir tenant-merker et ekte beslutnings-verktøy som rettferdiggjør plattform-prisen vs Shopify+Triple Whale-kombinasjonen.

## Done looks like
- En "Lønnsomhet"-side i admin viser MER, nCAC, blended ROAS, kontribusjons-margin og netto profitt per dag/uke/måned, splittet per kanal (Meta, Google, TikTok, organisk, e-post, direkte) og per kampanje.
- En "SKU-profitt"-tabell sorterer alle aktive SKUer etter netto-profitt siste 4 uker, med drill-down til ordre-linjer og koblet ad-spend.
- En "Cohort-LTV"-vy viser kohorter med fargekoder og lar admin filtrere på akkvisisjons-kanal og første-produkt.
- AI-Insights-kortet under hvert dashboard genererer 3-5 oppsummerings-setninger per uke ("Meta-spend opp 18 %, men ROAS falt 22 % drevet av kreativ X — vurder å pause") basert på Claude/GPT-4o, lagret som versjonert artefakt så vi kan måle kvalitet.
- Admin kan sette en regel (SKU-margin < 0 i N uker, ROAS-fall > X %, lager-dager < Y) som trigger Driftsko-alarm med deep-link til relevant rad.
- All beregning er reproduserbar — vi lagrer per-dag snapshot av ad-spend, ordre-attribusjon og COGS i en immutable `profit_facts`-tabell så historikken aldri endres når COGS oppdateres bakover.

## Out of scope
- Multi-touch attribution med media-mix-modellering (MMM) — fase 2.
- Egen creative-asset-bibliotek (vi henter creative-thumbnails fra ad-konnektorer).
- Reverse-ETL ut til Looker/PowerBI — egen task hvis etterspurt.
- Endring i lønnsomhetsmotorens kost-modell — vi konsumerer den som den er.

## Steps
1. **Daglig profitt-snapshot-jobb** — Nattlig job som per tenant bygger en immutable `profit_facts`-rad per (dag, kanal, kampanje, SKU) med kolonner: revenue_ore, cogs_ore, attributed_ad_spend_ore, shipping_cost_ore, refunds_ore, returns_cost_ore, units. Bruk eksisterende `batchedRetentionDelete`-mønster og kjør idempotent (re-run for samme dato overskriver kun den dagens rader i én tx).
2. **Blended attribution-resolver** — Modul som tar ordre-event-historikk (touchpoints fra tracking-firewall + identity-graf) og fordeler kreditt over kanaler med konfigurerbar modell (last-touch default, time-decay, position-based valgbar). Resultat skrives som `attributed_ad_spend_ore` i `profit_facts`.
3. **Lønnsomhets-dashboard (admin)** — Ny rute under nettbutikk/økonomi som viser MER/nCAC/blended ROAS/kontribusjons-margin per dag-uke-måned med kanal-filter; bruker Recharts og eksisterende KPI-strip-komponenter for konsistens med Marketplace-fanen.
4. **SKU-profitt-tabell og cohort-LTV-vy** — To nye seksjoner i samme side. SKU-tabellen sorterer på netto-profitt siste 4 uker med drill-down per ordre-linje. Cohort-LTV-tabellen rendres som heatmap med fargeskala.
5. **AI-insights generator** — Nattlig kall til Claude/GPT-4o (bak `AI_PROFIT_INSIGHTS_ENABLED`-flag, default på) som tar siste 7 dagers `profit_facts` + diff mot uka før og produserer 3-5 oppsummerings-setninger. Lagret i `ai_artifacts`-tabell med tenant-scope, versjon og kildedata-pekere så vi kan kvalitets-måle.
6. **Alarm-regler** — Admin-UI for å definere regel (felt + terskel + vindu), lagring i `profit_alert_rules`, evaluering i daglig job som dispatcher til Driftsko-konsollens eksisterende `driftsko_alert_dispatches` (samme mønster som vendor-backlog #3001).
7. **Eksport** — CSV-eksport av `profit_facts` for valgt periode (regnskaps-team) og PDF-rapport av dashbordet (månedlig styre-rapport) via eksisterende PDF-pipeline.
8. **Dokumentasjon** — `docs/architecture/26-profit-dashboard.md` med dataflyt, attribusjons-modeller, alarm-katalog og hvordan AI-insights kvalitets-måles.

## Relevante arkitektur-konvensjoner
- Pris/beløp er i ØRE — bruk `formatCurrency(amountInOre, currency)` overalt i UI.
- `profit_facts` må respektere RLS (#2867) — alle reads scopes til tenant via `withTenantScope`.
- AI-kall må gå via `ai-budget`-vakten så vi ikke sprenger GPT-4o-budsjett.
- Snapshot-jobben må kjøres innenfor `withTenantScope` per tenant, ikke globalt.

## Out of scope (avgrensning)
- Vi bygger ikke ny tracking-firewall — vi konsumerer touchpoints fra eksisterende.
- Vi rører ikke ad-konnektor-koden — bare leser fra eksisterende `ad_spend_facts`/`ad_platform_connections`.

## Relevant files
- `docs/architecture/19-profit-engine.md`
- `docs/architecture/19-profit-engine-fase3.md`
- `server/services/analytics-service.ts`
- `server/services/analytics-advanced-service.ts`
- `server/services/performance-analytics-service.ts`
- `server/services/performance-analytics-ai.ts`
- `server/services/ads-ai-analysis-service.ts`
- `server/services/ads-service.ts`
- `server/services/ai-budget.ts`
- `server/services/notifications/driftsko-alerts.ts`
- `server/scheduler/index.ts`
- `client/src/pages/admin/_shell/nettbutikk/Marketplace.tsx`
- `shared/schema/marketing.ts`
- `shared/schema/orders.ts`
