# Komplett Systemdokumentasjon — Creative Intelligence & Performance Analytics

## What & Why
Skriv fullstendig arkitektur-, bruks-, workflow- og utviklerdokumentasjon for hele Creative Intelligence & Performance Analytics-systemet. Dokumentasjonen skal være detaljert nok til å bygge systemet fra scratch et annet sted, og fungere som den autoritative referansen for alle utviklere, partnere og administratorer. Dekker både Admin-panelet (MatrixCORE) og Ditt Selskap Ads Portal (Partner).

## Done looks like
- En komplett `docs/CREATIVE-INTELLIGENCE-SYSTEM.md` fil (100+ sider) som dekker alt under
- Arkitekturdiagrammer (ASCII/Mermaid)
- Workflow-beskrivelser med steg-for-steg forklaringer
- API-referanse for alle endepunkter
- Databaseskjema-dokumentasjon for alle tabeller
- Bruksguide for admin og partner
- Utviklerguide for å reimplementere systemet
- Ingen utelatelser — komplett A til Å

## Out of scope
- Faktisk kodeendringer (kun dokumentasjon)
- Opplæringsvideo eller interaktive tutorials
- Tredjeparts API-dokumentasjon (bare referanser)

## Tasks

1. **Systemarkitektur-oversikt** — Skriv komplett arkitekturbeskrivelse med alle lag (frontend, API, engines, database, eksterne tjenester), kommunikasjonsflyt mellom komponenter, og teknologivalg.

2. **Datamodell-dokumentasjon** — Dokumenter alle tabeller med kolonner, typer, relasjoner, og eksempeldata. Dekker intelligence.ts (products, product_profiles, brandbooks, brand_rules, creative_dna, product_playbooks, strategy_briefs, test_hypotheses, llm_runs, orchestration_runs, brand_gallery_assets, brand_research_scans) og marketing.ts (ad_creatives, ad_creative_variants, ad_performance_snapshots, impression_events, click_events, marketing_experiments, etc.)

3. **Engine-arkitektur** — Dokumenter alle 12+ AI-motorer: Orchestrator, Product Engine, Brandbook Engine, Strategy Engine, Angle Engine, Copy Engine, Visual Engine, Compliance Engine, Critic Engine, Playbook Engine, Analysis Engine, Brand Research Engine. For hver: formål, input/output, AI-modell brukt, og integrasjon med andre motorer.

4. **API-referanse** — Komplett endepunktliste med HTTP-metode, URL, request body, response format, autentisering, og eksempler. Dekker creative-intelligence.ts, ad-tracking.ts, ads.ts, marketing-platform.ts, partner.ts ruter.

5. **Workflow-diagrammer og forklaringer** — Tegn og forklar alle hovedworkflows: (a) Kreativ produksjonsflyt (brief→angles→copy→visual→compliance→publish), (b) Learning loop (performance data→DNA tagging→pattern detection→playbook update→next generation), (c) Brand research workflow, (d) UTM/tracking/attribution flow, (e) Partner portal workflow, (f) Artikkel autopilot pipeline, (g) Kampanjeside-generering (planned).

6. **Admin-bruksguide (MatrixCORE)** — Steg-for-steg brukerveiledning for alle 7 Creative Intelligence-faner: Research, Produktprofiler, Brandbook, Galleri, Kreativ DNA, Playbook, Strategibriefs. Inkluderer skjermbilder-beskrivelser og vanlige oppgaver.

7. **Partner Portal-bruksguide (Ditt Selskap)** — Komplett guide til alle 6 seksjoner: Oversikt, Kampanjer, Ads Builder, URL Builder, Rapporter, AI Analyse. Inkluderer tilgangsmodell, KPI-forklaringer, og beste praksis.

8. **Performance Analytics-systemdokumentasjon** — Dokumenter eksisterende: piksel-tracking, klikk-redirects, UTM-capture, ordreattribusjon, ROAS/CPA/CTR-beregninger, funnel-analyse, A/B-testing, signifikanssjekkere, og alerts. PLUS planlagt: demografisk import, landingsside-attribusjon, kampanjerapporter, creative fatigue-deteksjon.

9. **Målgruppe- og segmenteringsdokumentasjon** — RFM-motor, K-Means visitor clustering, konverteringsprediksjon, segmentregelmotor, Meta/Google audience sync, lookalike-generering, og planlagt intelligent targeting-forslag.

10. **Utviklerguide for reimplementering** — Prosjektstruktur, teknologistabel, miljøvariabler, database-oppsett, engine-konvensjoner, modell-routing-regler, design-system-regler, og steg-for-steg guide for å bygge systemet fra scratch.

11. **Planlagt funksjonalitet** — Full spesifikasjon av: Multi-motor bildegenererering (DALL-E/Flux/Ideogram/SD), Quality Gate Engine (score 0-100, terskel 70, regenereringsloop), Produktreferansesystem, Kampanjeside-motor (3 typer: Conversion LP, Native Advertorial, Editorial Review), Ukentlig Autopilot, Demografisk ytelsesanalyse per målgruppe, Intelligent targeting-forslag, Kampanjerapport-motor.

## Relevant files
- `shared/schema/intelligence.ts`
- `shared/schema/marketing.ts`
- `shared/schema/orders.ts`
- `shared/schema/content.ts`
- `server/engines/orchestrator.ts`
- `server/engines/product-engine.ts`
- `server/engines/brandbook-engine.ts`
- `server/engines/strategy-engine.ts`
- `server/engines/angle-engine.ts`
- `server/engines/copy-engine.ts`
- `server/engines/visual-engine.ts`
- `server/engines/compliance-engine.ts`
- `server/engines/critic-engine.ts`
- `server/engines/playbook-engine.ts`
- `server/engines/analysis-engine.ts`
- `server/engines/brand-research-engine.ts`
- `server/engines/model-router.ts`
- `server/routes/creative-intelligence.ts`
- `server/routes/ad-tracking.ts`
- `server/routes/ads.ts`
- `server/routes/marketing-platform.ts`
- `server/routes/partner.ts`
- `server/services/ads-service.ts`
- `server/services/segment-service.ts`
- `server/prediction-engine.ts`
- `server/rfm-engine.ts`
- `server/facebook.ts`
- `server/google-ads.ts`
- `server/seo-scorer.ts`
- `server/creative-studio.ts`
- `client/src/components/admin/KreativIntelligensTab.tsx`
- `client/src/pages/admin/index.tsx`
- `client/src/pages/partner/PartnerPortal.tsx`
- `client/src/pages/partner/sections/Oversikt.tsx`
- `client/src/pages/partner/sections/AdsBuilder.tsx`
- `client/src/pages/partner/sections/UrlBuilder.tsx`
- `client/src/pages/partner/sections/AiAnalyse.tsx`
- `client/src/pages/partner/sections/Kampanjer.tsx`
- `client/src/pages/partner/sections/Rapporter.tsx`
- `client/src/hooks/useUtmCapture.ts`
- `client/src/lib/fbTracking.ts`
- `server/scheduler/content-generation.ts`
- `server/scheduler/marketing-jobs.ts`
