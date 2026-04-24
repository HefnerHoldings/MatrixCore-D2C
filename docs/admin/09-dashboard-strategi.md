# Dashboard-strategi: Salgs-sentrert overvåking med drill-down og AI-kjerne

> Status: Forslag · Utarbeidet: 2026-04-24
> Eier: Admin/Innsikt
> Relatert: `00-oversikt.md`, `05-rapportering.md`, `08-forbedringsplan.md`

## 1. Mål

Dashbordet skal være **salgs-sentrert kommandobro**, ikke en samling av løse KPI-er.
En bruker skal med ett blikk se:

1. **Hvordan går salget akkurat nå?** (omsetning, ordrer, AOV, repeat — mot mål og fjorår)
2. **Hva driver eller dreper salget?** (kanal, kampanje, side, segment, organisk/LLM)
3. **Hva venter på meg?** (godkjenninger, AI-forslag, kjøringer, kampanjer som brenner)
4. **Hva foreslår systemet at jeg gjør nå?** (proaktive kort fra AI-kjernen)

Brukeren skal kunne klikke seg fra hvilken som helst tall direkte til en rapport
hvor *tiltaket kan utføres*. Sidemenyen blir et utforsknings-fallback,
ikke hovedflyten.

## 2. Diagnose av dagens dashbord

### Hva som finnes
- KPI-stripe (Omsetning, Organisk, Salgsrate, Kanselleringsrate, Abonnement)
- Trakt-visualisering (`FunnelVisual`)
- Daglig trend (`TrendsChart`)
- Trafikkilder (`SourceAttributionTable`)
- Kjøpsbaner (`PurchaseJourneys`)
- Systemhelse (WooCommerce, Content Engine, Rank Tracking, Scheduler)
- AI-anbefalinger (`AiRecommendationsSection`)

### Hva som glipper
| Problem | Konsekvens |
|---|---|
| KPI-er er tall uten fortelling | Brukeren vet *hva*, men ikke *hvorfor* |
| Kampanje-status er fraværende på toppnivå | Må gå inn i KampanjeHub for å se om noe brenner |
| Ingen "Hva venter på deg"-rad | Godkjenninger, kjøringer, forslag spredt |
| Drill-down er sidemeny-basert | Kan ikke klikke fra tall direkte til driverne bak |
| AI-forslag er stille bakgrunnsstøy | Innsikten brukes ikke proaktivt |
| Ingen AI-synlighet på toppen | LLM-rangering er kjernen i framtida og er gjemt bort |

### Data vi allerede har (men ikke utnytter på dashbord)
- `orders.utm_*`, `customers.firstUtmSource/lastUtmSource` → kanal-attribusjon
- `customers.clv`, `customers.rfmSegment` → segment-bidrag og LTV
- `ad_spend` (spend, impressions, clicks, conversions, cpm, cpc, ctr) → ROAS/CPA
- `ad_campaigns.totalSpend`, `totalRevenue`, `budget` → kampanje-helse
- `ga4_daily_cache` + `page_views` + `sessions` → trafikk- og dropout-bilder
- `ai_visibility_snapshots`, `ai_citation_checks`, `brand_mentions` → LLM-status
- `tracked_keywords` + `google_indexing_log` → SEO-helse
- `schedule_runs.costActualNok` + `llm_runs.tokens` → kostnad per artikkel/kampanje
- `autopilot_runs`, `content_proposals`, `ai_feedback_rules` → kø + læring

## 3. Foreslått struktur — tre lag

### Lag 1: Pulse (toppen — ett blikk)

Tre bånd, ikke fem like store kort.

#### 1A. Salgs-pulsen (stor)
- **Hovedgraf:** Omsetning + ordrer siste 30 dager med fjorårsskygge og målstrek
- **Mini-tall** til høyre, alle klikkbare:
  - AOV (snitt ordreverdi) → ProductEconomics
  - Konverteringsrate → Trakt-rapport
  - Repeat-rate → KundeHub (RFM)
  - Churn / kanselleringsrate → KundeHub
- **Fargekode:** grønn = over mål, gul = på vei, rød = under

