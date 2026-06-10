# Kampanje-Hub og Driftsoversikt

## What & Why
Marketing Center-huben (`marketing-center/index.tsx`) finnes med 8 underseksjoner, men sammenhengen mellom en spesifikk kampanje og dens tilhørende annonser, landingssider, artikler og A/B-tester er svak. Brukeren må hoppe mellom MarketingTab, KampanjerTab, AdsManagerTab og InnholdTab for å forstå én kampanjes fulle bilde.

Samtidig mangler det en helhetlig "drift-portal" som visualiserer den faktiske dataflyten: Hvilke landingssider tilhører hvilke kampanjer, hvilke artikler henviser til hvilke landinger, og hvilke ordre kommer fra hvilke kampanjer? Dette er nøkkelen til å se hva som faktisk fungerer.

Lever en Kampanje-Hub-side per kampanje som samler alt, og en ny Driftsoversikt-side med Sankey-visualisering for hele Landing → Kampanje → Artikkel → Ordre-flyten.

## Done looks like
- `/admin/markedsforing/kampanjer/[id]` ruter til en helhetlig Kampanje-Hub-side
- Hub-headeren viser: kampanjenavn, status, periode, KPIer (ROAS, spend, konverteringer, CTR), og handlingsknapper (Pause, Skaler, Dupliser, Avslutt)
- Tabs i huben: Annonser · Landingssider · Tilknyttede artikler · A/B-tester · Målgrupper · Ytelse-tidsserie
- Kampanje-Hub viser eksplisitt hvilke artikler/landingssider som er knyttet til kampanjen via tags eller direkte relasjon, og lar brukeren legge til eller fjerne relasjoner
- Verktøy-sidepanel med kreativ-generator, UTM-builder, dupliseringsguide og AI-anbefalinger basert på kampanjens ytelse
- Ny rute `/admin/markedsforing/drift` (eller under Innsikt) viser Driftsoversikt: Sankey-diagram med Landing → Kampanje → Artikkel → Ordre, der bredden på hver flyt reflekterer volum
- Driftsoversikten har drilldown: klikk på en flyt for å se underliggende ordre-liste eller artikkel-liste
- Kampanje-listen i MarketingCenterTab eller KampanjerDashboard ruter til den nye Hub-en når en kampanje klikkes
- Bidirectional linking: fra en artikkel-Hub kan brukeren se hvilke kampanjer den er tilknyttet, og fra en kampanje kan brukeren se artikler som henviser til kampanjens landingsside

## Out of scope
- Endringer i annonse-API-integrasjoner (Meta/Google Ads)
- Endringer i landingsside-builder (CampaignPageWizard) utover å vise tilknytning
- Real-time analyse-dashboards (kun aggregert kampanje-ytelse)
- Helt nytt CRM eller ordre-håndtering (driftsoversikt leser eksisterende data)

## Steps
1. **Datamodell-utvidelser for kampanje-relasjoner** — Sørg for at koblingen kampanje ↔ artikkel ↔ landingsside er tydelig representert i schema. Bruk eksisterende `campaignId` der det finnes; legg til der det mangler. Ikke endre eksisterende relasjoner som fungerer.
2. **Kampanje-Hub-rute og layout** — Opprett `/admin/markedsforing/kampanjer/[id]` med header, tabs og verktøy-sidepanel.
3. **Hub-tabs-implementasjon** — Bygg hver tab: Annonser viser annonsegruppe-tabell; Landingssider viser CampaignPage-relaterte; Tilknyttede artikler viser hvilke artikler som peker mot kampanjens landinger; A/B-tester viser eksperimenter; Målgrupper viser audience-segmenter; Ytelse-tidsserie viser KPI-grafer.
4. **Bidirectional linking** — I Artikkel-Hub legg til seksjon som viser hvilke kampanjer artikkelen er tilknyttet. I CampaignPage legg til knapp for å se artikler som henviser hit.
5. **Driftsoversikt-rute** — Ny side med Sankey-diagram for Landing → Kampanje → Artikkel → Ordre. Bruk d3-sankey eller liknende. Drilldown ved klikk.
6. **Aggregeringsendpoints** — Server-side endpoints som beregner flow-volum mellom hvert nivå basert på touchpoints, page_views, conversions, og orders.
7. **Re-rut kampanje-listen** — KampanjerDashboard og MarketingCenterTab ruter til den nye Kampanje-Hub-en når en kampanje klikkes.

## Relevant files
- `client/src/components/admin/marketing-center/index.tsx`
- `client/src/components/admin/KampanjerTab.tsx`
- `client/src/components/admin/KampanjerDashboard.tsx`
- `client/src/components/admin/AdsManagerTab.tsx`
- `client/src/components/admin/AdsManagerTab-views.tsx`
- `client/src/components/admin/CampaignAnalysisTab.tsx`
- `client/src/components/admin/MarketingTab.tsx`
- `client/src/pages/admin/index.tsx`
- `server/routes/marketing-center.ts`
- `server/routes/marketing-platform.ts`
- `server/routes/campaign-pages.ts`
- `server/routes/analytics.ts`
- `shared/schema/marketing.ts`
- `shared/schema/orders.ts`
