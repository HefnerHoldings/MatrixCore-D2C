# CHANGELOG — betakaroten.plus API

## v2.0.0 (2026-03-01) — MarkedsføringsSenter + MatrixCORE fjernkontroll

### Nye funksjoner

#### MarkedsføringsSenter
- **Eksperiment-system**: Full livssyklus (planlagt → aktiv → fullført → arkivert) med UTM-generering, resultater og AI-genererte innsikter
- **AI-strateg**: Autonom AI som analyserer data, genererer hypoteser, og foreslår tiltak — men aldri handler uten Matrix-godkjennelse
- **Kunnskapsbase**: Permanent, voksende kunnskapsbank med kategorier, konfidens, hypotesestatus og erstatningskjeder
- **Produktøkonomi**: Produktregnskap med beregnede felt (LTV 6m/12m, break-even CPA, target CPA)
- **4 nye landingssider**: /lp/solklar, /lp/naturlig-glod, /lp/tilbud, /lp/vitenskap

#### Nye API-endepunkter (30+)
- `GET /api/v1/marketing/performance` — ferdigberegnede KPIer
- `GET/PUT /api/v1/marketing/experiments` — eksperiment CRUD + aktivering/avslutning
- `GET/POST/PUT /api/v1/marketing/knowledge-base` — kunnskapsbase CRUD
- `GET /api/v1/marketing/ai-proposals` — AI-forslag med godkjennelsesflyt
- `POST /api/v1/marketing/ad-spend` — batch-import av annonseforbruk
- 10 data-endepunkter: customers, sessions, ml-predictions, ads, reviews, abandoned-carts, ab-tests, content-plans, fraud-profiles, product-economics
- 11 kontroll-endepunkter: content-plan, ai-artikkel, audience-sync, ab-test, pipeline-settings, seo-analyse, keyword-check, product-economics, pricing, matrix-instructions
- 3 side-endepunkter: liste, hent, oppdater statiske sider

#### Nye webhooks (14)
- conversion.tracked, session.completed, ml.prediction_updated
- experiment.result_added, experiment.completed
- ai.proposal_created, ai.knowledge_updated
- fraud.alert, cart.abandoned, review.submitted
- marketing.performance_updated, content_plan.generated
- seo.analysis_completed, audience.sync_completed

### Endringer
- Webhook-events utvidet fra 9 til 23 totalt
- Side-endepunkter støtter nå innholdsredigering (ikke bare SEO)
- Produktøkonomi-endepunkter med beregnede felt

### Dashboards (admin)
- Ny "MarkedsføringsSenter"-fane i admin med 8 seksjoner:
  - Oversikt, Landingssider, Eksperimenter, Annonsetest, Artikler, Budsjett & Skalering, AI-strateg, Kunnskapsbase
- Prediktiv besøkscoring via React Context
- Alle dashboards er read-only — handlinger styres fra MatrixCORE

---

## v1.0.0 (2025-12-01) — Grunnleggende API

### Funksjoner
- Artikkel CRUD (full)
- Kategori CRUD
- Medie CRUD
- Mal CRUD
- Ordre-håndtering
- Abonnent-styring
- SEO og strukturert data
- Nøkkelord-håndtering
- Site-konfigurasjon
- Webhook-konfigurasjon
- API-nøkkel-håndtering
- 9 webhook-events