#### 1B. Drift-stripen (smal)
Fire mini-bokser, hver er en lenke:
- "5 godkjenninger venter" → ReviewQueue
- "3 kjøringer i dag (1 brenner)" → AutopilotSeksjon
- "2 kampanjer over budsjett" → KampanjeHub
- "LLM-synlighet -8 %" → SEO/LLM-seksjon

#### 1C. AI-pulsen (ett bredt forslag-kort)
Toppforslaget fra Insights-motoren:
> "Kostnaden per ordre steg 23 % siste uke — hovedårsak: Meta-kampanje X.
> Foreslått tiltak: pause variant B."
> [Se analyse] [Utfør] [Utsett]

Pluss et lite "+4 forslag til" som åpner full liste.

### Lag 2: Insight (sammenleggbare seksjoner)

Under pulsen ligger fire faste seksjoner. Hver fungerer som *innlemmet rapport* —
brukeren trenger ikke navigere bort for å forstå.

| Seksjon | Innhold | Drill-til |
|---|---|---|
| **Salg** | Omsetning per kanal (sankey), AOV-trend, top-5 produkter, segment-bidrag (RFM), refunds/cancellations | KundeHub, OrdersTab, ProductEconomics |
| **Markedsføring** | Aktive kampanjer (status/spend/ROAS/dager igjen), attribusjons-trakt (first vs. last touch), CPA per kanal, eksperimenter som kjører | KampanjeHub, eksperimenter |
| **Innhold & SEO/LLM** | Topp-10 artikler etter omsetning og trafikk, SEO-score-trend, indekseringsstatus, AI-synlighet (LLM-citations + brand mentions), topic-cluster-helse | ArticleHub, TopicClusters, AI-minne |
| **Drift & automatisering** | Siste 5 kjøringer (status/kost/kvalitet/avvik), kø: hva venter godkjennelse, planlagte kjøringer, scheduler-helse | AutomationWizard, full historikk, ReviewQueue |

Hvert tall, søyle og rad er klikkbart. Filteret følger med inn i drill-målet
(eks: klikk på "Meta" i kanal-sankey → KampanjeHub åpner med Meta-filter).

### Lag 3: Action (kontekstuelle forslag-kort, ikke en fane)

Dette er **AI-kjernens stemme**. Ikke en separat side, men en strøm av kort
som dukker opp i hver seksjon når noe trenger oppmerksomhet:

- *"Kampanje Sommer-2026 er 84 % gjennom budsjettet med 3 dager igjen.
  Ønsker du å øke daglig spend, pause, eller la den gå tom?"* (3 knapper)
- *"Artikkel om badekar har høy trafikk men 0 konvertering.
  Foreslår å legge til CTA-widget — vil du generere et utkast?"* (1 knapp)
- *"Cluster 'oppussing' har 1 pillar og 8 spokes — pillar-artikkelen er eldst.
  Foreslår oppdatering."* (1 knapp)

Hvert kort har **status** (ny/sett/handlet), kan utsettes, og lærer av
om brukeren aksepterer eller avviser.

## 4. AI-kjernen — Insights-motoren

### Komponenter som finnes
- `automation-suggestions.ts` (forslag basert på historikk)
- `marketing-ai` strategi-analyse
- `ai_feedback_rules` (læring av brukerens valg)
- `orchestration_runs` (kompleks oppgavestyring)

### Det som mangler — sentral analysator

**Ny tjeneste:** `server/services/insights-engine.ts`

**Kjøreplan:**
- Trigget hver time + etter hver `schedule_run` + etter hver kampanje-event
- Tar inn signaler fra: `orders`, `ad_spend`, `ga4_daily_cache`, `schedule_runs`,
  `ai_visibility_snapshots`, `content_costs`, `customers`, `ad_campaigns`
- Kjører i to stadier:
  1. **Regel-laget** (rask): terskler, avvik (z-score), trender (rolling avg)
  2. **LLM-laget** (forklarende): tar topp-N anomalier, ber Claude formulere
     forklaring + foreslåtte tiltak med konkret dispatch-kontekst

**Ny tabell:** `dashboard_insights`
```
id              uuid pk
category        enum(sales, marketing, content, seo, ops, cost)
severity        enum(info, warning, critical)
title           text
explanation     text
suggestedActions jsonb   -- [{ label, action, payload }]
status          enum(new, seen, accepted, dismissed, snoozed, acted)
relatedEntityType text   -- 'campaign' | 'article' | 'customer-segment' | ...
relatedEntityId text
metrics         jsonb    -- snapshot av tallene som utløste innsikten
createdAt       timestamp
updatedAt       timestamp
snoozedUntil    timestamp nullable
```

### Læringsløkken
- **Akseptert:** handlingen utføres + ny `ai_feedback_rule` lagres
  ("ved >+15 % CPA → foreslå pause av variant med lavest CTR")
- **Avvist:** demper terskelen for samme type forslag
- **Utfall:** målt 7/14/30 dager senere, kobles tilbake til insightet
  for å score motorens treffsikkerhet
- **Vises i AI-minnet** (eksisterende `AiMemoryTab`) som en ny seksjon
  "Hva systemet har lært fra dashbord-innsikter"

## 5. Navigasjons-prinsipp: rapport-først

| I dag (sidemeny-først) | Foreslått (rapport-først) |
|---|---|
| Sidemeny → fane → tall → må huske hvilken Hub som er knyttet til | Tall/forslag på dashbord → klikk → relevant rapport åpnes med filter → utfør tiltaket der |
| Bruker må vite hva de leter etter | Systemet foreslår hva som er viktig nå |
| Statisk oppsett | Adaptivt: kort dukker opp basert på data |

Sidemenyen blir fallback for "jeg vil utforske selv".

## 6. Bygge-bolker (kjørbare som separate oppgaver)

Hver bolk gir verdi for seg selv. Anbefalt rekkefølge:

| # | Bolk | Verdi alene |
|---|---|---|
| 1 | **Pulse-toppen v1**: ny salgsgraf med fjorårsskygge + drift-stripe + AI-stripe (placeholder) | Umiddelbart bedre toppoversikt |
| 2 | **Salgs-seksjon med drill-down**: sankey omsetning per kanal, RFM-bidrag, klikk-til-Hub | Kanalbildet på dashbord |
| 3 | **Markedsførings-seksjon**: aktive kampanjer-tabell, attribusjons-trakt, klikk-til-KampanjeHub | Kampanjestatus uten å forlate dashbordet |
| 4 | **SEO/LLM-seksjon**: topp-artikler etter omsetning, AI-synlighet, indekseringsstatus | Organisk + LLM på toppnivå |
| 5 | **Drift-seksjon**: siste kjøringer + godkjenningskø (gjenbruker mye fra Autopilot) | Drift-pulsen samlet |
| 6 | **Insights-motor + `dashboard_insights`-tabell**: regel-lag + LLM-lag + læring | AI-kjernen aktiveres |
| 7 | **Action-kort i alle seksjoner**: UI som viser insights kontekstuelt + utfør-knapper | Proaktiv navigasjon i drift |

### Avhengigheter
- Bolk 1–5 er uavhengige av hverandre og kan bygges i parallell
- Bolk 6 forutsetter at minst bolk 1–3 er på plass (trenger data å analysere)
- Bolk 7 avhenger av bolk 6 (trenger insights-motoren) og bolk 1–5 (trenger UI-flater)

## 7. Designprinsipper for visuelt uttrykk

- **Stein/gull-paletten** beholdes (`stone-50/100/200`, `#D4AF37` accent)
- **`rounded-none`** på alle kort (matcher eksisterende admin-stil)
- **Tetthet:** mer info per skjerm enn i dag, men luft mellom seksjoner
- **Klikk-affordans:** alt som er klikkbart får hover-state og chevron eller
  understreking — brukeren skal aldri lure på om noe er en lenke
- **Status-farger:** grønn = bra/over mål, gul = følg med, rød = handle nå
- **`data-testid`** på alle interaktive elementer

## 8. Akseptkriterier for hele initiativet

- Bruker kan se omsetning + topp tre drivere innen 2 sekunder etter innlogging
- Bruker kan klikke fra hvilken som helst KPI til en rapport hvor handlingen
  kan utføres uten å gå via sidemeny
- Minst tre proaktive forslag pr. dag fra Insights-motoren (i normal drift)
- Forslag som aksepteres lærer systemet (synlig i AI-minne)
- Alle eksisterende dashbord-funksjoner fortsetter å fungere
  (ingen regresjoner i KPI-, trakt- eller trend-visning)
