# Creative Intelligence & Performance Analytics System
## Komplett Systemdokumentasjon — Royal Tan / betakaroten.plus

**Versjon:** 2.0  
**Dato:** April 2026  
**Plattform:** Royal Tan (betakaroten.plus) — MatrixCORE Admin + Vita Pura Ads Portal

---

## Innholdsfortegnelse

1. [Systemoversikt](#1-systemoversikt)
2. [Arkitektur](#2-arkitektur)
3. [Datamodell](#3-datamodell)
4. [AI Engine-arkitektur](#4-ai-engine-arkitektur)
5. [Pipeline-workflows](#5-pipeline-workflows)
6. [Performance Analytics & Attribution](#6-performance-analytics--attribution)
7. [Målgrupper & Segmentering](#7-målgrupper--segmentering)
8. [API-referanse](#8-api-referanse)
9. [Admin-bruksguide (MatrixCORE)](#9-admin-bruksguide-matrixcore)
10. [Partner Portal-bruksguide (Vita Pura)](#10-partner-portal-bruksguide-vita-pura)
11. [Innholdsproduksjon & Artikkel-pipeline](#11-innholdsproduksjon--artikkel-pipeline)
12. [Landingssider & Kampanjesider](#12-landingssider--kampanjesider)
13. [Kreativt Verksted (5-stegs Workflow)](#13-kreativt-verksted-5-stegs-workflow)
14. [Planlagt funksjonalitet](#14-planlagt-funksjonalitet)
15. [Utviklerguide for reimplementering](#15-utviklerguide-for-reimplementering)

---

## 1. Systemoversikt

### 1.1 Hva er Creative Intelligence?

Creative Intelligence (CI) er en komplett AI-drevet kreativ produksjonsplattform for digital markedsføring. Systemet automatiserer hele flyten fra markedsundersøkelse til ferdig publiserte annonser, landingssider og innhold — med en selvlærende feedback-loop som kontinuerlig forbedrer resultatene.

### 1.2 Kjerneevner

| Evne | Beskrivelse |
|------|-------------|
| **Brand Research** | AI-drevet nettstedsskanning som analyserer merkevareidentitet, tone, farger og typografi |
| **Produktprofiler** | Strukturert produktinformasjon med USPer, påstander, målgrupper og innvendinger |
| **Brandbook** | Regler for visuell identitet, tone of voice, lovlige/forbudte påstander |
| **Kreativ DNA** | Atomære kreative elementer (hooks, triggers, toner) med ytelsesdata |
| **Playbook** | Selvlærende kunnskapsdatabase: vinnermønstre, tapermønstre, plattforminnsikt |
| **Strategibriefs** | AI-genererte kampanjestrategier med testbare hypoteser |
| **Kreativt Verksted** | 5-stegs produksjonsworkflow: Scene → Tekst → Bilde → Video → Eksport |
| **Annonsestudio** | Annonseadministrasjon, Quick Launch, ytelsesovervåking |
| **Artikkelpipeline** | Automatisert innholdsproduksjon med SEO/GEO-scoring |
| **Performance Analytics** | UTM-tracking, piksel, attribusjon, funnel-analyse, A/B-testing |
| **Learning Loop** | Ytelsesdata → DNA-tagging → Mønsterdeteksjon → Playbook → Ny generering |

### 1.3 Systemets plass i økosystemet

```
┌──────────────────────────────────────────────────────────────────┐
│                    ROYAL TAN PLATTFORM                            │
│                                                                  │
│  ┌────────────┐  ┌──────────────┐  ┌──────────────────────────┐ │
│  │  Nettbutikk │  │  Magasin/Blog │  │  Landing Pages (/lp/*)  │ │
│  │  Forsiden   │  │  /blogg      │  │  VGArtikel, Solklar etc. │ │
│  │  /bestill   │  │  /artikkel   │  │  Dynamiske kampanjesider │ │
│  └──────┬─────┘  └──────┬───────┘  └────────────┬─────────────┘ │
│         │               │                       │                │
│  ┌──────┴───────────────┴───────────────────────┴──────────────┐ │
│  │                    TRACKING & ATTRIBUTION                    │ │
│  │  UTM-capture · Piksel · Klikk · Funnel · Facebook CAPI     │ │
│  │  Google Ads API · A/B-testing · Ordreattribusjon            │ │
│  └─────────────────────────┬───────────────────────────────────┘ │
│                            │                                     │
│  ┌─────────────────────────┴───────────────────────────────────┐ │
│  │              CREATIVE INTELLIGENCE ENGINE                    │ │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌────────────────┐ │ │
│  │  │ Research  │ │ Profiler │ │ Brandbook│ │ Galleri        │ │ │
│  │  └────┬─────┘ └────┬─────┘ └────┬─────┘ └──────┬─────────┘ │ │
│  │       └─────────────┴────────────┴──────────────┘            │ │
│  │                          │                                   │ │
│  │  ┌───────────────────────┴──────────────────────────────┐   │ │
│  │  │          PRODUKSJONSPIPELINE                          │   │ │
│  │  │  Strategy → Angles → Copy → Visual → Compliance →   │   │ │
│  │  │  Critic → Quality Gate → Review-kø → Publiser        │   │ │
│  │  └───────────────────────┬──────────────────────────────┘   │ │
│  │                          │                                   │ │
│  │  ┌───────────────────────┴──────────────────────────────┐   │ │
│  │  │          LEARNING LOOP                                │   │ │
│  │  │  Ytelsesdata → DNA-tagging → Mønsterdeteksjon →      │   │ │
│  │  │  Playbook-oppdatering → Neste generering              │   │ │
│  │  └──────────────────────────────────────────────────────┘   │ │
│  └─────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  ┌──────────────────────┐  ┌───────────────────────────────────┐ │
│  │  MATRIXCORE ADMIN    │  │  VITA PURA ADS PORTAL (Partner)  │ │
│  │  Full systemtilgang  │  │  KPI, Kampanjer, Ads Builder,   │ │
│  │  Alle CI-faner       │  │  URL Builder, AI Analyse         │ │
│  └──────────────────────┘  └───────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

### 1.4 Designprinsipper

- **Admin (MatrixCORE):** Stone-palette (`stone-100` bakgrunn), flat KPI-kort, ingen `rounded-xl/lg/2xl/full`, ingen shadows, INGEN blå/rosa/lilla aksenter. Mørk `#1C1C1C`-panel kun for Orb AI og varslinger.
- **Partner Portal (Vita Pura):** Mørk `#0C0C0C` bakgrunn med gull `#D4AF37` aksenter. Vita Pura-logo i sidebar.
- **Storefront (Royal Tan):** Luksus-nordisk estetikk med `#1C1C1C`/`#0C0C0C` bakgrunn, gull `#D4AF37`/`#E5C76B`/`#C9A432`, Playfair Display serif.
- **Monetære verdier:** Alltid i hele kroner (NOK). `formatCurrency` deler IKKE med 100.

---

## 2. Arkitektur

### 2.1 Teknologistabel

| Lag | Teknologi |
|-----|-----------|
| **Frontend** | React 18 + TypeScript, Tailwind CSS, Framer Motion, Wouter (routing), TanStack Query, Radix UI, Tiptap (editor) |
| **Backend** | Node.js + Express, TypeScript |
| **Database** | PostgreSQL med Drizzle ORM |
| **AI** | Anthropic Claude (tekst), OpenAI gpt-image-1 (bilder), OpenAI Whisper/TTS (tale), ElevenLabs (norsk tale) |
| **Tracking** | Facebook Conversions API + Pixel, Google Ads API, egne piksel/klikk-endepunkter |
| **Lagring** | Replit Object Storage |
| **Video** | FFmpeg (server-side rendering), Ken Burns-effekt |
| **ML** | TensorFlow.js (visitor clustering, konverteringsprediksjon) |
| **E-post** | Resend API |
| **SMS** | Twilio API |

### 2.2 Mappestruktur

```
├── client/
│   ├── src/
│   │   ├── components/
│   │   │   ├── admin/                    # Admin-panelkomponenter
│   │   │   │   ├── KreativIntelligensTab.tsx   # CI 7-fane UI (1761 linjer)
│   │   │   │   ├── KreativtVerkstedTab.tsx     # 5-stegs produksjon
│   │   │   │   ├── AdCreativeStudioTab.tsx     # Annonsestudio
│   │   │   │   ├── AudiencesTab.tsx            # Målgrupper og segmenter
│   │   │   │   └── ...
│   │   │   ├── landing/                  # Storefront-seksjoner
│   │   │   └── ui/                       # Radix-baserte UI-komponenter
│   │   ├── pages/
│   │   │   ├── admin/
│   │   │   │   ├── index.tsx             # Admin layout + navigasjon
│   │   │   │   ├── PageStudio.tsx        # WYSIWYG sideeditor
│   │   │   │   └── ArticleStudio.tsx     # Artikkelredigerer
│   │   │   ├── partner/
│   │   │   │   ├── PartnerPortal.tsx     # Partner-portal hovedlayout
│   │   │   │   └── sections/             # Oversikt, Kampanjer, etc.
│   │   │   ├── landing/                  # Kampanjesider (VG, Solklar, etc.)
│   │   │   └── ...                       # Nettbutikksider
│   │   ├── hooks/
│   │   │   ├── useUtmCapture.ts          # UTM-parameter fanging
│   │   │   ├── useABTest.ts              # A/B-testing hook
│   │   │   └── useAnalytics.ts           # Analytics-sporing
│   │   └── lib/
│   │       └── fbTracking.ts             # Facebook Pixel-kall
│   └── index.html                        # OG/Twitter meta tags
│
├── server/
│   ├── engines/                          # AI Engine-moduler
│   │   ├── orchestrator.ts               # Pipeline-orkestrering
│   │   ├── model-router.ts              # AI-modell routing
│   │   ├── product-engine.ts            # Produktprofiladministrasjon
│   │   ├── brandbook-engine.ts          # Merkevareregler
│   │   ├── strategy-engine.ts           # Strategibrief-generering
│   │   ├── angle-engine.ts              # Vinkelgenerering
│   │   ├── copy-engine.ts               # Annonsetekst-produksjon
│   │   ├── visual-engine.ts             # Visuell planlegging
│   │   ├── compliance-engine.ts         # Regeloverholdelse (EFSA)
│   │   ├── critic-engine.ts             # Kvalitetsevaluering
│   │   ├── playbook-engine.ts           # Læringsloop-database
│   │   ├── analysis-engine.ts           # Ytelsesanalyse
│   │   └── brand-research-engine.ts     # Nettstedsskanning
│   ├── routes/
│   │   ├── creative-intelligence.ts     # Alle CI API-ruter
│   │   ├── ad-tracking.ts               # Piksel + klikk-tracking
│   │   ├── ads.ts                        # Annonsestudio-ruter
│   │   ├── marketing-platform.ts        # Plattformintegrasjoner
│   │   └── partner.ts                    # Partner Portal API
│   ├── services/
│   │   ├── ads-service.ts               # Annonseytelse + attribusjon
│   │   └── segment-service.ts           # Målgruppesegmentering
│   ├── scheduler/
│   │   ├── content-generation.ts        # Artikkelpipeline
│   │   └── marketing-jobs.ts            # Markedsførings-scheduler
│   ├── google-ads.ts                     # Google Ads API
│   ├── facebook.ts                       # Facebook CAPI
│   ├── creative-studio.ts               # Bildegenerering (gpt-image-1)
│   ├── prediction-engine.ts             # ML-prediksjon
│   ├── rfm-engine.ts                     # RFM-segmentering
│   └── seo-scorer.ts                     # SEO/GEO-scoring
│
├── shared/
│   └── schema/
│       ├── intelligence.ts               # CI-tabeller
│       ├── marketing.ts                  # Markedsføringstabeller
│       ├── orders.ts                     # Ordre + kundetabeller
│       ├── content.ts                    # Innholdstabeller
│       └── core.ts                       # Kjernetabeller
│
└── docs/
    └── CREATIVE-INTELLIGENCE-SYSTEM.md   # Denne filen
```

### 2.3 Kommunikasjonsflyt mellom komponenter

```
Frontend (React)
    │
    ├── TanStack Query ─────────► Express API (/api/*)
    │                                   │
    │                          ┌────────┴────────┐
    │                          │                 │
    │                    Routes Layer        Middleware
    │                    (creative-         (requireAdmin,
    │                     intelligence,     requirePartner)
    │                     ads, partner)
    │                          │
    │                    Storage Layer
    │                    (Drizzle ORM)
    │                          │
    │                    PostgreSQL DB
    │
    ├── Facebook Pixel ─────────► Meta Ads Platform
    │
    └── UTM Capture ─────────► sessionStorage
                                    │
                                    └── Sendes med ordredata → Server → Attribusjon
```

### 2.4 AI-modell routing

Systemet bruker en tier-basert modellrouter for å velge riktig AI-modell per oppgave:

| Tier | Modell | Max Tokens | Temperatur | Brukes til |
|------|--------|-----------|------------|------------|
| **reasoning** | claude-sonnet-4-20250514 | 4096 | 0.3 | Strategi, analyse, vinkler, kritikk, brand research |
| **fast** | claude-sonnet-4-20250514 | 2048 | 0.5 | Produkt, brandbook, kopi, compliance |
| **multimodal** | claude-sonnet-4-20250514 | 4096 | 0.3 | Visuelle planer |
| **default** | claude-sonnet-4-20250514 | 4096 | 0.3 | Fallback |

**Engine-til-tier mapping:**

| Engine | Tier | Begrunnelse |
|--------|------|-------------|
| strategy | reasoning | Kompleks resonnering for strategivalg |
| analysis | reasoning | Dyp mønsteranalyse av ytelsesdata |
| angle | reasoning | Kreativ vinkelutvikling krever logikk |
| critic | reasoning | Multi-dimensjonal kvalitetsevaluering |
| product | fast | Strukturert datautvinning |
| brandbook | fast | Regelekstraksjon fra kjente strukturer |
| copy | fast | Høy kreativitet, rask iterasjon |
| compliance | fast | Regelbasert sjekk med AI-støtte |
| visual | multimodal | Visuell planlegging med bildeforståelse |

---

## 3. Datamodell

### 3.1 Intelligence-tabeller (`shared/schema/intelligence.ts`)

#### 3.1.1 `products`

Sentral produkttabell.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| name | text | Nei | — | Produktnavn |
| slug | text | Nei | — | URL-vennlig identifikator (unik) |
| description | text | Ja | — | Detaljert beskrivelse |
| economicsId | varchar | Ja | — | FK → `product_economics.id` |
| status | text | Nei | `"active"` | `active` / `archived` |
| createdAt | timestamp | Nei | `now()` | |
| updatedAt | timestamp | Nei | `now()` | |

**Indekser:** `products_slug_idx` (slug)

---

#### 3.1.2 `product_profiles`

Detaljert markedsføringsinformasjon per produkt.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| productId | varchar | Nei | — | FK → `products.id` |
| summary | text | Ja | — | Overordnet oppsummering |
| usps | jsonb | Ja | `[]` | Array: unike salgsargumenter |
| allowedClaims | jsonb | Ja | `[]` | Array: lovlige markedsføringspåstander |
| forbiddenClaims | jsonb | Ja | `[]` | Array: forbudte påstander (EFSA) |
| audiences | jsonb | Ja | `[]` | Array: målgrupper |
| objections | jsonb | Ja | `[]` | Array: vanlige innvendinger |
| purchaseDrivers | jsonb | Ja | `[]` | Array: kjøpsdrivere |
| visualPriorityRule | text | Ja | — | Regel for visuell hierarki |
| ingredients | jsonb | Ja | — | `[{ name, amount }]` |
| priceInfo | jsonb | Ja | — | `{ price, currency }` |
| version | integer | Ja | `1` | Profilversjon |
| createdAt | timestamp | Nei | `now()` | |
| updatedAt | timestamp | Nei | `now()` | |

**Indekser:** `product_profiles_product_idx` (productId)

---

#### 3.1.3 `brandbooks`

Container for merkevarens visuell identitet og retningslinjer.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| productId | varchar | Ja | — | FK → `products.id` |
| name | text | Nei | — | Brandbook-navn |
| version | integer | Ja | `1` | Versjonsnummer |
| createdAt | timestamp | Nei | `now()` | |
| updatedAt | timestamp | Nei | `now()` | |

**Indekser:** `brandbooks_product_idx` (productId)

---

#### 3.1.4 `brand_rules`

Spesifikke regler knyttet til en brandbook.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| brandbookId | varchar | Nei | — | FK → `brandbooks.id` |
| category | text | Nei | — | Kategori: `tone`, `colors`, `typography`, `claims`, `visual`, `product` |
| ruleType | text | Nei | — | Regeltype: `primary_colors`, `font_family`, `forbidden_claims` osv. |
| value | jsonb | Nei | — | Regelverdi (struktur varierer per type) |
| priority | integer | Ja | `0` | Prioritetsrekkefølge |
| platformException | text | Ja | — | Plattform-spesifikk unntak |
| createdAt | timestamp | Nei | `now()` | |

**Indekser:** `brand_rules_brandbook_idx`, `brand_rules_category_idx`

**Eksempel brand_rules verdier:**

```json
// Kategori: "tone", RuleType: "voice_attributes"
{ "attributes": ["premium", "selvtillit", "naturlig", "vitenskapelig"] }

// Kategori: "colors", RuleType: "primary_colors"
{ "colors": ["#1C1C1C", "#D4AF37", "#F5F0E8"] }

// Kategori: "claims", RuleType: "forbidden_claims"
{ "claims": ["kurerer", "behandler", "medisinsk", "før og etter"] }

// Kategori: "product", RuleType: "product_top_rule"
{ "enabled": true, "description": "Produktet skal alltid vises øverst i bildet" }
```

---

#### 3.1.5 `creative_dna`

Atomær nedbrytning av kreative elementer med ytelseskobling.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| variantId | varchar | Ja | — | FK → `ad_creative_variants.id` |
| hook | text | Ja | — | Primær oppmerksomhetsgriper |
| trigger | text | Ja | — | Psykologisk trigger |
| tone | text | Ja | — | Kreativ tone |
| formatPattern | text | Ja | — | Annonseformat/struktur |
| ctaType | text | Ja | — | CTA-type: `soft` / `hard` |
| funnelStage | text | Ja | — | `cold` / `warm` / `hot` |
| platform | text | Ja | — | Annonseplattform |
| visualPriority | text | Ja | — | Primært visuelt element |
| productProminenceScore | real | Ja | — | 0.0–1.0: Hvor synlig produktet er |
| educationVsDirectScore | real | Ja | — | 0.0–1.0: Utdanning vs direkte salg |
| trustVsAspirationScore | real | Ja | — | 0.0–1.0: Tillit vs aspirasjon |
| performanceData | jsonb | Ja | — | Rå ytelsesmetrikker |
| createdAt | timestamp | Nei | `now()` | |
| updatedAt | timestamp | Nei | `now()` | |

**Obligatoriske DNA-tagger ved tagging:**
`hook`, `trigger`, `tone`, `format_pattern`, `cta_type`, `funnel_stage`, `platform`, `visual_priority`, `product_prominence_score`, `education_vs_direct_score`, `trust_vs_aspiration_score`

**Indekser:** `creative_dna_variant_idx`, `creative_dna_hook_idx`, `creative_dna_platform_idx`, `creative_dna_funnel_idx`

---

#### 3.1.6 `product_playbooks`

Læringsloop-databasen: akkumulert kunnskap om hva som fungerer.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| productId | varchar | Nei | — | FK → `products.id` |
| winningPatterns | jsonb | Ja | `[]` | `[{ pattern, evidence, score }]` |
| losingPatterns | jsonb | Ja | `[]` | `[{ pattern, evidence, score }]` |
| hookRankings | jsonb | Ja | `[]` | `[{ hook, avgCtr, avgRoas, sampleSize }]` |
| toneRankings | jsonb | Ja | `[]` | `[{ tone, avgCtr, avgRoas, sampleSize }]` |
| platformInsights | jsonb | Ja | — | Platform-spesifikk statistikk |
| lastUpdatedFrom | text | Ja | — | Kilde for siste oppdatering |
| createdAt | timestamp | Nei | `now()` | |
| updatedAt | timestamp | Nei | `now()` | |

**Indekser:** `product_playbooks_product_idx`

**Eksempel winningPatterns:**
```json
[
  {
    "pattern": "hook:Visste du at 73% av norske kvinner...",
    "evidence": "3 varianter, avg ROAS 4.2 vs global 2.1",
    "score": 200
  },
  {
    "pattern": "tone:educational",
    "evidence": "5 varianter, avg CTR 3.1% vs global 1.8%",
    "score": 172
  }
]
```

---

#### 3.1.7 `strategy_briefs`

AI-genererte kampanjestrategier.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| productId | varchar | Ja | — | FK → `products.id` |
| goal | text | Nei | — | Strategisk mål |
| funnelStage | text | Nei | — | `cold` / `warm` / `hot` |
| primaryHook | text | Ja | — | Primær hook-strategi |
| secondaryHooks | jsonb | Ja | `[]` | Alternative hooks |
| testVariables | jsonb | Ja | `[]` | Variabler å teste |
| fixedVariables | jsonb | Ja | `[]` | Faste elementer |
| recommendedFormats | jsonb | Ja | `[]` | Anbefalte annonseformat |
| targetAudience | text | Ja | — | Målgruppe |
| toneDirective | text | Ja | — | Toneinstruks |
| briefJson | jsonb | Ja | — | Komplett strukturert brief |
| status | text | Nei | `"draft"` | `draft` / `active` / `completed` |
| createdAt | timestamp | Nei | `now()` | |
| updatedAt | timestamp | Nei | `now()` | |

**Indekser:** `strategy_briefs_product_idx`, `strategy_briefs_status_idx`

---

#### 3.1.8 `test_hypotheses`

Testbare hypoteser utledet fra strategibriefs.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| strategyBriefId | varchar | Ja | — | FK → `strategy_briefs.id` |
| hypothesis | text | Nei | — | "Hook A overgår Hook B" |
| variable | text | Nei | — | Testvariabel |
| expectedOutcome | text | Ja | — | Forventet resultat |
| actualOutcome | text | Ja | — | Faktisk resultat |
| status | text | Nei | `"pending"` | `pending` / `testing` / `confirmed` / `rejected` |
| confidenceScore | real | Ja | — | 0.0–1.0 |
| createdAt | timestamp | Nei | `now()` | |
| updatedAt | timestamp | Nei | `now()` | |

---

#### 3.1.9 `llm_runs`

Logg over alle AI-modellkall.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| engine | text | Nei | — | Motor-navn (angle, copy, etc.) |
| model | text | Nei | — | Modellnavn (claude-sonnet-4-20250514) |
| inputTokens | integer | Ja | `0` | Input-tokens |
| outputTokens | integer | Ja | `0` | Output-tokens |
| durationMs | integer | Ja | `0` | Varighet i millisekunder |
| status | text | Nei | `"success"` | `success` / `error` |
| error | text | Ja | — | Feilmelding |
| metadata | jsonb | Ja | — | Kontekstdata |
| createdAt | timestamp | Nei | `now()` | |

---

#### 3.1.10 `orchestration_runs`

Pipeline-kjøringslogg.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| pipelineType | text | Nei | — | `creative_generation` / `campaign_analysis` / `product_analysis` |
| status | text | Nei | `"running"` | `running` / `completed` / `failed` |
| steps | jsonb | Ja | `[]` | `[{ engine, status, durationMs?, error? }]` |
| inputData | jsonb | Ja | — | Pipeline input |
| outputData | jsonb | Ja | — | Pipeline output |
| totalDurationMs | integer | Ja | — | Total varighet |
| error | text | Ja | — | Feilmelding |
| createdAt | timestamp | Nei | `now()` | |
| completedAt | timestamp | Ja | — | Ferdigtidspunkt |

---

#### 3.1.11 `brand_gallery_assets`

Mediebibliotek for merkevare-assets.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| productId | varchar | Ja | — | FK → `products.id` |
| category | text | Nei | `"other"` | Asset-kategori |
| name | text | Nei | — | Filnavn/beskrivelse |
| url | text | Nei | — | Offentlig URL |
| objectPath | text | Ja | — | Object Storage-sti |
| mimeType | text | Ja | — | MIME-type |
| fileSize | integer | Ja | — | Filstørrelse i bytes |
| width | integer | Ja | — | Bredde i piksler |
| height | integer | Ja | — | Høyde i piksler |
| tags | jsonb | Ja | `[]` | Array: søkbare tagger |
| metadata | jsonb | Ja | — | Ekstra metadata |
| sortOrder | integer | Ja | `0` | Sorteringsrekkefølge |
| createdAt | timestamp | Nei | `now()` | |

---

#### 3.1.12 `brand_research_scans`

Resultater fra AI-drevet nettstedsskanning.

| Kolonne | Type | Null | Default | Beskrivelse |
|---------|------|------|---------|-------------|
| id | varchar | Nei | `gen_random_uuid()` | Primærnøkkel |
| productId | varchar | Ja | — | FK → `products.id` |
| domain | text | Nei | — | Domene som ble skannet |
| pages | jsonb | Ja | `[]` | Skannede sidemeta |
| extractedTexts | jsonb | Ja | `[]` | Overskrifter, avsnitt, CTAer per side |
| extractedImages | jsonb | Ja | `[]` | Bilder funnet |
| brandVoiceAnalysis | jsonb | Ja | — | Dybdeanalyse: tone, fargpalett, typografi |
| status | text | Nei | `"pending"` | `pending` / `completed` / `failed` |
| error | text | Ja | — | Feilmelding |
| createdAt | timestamp | Nei | `now()` | |
| completedAt | timestamp | Ja | — | Ferdigtidspunkt |

---

### 3.2 Marketing-tabeller (`shared/schema/marketing.ts`)

#### Annonseinfrastruktur

| Tabell | Beskrivelse | Nøkkelkolonner |
|--------|-------------|----------------|
| `ad_platform_connections` | Tilkoblinger til Meta/Google | platform, accessToken, refreshToken, accountId |
| `ad_campaigns` | Kampanjer | name, platform, status, budget, startDate, endDate |
| `ad_sets` | Annonsesett | campaignId, name, targeting, budget |
| `ad_creatives` | Kreative maler | campaignId, copyFramework, aiGenerationPrompt |
| `ad_creative_variants` | Individuelle annonservarianter | creativeId, headline, primaryText, utmContent, impressions, clicks, spend, conversions, revenue, roas, cpa, ctr |
| `ad_performance_snapshots` | Tidsserie-ytelse | variantId, date, impressions, clicks, spend, conversions, revenue |
| `ad_level_performance` | Ekstern plattformdata | platform, adName, impressions, clicks, spend |
| `ad_spend` | Budsjettsporing | campaignId, date, amount |

#### Event-tracking

| Tabell | Beskrivelse | Nøkkelkolonner |
|--------|-------------|----------------|
| `impression_events` | Piksel-visninger | variantId, ip, userAgent, referrer, publisherDomain |
| `click_events` | Klikk-hendelser | variantId, ip, userAgent, referrer, landingUrl |

#### Eksperimenter

| Tabell | Beskrivelse | Nøkkelkolonner |
|--------|-------------|----------------|
| `marketing_experiments` | A/B-tester | name, type, hypothesis, status, startDate |
| `experiment_results` | Testresultater | experimentId, variantName, impressions, conversions |
| `experiment_insights` | AI-genererte innsikter | experimentId, insight, confidence |

---

### 3.3 Ordre- og kundetabeller (`shared/schema/orders.ts`)

| Tabell | Beskrivelse | Nøkkelkolonner |
|--------|-------------|----------------|
| `customers` | Kundeprofiler | phone, email, totalOrders, totalRevenue, clv, rfmSegment, firstUtmSource, lastUtmSource |
| `orders` | Bestillinger | customerId, orderValue, status, utmSource, utmMedium, utmCampaign, utmContent, utmId |
| `visitor_profiles` | Besøksprofiler | sessionId, scrollDepth, timeOnPage, deviceType, conversionProbability |
| `abandoned_carts` | Forlatte handlekurver | phone, email, step, cartValue |
| `touchpoints` | Kontaktpunkter | customerId, channel, action, metadata |

**Ordrestatusregler for omsetning:**
Teller ALLE ordrer UNNTATT: `cancelled`, `refunded`, `fraud_held`, `failed`, `woo_failed`, `woo_failed_permanent`. CLV = totalRevenue.

---

## 4. AI Engine-arkitektur

### 4.1 Oversikt

Systemet bruker 12 spesialiserte AI-motorer som samarbeider gjennom en orkestrator:

```
                    ┌─────────────────┐
                    │  ORCHESTRATOR   │
                    │  (Dirigent)     │
                    └────────┬────────┘
                             │
         ┌───────────────────┼───────────────────┐
         │                   │                   │
    ┌────┴────┐        ┌─────┴─────┐       ┌────┴────┐
    │RESEARCH │        │ STRATEGY  │       │ANALYSIS │
    │ PHASE   │        │  PHASE    │       │ PHASE   │
    │         │        │           │       │         │
    │Research │        │Strategy   │       │Analysis │
    │Engine   │        │Engine     │       │Engine   │
    └────┬────┘        └─────┬─────┘       └────┬────┘
         │                   │                   │
         ▼                   ▼                   ▼
    ┌─────────┐        ┌─────────┐        ┌──────────┐
    │Brandbook│        │  ANGLE  │        │ PLAYBOOK │
    │Engine   │        │ ENGINE  │        │ ENGINE   │
    └─────────┘        └────┬────┘        └──────────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
         ┌────┴────┐  ┌────┴────┐  ┌─────┴─────┐
         │  COPY   │  │ VISUAL  │  │COMPLIANCE │
         │ ENGINE  │  │ ENGINE  │  │  ENGINE   │
         └────┬────┘  └────┬────┘  └─────┬─────┘
              │            │             │
              └─────┬──────┘             │
                    │                    │
              ┌─────┴─────┐             │
              │  CRITIC   │◄────────────┘
              │  ENGINE   │
              └───────────┘
```

### 4.2 Product Engine

**Fil:** `server/engines/product-engine.ts`  
**Tier:** fast  
**Formål:** Administrerer produktprofiler og tekniske spesifikasjoner.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `buildProductProfile` | Rå produktkonfig | `InsertProductProfile` | Mapper rådata til USPer, påstander, målgrupper |
| `inferUSPs` | Produktkonfig | `string[]` | Utleder unike salgsargumenter |
| `inferClaims` | Produktkonfig | `{ allowed, forbidden }` | Klassifiserer påstander etter EFSA |
| `inferObjections` | Produktkonfig | `string[]` | Identifiserer vanlige innvendinger |
| `seedRoyalTanProfile` | (ingen) | `{ product, profile }` | Oppretter/finner Royal Tan i databasen |

---

### 4.3 Brandbook Engine

**Fil:** `server/engines/brandbook-engine.ts`  
**Tier:** fast  
**Formål:** Ekstraherer og validerer merkevareregler.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `extractBrandRules` | Produktprofil, research-data | `BrandRule[]` | Genererer regler fra research-skanning |
| `validateAgainstRules` | Tekst, regler | `ValidationResult` | Sjekker om innhold følger reglene |

---

### 4.4 Strategy Engine

**Fil:** `server/engines/strategy-engine.ts`  
**Tier:** reasoning  
**Formål:** Genererer kampanjestrategier og testbare hypoteser.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `buildStrategyBrief` | Mål, funnel-steg, profil, regler, playbook | `InsertStrategyBrief` | Velger hooks, testvariabler, formater basert på funnel-steg |
| `generateHypotheses` | StrategyBrief | `InsertTestHypothesis[]` | Genererer testbare antagelser |
| `generateStrategyBrief` | Produktslug, mål | `LearningLoopStrategyBrief` | AI-drevet brief med Playbook-integrasjon |
| `buildStrategyContext` | Brief | `string` | Konverterer brief til lesbar kontekst for andre motorer |

**Funnel-steg logikk:**
- **Cold (TOFU):** Utdanning, bevissthet, brede hooks, myk CTA
- **Warm (MOFU):** Sammenligning, sosial proof, middels CTA
- **Hot (BOFU):** Tilbud, urgency, sterk CTA, konverteringsfokus

---

### 4.5 Angle Engine

**Fil:** `server/engines/angle-engine.ts`  
**Tier:** reasoning  
**Formål:** Genererer og scorer kreative markedsføringsvinkler.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `generateAngles` | Produktprofil, brief, regler | `GeneratedAngle[]` (7 stk) | AI-genererer 7 strategiske vinkler |
| `scoreAngles` | Vinkler | `GeneratedAngle[]` (sortert) | Sorterer etter predikert ytelse |
| `classifyAngles` | Vinkler | `GeneratedAngle[]` (klassifisert) | Tilegner funnel-steg og emosjonell vekt |

**Hook-kategorier:**
`aspiration`, `social_proof`, `education`, `ugc`, `urgency`, `comparison`, `transformation`, `science`, `seasonal`, `trend`

**AI-prompt inneholder:**
- Produktprofil med USPer og ingredienser
- Strategibrief med mål og målgruppe
- Merkevareregler (tone, forbudte påstander)
- Ytelsesmønstre fra Playbook
- EFSA-compliance krav

---

### 4.6 Copy Engine

**Fil:** `server/engines/copy-engine.ts`  
**Tier:** fast  
**Formål:** Produserer plattformspesifikk annonsetekst.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `generatePlatformCopy` | Vinkel, plattformer, tone, funnel | `Record<platform, CopySet>` | Genererer headlines, primærtekst, CTA per plattform |
| `rewriteCopy` | Tekst, instruksjon | `string` | AI-drevet omskriving |
| `compressCopy` | Tekst, maxChars | `string` | Komprimerer til tegngrense |
| `classifyCopy` | Tekst-felter | `{ hasHook, hasCTA, sentiment }` | Heuristisk klassifisering |

**Plattformspesifikke regler:**
- **Meta (Facebook/Instagram):** Headline ≤40 tegn, primærtekst ≤125 tegn (ideell), CTA-knapp
- **VG/Schibsted Native:** Overskrift ≤70 tegn, ingress, native-stil
- **TikTok:** Uformell tone, korte setninger, emoji-vennlig
- **Google Ads:** Headline ≤30 tegn × 3, description ≤90 tegn × 2

---

### 4.7 Visual Engine

**Fil:** `server/engines/visual-engine.ts`  
**Tier:** multimodal  
**Formål:** Planlegger visuell identitet for annonser.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `selectHeroAsset` | Vinkel, mediebibliotek | `HeroAsset` | Velger beste bilde/video basert på vinkelens hook-kategori |
| `buildScenePlan` | Vinkel | `ScenePlan` | Definerer stemning, lys, bakgrunn |
| `buildLayoutPlan` | Vinkel, plattform | `LayoutPlan` | Posisjonerer produkt, tekst, CTA |
| `enforceProductTop` | VisualPlan | `VisualPlan` | Tvinger produkt til topp av rammen |
| `buildVisualPlan` | Vinkel, plattform | `VisualPlan` | Orkesterer asset+scene+layout |

**Visuell moodmapping per hook-kategori:**
| Hook-kategori | Stemning | Lys | Bakgrunn |
|---------------|----------|-----|----------|
| aspiration | Luksuriøs, drømmende | Myk gyllen glød | Marmor, silke |
| social_proof | Relaterbar, varm | Naturlig dagslys | Hverdagslig, hjemlig |
| education | Ren, profesjonell | Klinisk hvitt | Laboratorium, natur |
| ugc | Autentisk, upolert | Telefonkamera-aktig | Selfie-stil |
| science | Futuristisk, presis | Blå-hvitt | Molekyler, teknisk |

**Kreativt Verksted-regel:** AI genererer ALDRI produktet. Ekte produktfoto overlayeres på AI-genererte scener.

---

### 4.8 Compliance Engine

**Fil:** `server/engines/compliance-engine.ts`  
**Tier:** fast  
**Formål:** Sikrer overholdelse av EFSA-regler og plattformpolitikk.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `runClaimsCheck` | Tekster, produktregler | `ComplianceWarning[]` | Sjekker mot EFSA-forbudte mønstre |
| `runPolicyCheck` | Tekster, plattform | `ComplianceWarning[]` | Sjekker plattformspesifikke regler |
| `generateSafeRewrite` | Tekst, advarsel | `string` | AI-omskriver problematisk tekst |
| `runFullComplianceCheck` | Tekster, regler, plattform | `ComplianceResult` | Komplett sjekk med score 0-100 |

**EFSA-forbudte mønstre (utdrag):**
- "kurerer", "behandler", "helbreder"
- "før og etter", "garantert resultat"
- "medisinsk", "klinisk bevist" (uten referanse)
- "erstatter solkrem", "UV-beskyttelse"

**Plattformspesifikke regler:**
- **Meta:** Forbudt: "før og etter"-tekst, helsepåstander i overskrift
- **TikTok:** Forbudt: inntak-instruksjoner, medisinske råd
- **Google:** Forbudt: superlativ uten bevis ("best i test")

---

### 4.9 Critic Engine

**Fil:** `server/engines/critic-engine.ts`  
**Tier:** reasoning  
**Formål:** Multi-dimensjonal kvalitetsevaluering av kreativt innhold.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `detectGenericOutput` | Tekst-felter | `{ isGeneric, genericityScore, genericPhrases }` | Finner klisjeer og generisk innhold |
| `scoreHookStrength` | Tekst-felter | `number (0-100)` | Evaluerer hook-kvalitet (spørsmål, tall, stop-ord) |
| `scoreFunnelFit` | Tekst, funnel-steg | `number (0-100)` | Sjekker om teksten matcher funnel-intensjon |
| `suggestImprovements` | Tekster, vinkel, funnel | `string[]` | AI-genererte forbedringsforslag |
| `runFullCritic` | Tekster, vinkel, funnel, plattform | `CriticResult` | Komplett kvalitetsrapport |

**CriticResult-struktur:**
```typescript
{
  overallScore: number;        // 0-100
  hookStrength: number;        // 0-100
  genericityScore: number;     // 0-100 (lavere = bedre)
  funnelFit: number;           // 0-100
  verdict: 'excellent' | 'good' | 'needs_work' | 'poor';
  weaknesses: string[];
  suggestions: string[];
}
```

---

### 4.10 Playbook Engine

**Fil:** `server/engines/playbook-engine.ts`  
**Tier:** (database-operasjoner, ingen AI)  
**Formål:** Vedlikeholder og oppdaterer produktets læringsloop-database.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `applyPlaybookUpdate` | AnalysisResult, productSlug | `boolean` | Merger nye vinner/taper-mønstre inn i eksisterende playbook |
| `getPlaybook` | productSlug | `ProductPlaybook` | Henter playbook for et produkt |

**Merging-logikk:**
- Nye vinnermønstre legges til `winningPatterns` (deduplisert)
- Nye tapermønstre legges til `doNotRepeat`
- `hookRankings` og `toneRankings` oppdateres med nye gjennomsnitt
- `platformInsights` akkumulerer plattformspesifikke data

---

### 4.11 Analysis Engine

**Fil:** `server/engines/analysis-engine.ts`  
**Tier:** reasoning  
**Formål:** Detekterer vinner- og tapermønstre fra ytelsesdata.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `mapPerformanceToDNA` | Annonservarianter | `CreativeDNA[]` | Dekomponerer varianter til DNA-tagger |
| `detectWinningPatterns` | DNA + ytelsesdata | `WinningPattern[]` | Finner trekk med >10% over gjennomsnittlig ROAS |
| `detectFailurePatterns` | DNA + ytelsesdata | `FailurePattern[]` | Finner trekk med ROAS <1.0 og >100 NOK spend |
| `runFullAnalysis` | KampanjeId/ProductSlug | `AnalysisResult` | Komplett analyse med mønstre og anbefalinger |

**Vinnermønster-kriterier:**
- Gjennomsnittlig ROAS for trekket er >10% høyere enn globalt gjennomsnitt
- Minimum 2 forekomster
- Score = `(avgPatternRoas / avgGlobalRoas) * 100`

**Tapermønster-kriterier:**
- Gjennomsnittlig ROAS < 1.0
- Minimum 2 forekomster med >100 NOK spend
- Score = `(1 - avgPatternRoas) * 100`

**Tone-klassifisering (regex):**
- `educational` → "forskning", "bevist", "studie", "vitamin"
- `promotional` → "rabatt", "tilbud", "gratis", "spar"
- `emotional` → "drøm", "føl", "elsker", "fantastisk"
- `urgency` → "nå", "snart", "begrenset", "siste sjanse"

---

### 4.12 Brand Research Engine

**Fil:** `server/engines/brand-research-engine.ts`  
**Tier:** reasoning  
**Formål:** Skanner nettsteder og analyserer merkevareidentitet.

| Funksjon | Input | Output | Beskrivelse |
|----------|-------|--------|-------------|
| `crawlDomain` | Domene-URL | `{ pages, texts, images }` | Henter og parser HTML fra opptil 10 sider |
| `analyzeBrandVoice` | Utdratte tekster | `BrandVoiceAnalysis` | AI-analyserer tone, stil, verdier |
| `runBrandResearch` | Domene, produktId | `BrandResearchScan` | Full research-flyt med lagring |
| `applyToBrandbook` | ScanId, brandbookId | `BrandRule[]` | Konverterer research til brandbook-regler |

**BrandVoiceAnalysis-struktur:**
```json
{
  "toneWords": ["premium", "naturlig", "vitenskapelig"],
  "voiceStyle": "autoritativ men varm",
  "colorPalette": ["#1C1C1C", "#D4AF37", "#F5F0E8"],
  "typography": { "headings": "Playfair Display", "body": "Inter" },
  "keyMessages": ["Skjønnhet innenfra", "Naturlig gylden glød"],
  "targetAudienceInferred": "Kvinner 25-55, helse- og skjønnhetsbevisste",
  "competitivePositioning": "Premium/luksus i et marked dominert av budsjettmerker"
}
```

**Sikkerhetsadvarsel:** `crawlDomain` henter vilkårlige URLer — krever blokkering av private IP-er/localhost (SSRF-beskyttelse).

---

### 4.13 Orchestrator

**Fil:** `server/engines/orchestrator.ts`  
**Formål:** Dirigerer alle motorer gjennom multi-stegs pipelines.

#### Pipeline 1: Kreativ generering (`runFullPipeline`)

```
Input:
├── productProfile    (ProductProfile)
├── brandRules        (BrandRule[])
├── strategyBrief     (StrategyBrief)
├── mediaLibrary      (GalleryAsset[])
└── performancePatterns (optional)

Steg:
1. Angle Phase     → Generer 7 vinkler, scorer og klassifiser
2. Seleksjon       → Velg topp 3 (eller spesifiserte IDs)
3. For hver vinkel:
   a. Copy Phase       → Plattformspesifikk tekst
   b. Visual Phase     → Scene + layout plan
   c. Compliance Phase → EFSA + plattformsjekk
   d. Critic Phase     → Kvalitetsevaluering
   e. DNA Building     → Metadata-ekstraksjon

Output:
├── angles           (alle 7 genererte)
├── selectedAngles   (topp 3 valgte)
├── variants[]       (per vinkel: copy, visual, compliance, critic, DNA)
└── summary          (totalVarianter, compliancePassRate, avgScores)
```

#### Pipeline 2: Kampanjeanalyse (`runCampaignAnalysisFlow`)

```
Input: campaignId, productSlug?

Steg:
1. Hent alle varianter for kampanjen
2. Kjør runFullAnalysis (DNA-mapping, mønsterdeteksjon)
3. Kjør applyPlaybookUpdate (merge inn nye mønstre)
4. Lagre resultater i analysisRuns

Output: analysisRunId, analysis, playbookUpdated
```

#### Pipeline 3: Produktanalyse (`runProductAnalysisFlow`)

```
Input: productSlug

Steg:
1. Hent alle varianter for produktet (på tvers av kampanjer)
2. Kjør runFullAnalysis
3. Oppdater produktets playbook

Output: analysisRunId, analysis, playbookUpdated
```

---

## 5. Pipeline-workflows

### 5.1 Kreativ produksjonsflyt (hovedworkflow)

```
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐ │
│  │1. RESEARCH│───►│2. PROFIL │───►│3. BRAND- │───►│4. STRATE-│ │
│  │           │    │          │    │   BOOK   │    │   GIBRIEF│ │
│  │Skann nett-│    │Opprett   │    │Definer   │    │AI genere-│ │
│  │sted, ana- │    │produkt-  │    │visuelle  │    │rer kam-  │ │
│  │lyser tone │    │profil med│    │og tonale  │    │panjestra-│ │
│  │og identit.│    │USPer,    │    │regler    │    │tegi med  │ │
│  │           │    │påstander │    │          │    │hypoteser │ │
│  └──────────┘    └──────────┘    └──────────┘    └────┬─────┘ │
│                                                       │        │
│  ┌────────────────────────────────────────────────────┘        │
│  │                                                             │
│  ▼                                                             │
│  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐ │
│  │5. VINKLER│───►│6. KOPI   │───►│7. VISUELL│───►│8. COMPLI-│ │
│  │          │    │          │    │          │    │   ANCE   │ │
│  │7 kreative│    │Plattform-│    │Scene +   │    │EFSA +    │ │
│  │vinkler   │    │spesifikk │    │Layout +  │    │plattform-│ │
│  │genereres │    │tekst per │    │Hero asset│    │sjekk     │ │
│  │og scores │    │vinkel    │    │velges    │    │          │ │
│  └──────────┘    └──────────┘    └──────────┘    └────┬─────┘ │
│                                                       │        │
│  ┌────────────────────────────────────────────────────┘        │
│  │                                                             │
│  ▼                                                             │
│  ┌──────────┐    ┌──────────┐    ┌──────────┐                 │
│  │9. KRITIKK│───►│10. DNA   │───►│11. REVIEW│                │
│  │          │    │          │    │          │                 │
│  │Kvalitets-│    │Tagg med  │    │Admin god-│                 │
│  │evaluering│    │hook, tone│    │kjenner   │                 │
│  │+ forbed- │    │trigger,  │    │eller     │                 │
│  │ringsforsl│    │funnel etc│    │avviser   │                 │
│  └──────────┘    └──────────┘    └──────────┘                 │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

**Detaljert steg-for-steg:**

1. **Research** — Skann betakaroten.plus (eller konkurrent). AI analyserer tone, farger, typografi, nøkkelbudskap.
2. **Produktprofil** — Opprett/oppdater produktprofil med ingredienser, USPer, lovlige/forbudte påstander, målgrupper.
3. **Brandbook** — Definer regler for primærfarger (#1C1C1C, #D4AF37), typografi (Playfair Display), tone (premium, naturlig), og produktregler (produkt alltid øverst).
4. **Strategibrief** — AI genererer kampanjestrategi basert på profil + playbook. Velger funnel-steg, primær-hook, testvariabler.
5. **Vinkler** — 7 kreative vinkler genereres (aspiration, social_proof, education, ugc, urgency, comparison, science). Scores og klassifiseres.
6. **Kopi** — For topp 3 vinkler: generer plattformspesifikk tekst (Meta headline, primærtekst, CTA; VG overskrift, ingress; Google headlines + descriptions).
7. **Visuell** — Scene-plan (stemning, lys, bakgrunn), layout-plan (produktplassering, tekstposisjon), og hero-asset valg fra galleri.
8. **Compliance** — EFSA-sjekk (ingen medisinske påstander), plattformsjekk (Meta: ingen "før og etter"), automatisk omskriving av problemer.
9. **Kritikk** — Hook-styrke (0-100), generisitetssjekk, funnel-fit, og AI-forbedringsforslag.
10. **DNA-tagging** — Alle 11 obligatoriske tagger tilordnes: hook, trigger, tone, format_pattern, cta_type, funnel_stage, platform, visual_priority, product_prominence_score, education_vs_direct_score, trust_vs_aspiration_score.
11. **Review** — Admin ser ferdig variant med tekst, visuell plan, compliance-score, og kritikk-score. Godkjenner, redigerer, eller avviser.

---

### 5.2 Learning Loop (selvlærende feedback-syklus)

```
┌───────────────────────────────────────────────────────────────┐
│                    LEARNING LOOP                               │
│                                                               │
│  ┌──────────┐                              ┌──────────┐      │
│  │ PUBLISER  │──── Annonse live ──────────►│ TRACKING │      │
│  │ annonse   │                              │ Piksel,  │      │
│  └──────────┘                              │ UTM, klikk│      │
│       ▲                                     └────┬─────┘      │
│       │                                          │            │
│       │                                          ▼            │
│  ┌────┴──────┐                              ┌──────────┐      │
│  │ GENERER   │                              │ATTRIBU-  │      │
│  │ ny runde  │                              │SJON      │      │
│  │ med Play- │                              │Matcher   │      │
│  │ book-data │                              │ordrer til│      │
│  └────┬──────┘                              │varianter │      │
│       │                                     └────┬─────┘      │
│       │                                          │            │
│       │                                          ▼            │
│  ┌────┴──────┐                              ┌──────────┐      │
│  │ PLAYBOOK  │◄─── Merger mønstre ─────────│ ANALYSE  │      │
│  │ OPPDATER- │                              │ DNA-tag- │      │
│  │ ING       │                              │ ging +   │      │
│  │ Winning + │                              │ mønster- │      │
│  │ doNotRep. │                              │ deteksjon│      │
│  └───────────┘                              └──────────┘      │
│                                                               │
└───────────────────────────────────────────────────────────────┘
```

**Detaljert Learning Loop-steg:**

1. **Publisering** — Godkjent variant går live på Meta/VG/Google/TikTok.
2. **Tracking** — Piksel sporer visninger, klikk-redirect logger klikk, UTM-parametre fanges i brukerens sessionStorage.
3. **Attribusjon** — `syncPerformanceData` matcher ordrer mot varianter via `utm_content`/`utm_id`. Beregner ROAS, CPA, CTR.
4. **Analyse** — `runFullAnalysis` bryter ned ytelsesdata til DNA-trekk. `detectWinningPatterns` finner trekk med >10% over snitt. `detectFailurePatterns` finner tapere.
5. **Playbook-oppdatering** — `applyPlaybookUpdate` merger inn nye vinner/taper-mønstre. `winningHooks` + `doNotRepeat`-lister oppdateres.
6. **Ny generering** — Neste `runFullPipeline` tar Playbook som input. Angle Engine bruker vinnermønstre som veiledning og unngår `doNotRepeat`-mønstre.

---

### 5.3 Brand Research Workflow

```
Admin: "Skann betakaroten.plus"
         │
         ▼
┌──────────────────┐
│ crawlDomain()    │ Henter HTML fra opptil 10 sider
│ Parser tekst,    │ Ekstraherer overskrifter, avsnitt, CTAer, bilder
│ bilder, metadata │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│ analyzeBrandVoice│ AI analyserer all tekst for:
│ ()               │ - Tone-ord (premium, naturlig, vitenskapelig)
│                  │ - Voice-stil (autoritativ, varm, ekspert)
│                  │ - Fargepalett (ekstrahert fra bilder/CSS)
│                  │ - Typografi (identifiserer fonter)
│                  │ - Nøkkelbudskap
│                  │ - Målgruppe (inferert)
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│ Lagre i          │ brand_research_scans tabell
│ databasen        │ Status: completed
└────────┬─────────┘
         │
         ▼ (Valgfritt)
┌──────────────────┐
│ applyToBrandbook │ Konverterer analyse til brand_rules:
│ ()               │ - Farger → primary_colors regel
│                  │ - Tone → voice_attributes regel
│                  │ - Font → font_family regel
│                  │ - Påstander → allowed/forbidden claims
└──────────────────┘
```

---

### 5.4 UTM/Tracking/Attribution Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                    TRACKING & ATTRIBUTION                       │
│                                                                 │
│  1. ANNONSEKLIKK                                                │
│     Bruker klikker annonse på Meta/VG/Google                    │
│     URL: betakaroten.plus/lp/solklar?utm_source=facebook        │
│           &utm_medium=paid&utm_campaign=sommer24                │
│           &utm_content=rt-v42-a3f8                              │
│                           │                                     │
│                           ▼                                     │
│  2. UTM CAPTURE (klientside)                                    │
│     useUtmCapture.ts fanger parametre + fbclid/gclid            │
│     Lagrer i sessionStorage: royaltan_utm_data                  │
│                           │                                     │
│                           ▼                                     │
│  3. PIKSEL-VISNING (parallel)                                   │
│     /api/t/px/:variantId — transparent 1x1 GIF                 │
│     Logger: IP, User-Agent, Referrer, Publisher Domain          │
│     Øker impressions-teller på ad_creative_variants             │
│                           │                                     │
│                           ▼                                     │
│  4. BRUKERREISE                                                 │
│     Landing → Produktvisning → Checkout start →                 │
│     Telefonnummer → Skjema utfylt → Kjøp                       │
│     (Hvert steg logges som funnel-event)                        │
│                           │                                     │
│                           ▼                                     │
│  5. ORDREREGISTRERING                                           │
│     Ordren opprettes med UTM-data fra sessionStorage            │
│     Facebook CAPI: server-til-server Purchase-event             │
│     Facebook Pixel: klientside Purchase-event (deduplisert)     │
│                           │                                     │
│                           ▼                                     │
│  6. ATTRIBUSJON (server-side, periodisk)                        │
│     syncPerformanceData() matcher:                              │
│     order.utmContent === variant.utmContent                     │
│     Beregner: conversions, revenue, ROAS, CPA, CTR              │
│     Lagrer snapshot i ad_performance_snapshots                  │
│                           │                                     │
│                           ▼                                     │
│  7. ANALYSE                                                     │
│     mapPerformanceToDNA() → detectWinningPatterns()             │
│     → applyPlaybookUpdate() → Neste generering forbedret       │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## 6. Performance Analytics & Attribution

### 6.1 Tracking-endepunkter

| Endepunkt | Metode | Formål |
|-----------|--------|--------|
| `/api/t/px/:variantId` | GET | Piksel-tracking (1x1 transparent GIF). Logger impression_event. |
| `/api/t/c/:clickId` | GET | Klikk-redirect. Logger click_event, redirecter til LP med UTM. |
| `/api/pixel/:variantId.gif` | GET | Alternativ piksel-endepunkt. |

### 6.2 UTM-parameter fanging

**Klientside** (`client/src/hooks/useUtmCapture.ts`):
- Fanger: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_id`
- Fanger: `gclid` (Google Click ID), `fbclid` (Facebook Click ID)
- Auto-setter `utm_source` til `facebook`/`google` hvis `fbclid`/`gclid` finnes uten eksplisitt source
- Lagrer i `sessionStorage` under nøkkelen `royaltan_utm_data`
- Sendes med ordredata ved kjøp

### 6.3 Facebook-integrasjon

**Conversions API (CAPI)** (`server/facebook.ts`):
- Events: `PageView`, `ViewContent`, `InitiateCheckout`, `AddPaymentInfo`, `Subscribe`, `Purchase`, `Lead`
- PII-hashing: SHA-256 på email, telefon, navn
- Event-deduplisering via delt `eventID` mellom CAPI og Pixel
- Bruker `FB_PIXEL_ID` og `FB_CONVERSIONS_API_TOKEN`

**Facebook Pixel** (`client/src/lib/fbTracking.ts`):
- Standard `fbq('track', ...)` kall
- Dedupliseres mot CAPI via felles `eventID`

### 6.4 Google Ads-integrasjon

**API** (`server/google-ads.ts`):
- Google Ads API v23
- OAuth2 med refresh token
- GAQL-spørringer for kampanjer, annonsegrupper, annonser, søketermer
- Metrikker: impressions, clicks, cost (konvertert fra micros til NOK), conversions, CTR, CPC
- Bruker `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`

### 6.5 KPI-beregninger

```
ROAS = orderRevenue / spend
CPA  = spend / orderConversions
CTR  = (clicks / impressions) × 100
```

Beregnes i `server/services/ads-service.ts` → `syncPerformanceData()`:
1. Henter alle ordrer med status `completed`, `processing`, `pending`
2. Matcher mot varianter via `utmContent` eller `utmId`
3. Aggregerer per variant: conversions, revenue
4. Oppdaterer `ad_creative_variants` + oppretter `ad_performance_snapshots`

### 6.6 Funnel-analyse

Steg som spores:
1. `landing` — Bruker ankommer landingsside
2. `product_view` — Bruker ser produktdetaljer
3. `checkout_start` — Klikker "Bestill"
4. `form_phone_entered` — Fyller inn telefonnummer
5. `form_submitted` — Sender skjema
6. `checkout_complete` — Kjøp gjennomført

### 6.7 A/B-testing

**Hook:** `useABTest` — Tildeler bruker til variant basert på session-hash.  
**Signifikanssjekkør:** `checkSignificance` — Statistisk test basert på ROAS og impressionsvolum.  
**Alerts:** `computeAlerts` — Automatisk varsling ved:
- ROAS < 1.0 med >100 NOK spend
- CTR < 0.5%
- Høy spend uten konverteringer

---

## 7. Målgrupper & Segmentering

### 7.1 RFM-segmentering

**Fil:** `server/rfm-engine.ts`

Klassifiserer kunder basert på:
- **Recency:** Dager siden siste kjøp
- **Frequency:** Antall kjøp
- **Monetary:** Total omsetning

| Segment | Beskrivelse | Kriterier |
|---------|-------------|-----------|
| `champion` | Beste kunder | Nylige, hyppige, høy verdi |
| `loyal` | Trofaste kjøpere | Regelmessige kjøp |
| `potential` | Lovende | Ny med høy første-ordre |
| `at_risk` | I faresonen | Var aktiv, har stoppet |
| `lost` | Tapt | Ikke kjøpt på >90 dager |

### 7.2 Visitor Clustering (ML)

**Fil:** `server/prediction-engine.ts`

K-Means clustering med TensorFlow.js basert på 14 adferdstrekk:
- Scrolldybde, tid på side, enhet, referrer
- CTA-klikk, besøksfrekvens, sidevisninger
- Handlekurvhandlinger

**Typiske clusters:**
- "Researchers" — Leser mye, scrollet langt, lav konvertering
- "Deciders" — Kort tid, går rett til bestilling
- "Bouncers" — Forlater raskt
- "Mobile-Surfere" — Mobil, sosiale medier, kort oppmerksomhet

### 7.3 Konverteringsprediksjon

**Endepunkt:** `/api/visitor/score`

Nevrale nettverk som predikerer konverteringssannsynlighet i sanntid.

**Output:**
```json
{
  "conversionProbability": 0.73,
  "cluster": "Decider",
  "recommendedAction": "show_checkout_cta"
}
```

**Anbefalte handlinger:**
- `show_chat` — Vis chatbot/Orb for engasjement
- `highlight_reviews` — Vis sosial proof
- `show_checkout_cta` — Direkte kjøpsoppfordring
- `subtle_reminder` — Myk påminnelse
- `exit_intent` — Forhindre at de forlater

### 7.4 Segmentregelmotor

**Fil:** `server/services/segment-service.ts`

Bygger komplekse SQL-spørringer fra regelsett:

**Filtreringstyper:**
- **Ordredata:** By, orderverdi, dato, UTM-tagger, status
- **Kundedata:** CLV, RFM-segment, abonnementsstatus, antall fornyelser
- **Adferd:** Scrolldybde, CTA-klikk, besøksfrekvens
- **Funnel-steg:** Siste gjennomførte steg
- **ML-clusters:** Besøkergruppering

**Match-modi:** `ALL` (AND) eller `ANY` (OR)

### 7.5 Audience Sync

**Meta Custom Audiences:**
- `syncSegment()` sender SHA256-hashet kundedata til Facebook
- Støtter Lookalike-generering (1-10%)

**Google Customer Match:**
- Lignende sync til Google Ads
- Bruker e-post og telefon som identifikatorer

---

## 8. API-referanse

### 8.1 Autentisering

Alle admin-endepunkter krever `requireAdmin` middleware (session-basert autentisering).
Partner-endepunkter krever `requirePartner` middleware (partner-login).

### 8.2 Produkt & Profil

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| GET | `/api/creative-intelligence/products` | List alle produkter |
| POST | `/api/creative-intelligence/products` | Opprett produkt |
| PUT | `/api/creative-intelligence/products/:id` | Oppdater produkt |
| DELETE | `/api/creative-intelligence/products/:id` | Slett produkt |
| GET | `/api/creative-intelligence/profiles` | List alle profiler |
| GET | `/api/creative-intelligence/profiles/:productId` | Hent profil for produkt |
| POST | `/api/creative-intelligence/profiles` | Opprett profil |
| PUT | `/api/creative-intelligence/profiles/:id` | Oppdater profil |
| POST | `/api/creative-intelligence/seed-royal-tan` | Seed Royal Tan-data |

### 8.3 Brandbook & Regler

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| GET | `/api/creative-intelligence/brandbooks` | List alle brandbooks |
| POST | `/api/creative-intelligence/brandbooks` | Opprett brandbook |
| PUT | `/api/creative-intelligence/brandbooks/:id` | Oppdater brandbook |
| GET | `/api/creative-intelligence/brand-rules/:brandbookId` | Hent regler for brandbook |
| POST | `/api/creative-intelligence/brand-rules` | Opprett regel |
| PUT | `/api/creative-intelligence/brand-rules/:id` | Oppdater regel |
| DELETE | `/api/creative-intelligence/brand-rules/:id` | Slett regel |

### 8.4 Creative DNA & Playbook

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| GET | `/api/creative-intelligence/creative-dna?limit=50` | List DNA-oppføringer |
| POST | `/api/creative-intelligence/creative-dna` | Opprett DNA |
| PUT | `/api/creative-intelligence/creative-dna/:id` | Oppdater DNA |
| DELETE | `/api/creative-intelligence/creative-dna/:id` | Slett DNA |
| GET | `/api/creative-intelligence/playbooks` | List alle playbooks |
| GET | `/api/creative-intelligence/playbooks/:productId` | Hent playbook for produkt |
| POST | `/api/creative-intelligence/playbooks` | Opprett playbook |
| PUT | `/api/creative-intelligence/playbooks/:id` | Oppdater playbook |
| DELETE | `/api/creative-intelligence/playbooks/:id` | Slett playbook |

### 8.5 Strategibriefs & Hypoteser

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| GET | `/api/creative-intelligence/strategy-briefs` | List alle briefs |
| POST | `/api/creative-intelligence/strategy-briefs` | Opprett brief |
| PUT | `/api/creative-intelligence/strategy-briefs/:id` | Oppdater brief |
| DELETE | `/api/creative-intelligence/strategy-briefs/:id` | Slett brief |
| POST | `/api/creative-intelligence/strategy-briefs/generate` | AI-generer brief + hypoteser |
| GET | `/api/creative-intelligence/hypotheses` | List alle hypoteser |
| GET | `/api/creative-intelligence/hypotheses/:briefId` | Hypoteser for brief |
| POST | `/api/creative-intelligence/hypotheses` | Opprett hypotese |
| PUT | `/api/creative-intelligence/hypotheses/:id` | Oppdater hypotese |
| DELETE | `/api/creative-intelligence/hypotheses/:id` | Slett hypotese |

**POST `/api/creative-intelligence/strategy-briefs/generate` body:**
```json
{
  "productId": "uuid",
  "goal": "Øke konverteringer fra Facebook for kvinner 25-35",
  "funnelStage": "cold",
  "targetAudience": "Kvinner 25-35 i Norge"
}
```

### 8.6 Kreativ generering (Pipeline)

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| POST | `/api/admin/creative-intelligence/angles` | Generer vinkler |
| POST | `/api/admin/creative-intelligence/copy` | Generer plattformkopi |
| POST | `/api/admin/creative-intelligence/visual` | Generer visuell plan |
| POST | `/api/admin/creative-intelligence/compliance` | Kjør compliance-sjekk |
| POST | `/api/admin/creative-intelligence/critic` | Kjør kvalitetsevaluering |
| POST | `/api/admin/creative-intelligence/rewrite` | Omskriv tekst |
| POST | `/api/admin/creative-intelligence/compress` | Komprimer tekst |
| POST | `/api/admin/creative-intelligence/pipeline` | Kjør full pipeline |

**POST `/api/admin/creative-intelligence/pipeline` body:**
```json
{
  "objective": "Øke merkevarebevissthet blant norske kvinner",
  "targetAudience": "Kvinner 25-45",
  "message": "Naturlig gylden glød uten sol",
  "tone": "premium og vitenskapelig",
  "platforms": ["meta", "vg_native", "google"],
  "selectedAngleIds": ["id1", "id2"]
}
```

### 8.7 Analyse & Learning Loop

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| POST | `/api/admin/intelligence/analyze-campaign` | Analyser kampanje |
| POST | `/api/admin/intelligence/analyze-product` | Analyser produkt |
| GET | `/api/admin/intelligence/playbooks` | List playbooks |
| GET | `/api/admin/intelligence/playbook/:productSlug` | Hent playbook |
| GET | `/api/admin/intelligence/learning-summary/:productSlug` | Læringsoppsummering |
| GET | `/api/admin/intelligence/recommendations/:productSlug` | Anbefalinger |
| POST | `/api/admin/intelligence/strategy-brief` | Learning loop brief |
| GET | `/api/admin/intelligence/analysis-history` | Analysehistorikk |
| GET | `/api/admin/intelligence/overview` | Dashboard-oversikt |

### 8.8 Research & Galleri

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| GET | `/api/creative-intelligence/research/scans` | List skanninger |
| GET | `/api/creative-intelligence/research/scans/:id` | Hent skanning |
| POST | `/api/creative-intelligence/research/scan` | Start ny skanning |
| POST | `/api/creative-intelligence/research/apply-to-brandbook` | Bruk scan på brandbook |
| DELETE | `/api/creative-intelligence/research/scans/:id` | Slett skanning |
| GET | `/api/creative-intelligence/gallery` | List galleri-assets |
| POST | `/api/creative-intelligence/gallery` | Opprett asset |
| PUT | `/api/creative-intelligence/gallery/:id` | Oppdater asset |
| DELETE | `/api/creative-intelligence/gallery/:id` | Slett asset |

### 8.9 Tracking

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| GET | `/api/t/px/:variantId` | Piksel-tracking (transparent GIF) |
| GET | `/api/t/c/:clickId` | Klikk-redirect med UTM |
| GET | `/api/pixel/:variantId.gif` | Alternativ piksel |
| POST | `/api/admin/ads/tracking-url` | Generer tracking-URL |

### 8.10 Partner Portal API

| Metode | Sti | Beskrivelse |
|--------|-----|-------------|
| POST | `/api/partner/login` | Partner-innlogging |
| GET | `/api/partner/overview` | KPI-oversikt |
| GET | `/api/partner/campaigns` | Partnerens kampanjer |
| GET | `/api/partner/daily-trends` | Daglige trender |
| GET | `/api/partner/funnel` | Funnel-data |
| POST | `/api/partner/variants` | Opprett annonsevariant |
| GET | `/api/partner/tracking-urls` | Tracking-lenker |

---

## 9. Admin-bruksguide (MatrixCORE)

### 9.1 Navigasjonsstruktur

```
MatrixCORE Admin
├── Dashboard              KPI-oversikt, sanntidsdata
├── Salg
│   ├── Bestillinger       Ordreadministrasjon
│   ├── Kunder             Kundeprofiler, RFM
│   ├── UTM/Attribusjon    Kampanjesporing
│   └── Svindel            Fraud-deteksjon
├── Innhold
│   ├── Bibliotek          Artikler og sider
│   ├── Kalender           Publiseringsplan
│   ├── SEO                Søkeordsporing, SERP
│   └── Sider              Page Studio
├── Autopilot              Automatisert innholdsproduksjon
├── Markedsføring
│   ├── Kampanjer          Kampanjeadministrasjon
│   ├── Annonsestudio      Ad Creative Studio
│   ├── AB-testing         Eksperimenter
│   └── Nyhetsbrev         E-postkampanjer
├── Kreativ Intelligens
│   ├── Research           Brand Research Scanner
│   ├── Produktprofiler    Produktdata og USPer
│   ├── Brandbook          Merkevareregler
│   ├── Galleri            Mediebibliotek
│   ├── Kreativ DNA        Ytelseslinket kreative elementer
│   ├── Playbook           Læringsloop-database
│   └── Strategibriefs     AI-genererte strategier
├── Kreativt Verksted      5-stegs produksjonsworkflow
├── Ads Partners           Partneradministrasjon
├── Analyse                Trafikk og rapporter
└── System                 Innstillinger, brukeradmin
```

### 9.2 Creative Intelligence — 7 faner

#### Fane 1: Research

**Formål:** Skann nettsteder for å analysere merkevareidentitet.

**Bruk:**
1. Skriv inn domene (f.eks. `betakaroten.plus`)
2. Velg produkt å knytte til (valgfritt)
3. Klikk "Start skanning"
4. Vent på analyse (10-30 sekunder)
5. Se resultater: tone-ord, fargepalett, typografi, nøkkelbudskap
6. Klikk "Bruk på Brandbook" for å konvertere til regler

**Data som hentes:**
- Opptil 10 sider skannes
- Overskrifter, avsnitt, CTAer per side
- Bilder med alt-tekst
- AI-analyse av merkevareidentitet

#### Fane 2: Produktprofiler

**Formål:** Administrer produktets markedsføringsdata.

**Innhold per profil:**
- **Summary:** Overordnet beskrivelse
- **USPs:** Unike salgsargumenter (redigerbar JSON-liste)
- **Allowed Claims:** Lovlige påstander (EFSA-godkjent)
- **Forbidden Claims:** Forbudte påstander
- **Audiences:** Definerte målgrupper
- **Objections:** Vanlige innvendinger og svar
- **Purchase Drivers:** Kjøpsdrivere
- **Ingredients:** Ingrediensliste med mengder
- **Price Info:** Pris og valuta

**Bruk:**
1. Klikk "Seed Royal Tan" for automatisk oppretting
2. Eller opprett manuelt med skjema
3. Redigér profil direkte i tabellen

#### Fane 3: Brandbook

**Formål:** Definer og administrer merkevareregler.

**Regelkategorier:**
- **Tone:** Voice attributes, toneord, stilbeskrivelse
- **Colors:** Primær- og sekundærfarger
- **Typography:** Skrifttyper for overskrifter og brødtekst
- **Claims:** Tillatte og forbudte påstander
- **Visual:** Bilderetningslinjer, produktplassering
- **Product:** Produktspesifikke regler (f.eks. "produkt alltid øverst")

**Bruk:**
1. Velg brandbook fra liste
2. Legg til regler per kategori
3. Sett prioritet (høyere = viktigere)
4. Sett eventuelle plattformunntak

#### Fane 4: Galleri

**Formål:** Mediebibliotek for merkevare-assets.

**Bruk:**
1. Last opp bilder/videoer
2. Tildel kategori og tagger
3. Knytt til produkt
4. Assets brukes automatisk av Visual Engine ved produksjon

#### Fane 5: Kreativ DNA

**Formål:** Se atomære kreative elementer med ytelseskobling.

**Visning:**
- Tabell med alle DNA-oppføringer
- Filtrering på hook, tone, funnel-steg, plattform
- Ytelsesdata (ROAS, CTR) per DNA-kombinasjon
- Klikk for detaljer

#### Fane 6: Playbook

**Formål:** Se og administrer læringsloop-databasen.

**Innhold:**
- **Winning Patterns:** Mønstre som fungerer (med score og evidens)
- **Losing Patterns:** Mønstre å unngå
- **Hook Rankings:** Rangering av hooks etter ROAS/CTR
- **Tone Rankings:** Rangering av toner etter ytelse
- **Platform Insights:** Plattformspesifikke funn

#### Fane 7: Strategibriefs

**Formål:** Generer og administrer kampanjestrategier.

**Bruk:**
1. Klikk "Generer Strategibrief"
2. Velg produkt, mål, funnel-steg, målgruppe
3. AI genererer brief med:
   - Primær hook-strategi
   - Sekundære hooks
   - Testvariabler
   - Anbefalte formater
4. Se automatisk genererte hypoteser
5. Bruk brief som input til full pipeline

---

## 10. Partner Portal-bruksguide (Vita Pura)

### 10.1 Tilgang og autentisering

- URL: `/partner`
- Innlogging via dedikert skjema
- Tilgangsnivåer: `read` (se data) vs `write` (opprette annonser)
- Kampanjebegrenset: partnere ser kun sine tildelte kampanjer

### 10.2 Designprofil

- Bakgrunn: `#0C0C0C` (mørk)
- Aksenter: `#D4AF37` (gull)
- Sidebar med Vita Pura-logo
- Mobilresponsiv layout

### 10.3 Seksjoner

#### Oversikt

**KPI-kort:**
- Besøkende (totalt)
- Konverteringer (antall kjøp)
- Omsetning (NOK)
- Konverteringsrate (%)
- ROAS (return on ad spend)

**Diagrammer:**
- Daglige trender (besøk + konverteringer)
- Konverteringstrakt (landing → telefon → skjema → kjøp)
- Topp kampanjer (tabell med rangering)

#### Kampanjer

Detaljert liste over tildelte kampanjer med:
- Status (aktiv/pauset)
- Spend, visninger, klikk
- ROAS, CPA, CTR per kampanje

#### Ads Builder (kun med skrive-tilgang)

Multi-stegs wizard:
1. **Kampanje** — Velg kampanje
2. **Annonsesett** — Velg eller opprett sett
3. **Opprett** — Fyll inn format (Native/Display/Content), overskrift, tekst, bilde
4. **Ferdig** — Forhåndsvisning + bekreftelse

Formater:
- **Native:** Overskrift, tekst, bilde — ser ut som redaksjonelt innhold
- **Display:** Bannere i ulike størrelser
- **Content:** Plassering inne i artikler

#### URL Builder

Sentralt repository for alle tracking-lenker:
- Tracking URL med fulle UTM-parametre
- Piksel HTML-kode for impression-tracking
- Filter per kampanje og annonsesett
- Kopier-knapp for enkel bruk

#### Rapporter

Dybdeanalyse:
- Dato-range filtrering
- Kampanjesegmentering
- Eksportmuligheter

#### AI Analyse

**Kampanjescore (0-100):**
AI evaluerer kampanjeytelse basert på:
- ROAS vs benchmark
- CTR vs bransjesnitt
- Konverteringsrate-trend
- Creative fatigue-indikatorer

**Handlingspunkter:**
AI-genererte anbefalinger:
- "Svak CTR — test ny kreativ innhold"
- "Høy ROAS — vurder å skalere"
- "Variant X utkonkurrerer variant Y — pause taperen"

**Variant-rangering:**
Identifiserer beste og verste annonservarianter.

---

## 11. Innholdsproduksjon & Artikkel-pipeline

### 11.1 Content Plan System

Bruker en Cold Start-strategi med tre faser:
1. **MOFU (Middle of Funnel):** Konverteringsfokus — sammenligning, problem→løsning
2. **TOFU (Top of Funnel):** Autoritetsfokus — dybdeguider, E-E-A-T
3. **Data-Driven:** Auto-tuning basert på ytelse

### 11.2 Artikkelmaler (7 stk)

| Mal | Ordtall | H2-krav | Fokus |
|-----|---------|---------|-------|
| `informational_deep_guide` | 1500-2500 | 5+ | Grundig, E-E-A-T |
| `commercial_comparison` | 1000-1500 | 4+ | Produktsammenligning |
| `problem_solution` | 1000-2000 | 4+ | Pain-Agitate-Solve |
| `eeat_trust` | 1500-2500 | 6+ | Vitenskapelig, min 8 siteringer |
| `conversion_landing` | 800-1200 | 3+ | Aggressiv CTA |
| `seasonal_topical` | 500-1000 | 2+ | Kort, tidsriktig |
| `geo_hub` | 2000-3500 | 8+ | Massive autoritetssider |

### 11.3 Genereringspipeline

```
1. Velg contentPlanItem (status: planned/approved)
    │
    ▼
2. AI-generering (Claude)
   - Komplett artikkel (HTML med widgets)
   - Meta-tittel, beskrivelse, nøkkelord
   - FAQ-skjema, Short Answer (GEO)
   - Definisjoner, How-to steg
    │
    ▼
3. Multi-stegs forbedring
   - CTA-generering (kontekstuell)
   - Bildepipeline (hero + innholdbilder)
   - Intern lenking (automatisk)
    │
    ▼
4. SEO & Kvalitetsscoring
   - SEO-score (tradisjonell)
   - LIX-score (norsk lesbarhet, mål: 25-45)
   - GEO-score (Generative Engine Optimization)
    │
    ▼
5. Review & Publisering
   - Status: pending_review
   - Admin varsles via dashboard + e-post (magic links)
   - Godkjenn → publiser → IndexNow
```

### 11.4 SEO/GEO-scoring

**Tradisjonell SEO:**
- Tittel-lengde, meta-beskrivelse
- Overskriftstruktur (H1-H4)
- Bilde alt-tekst, intern lenking

**LIX (norsk lesbarhet):**
- Ideell: 25-45
- Beregner: ordlengde × setningskompleksitet

**GEO (Generative Engine Optimization):**
- Short Answer: direktesvar for AI-snippets
- Faktadensitet: prosent tall/fakta i tekst
- Modulær struktur: enkel for LLM å parse
- Autoritetssignaler: siteringer, ekspertnevnelser, proprietære data

### 11.5 Automatisk oppdatering

`processContentRefresh` kjører ukentlig (mandager):
- Identifiserer artikler med fallende trafikk eller lav SEO-score
- Trigger `ai_refresh` med ny versjon
- Adresserer spesifikke svakheter identifisert av scorer

---

## 12. Landingssider & Kampanjesider

### 12.1 Eksisterende landingssider

| Side | Sti | Type | Beskrivelse |
|------|-----|------|-------------|
| VGArtikelPage | `/lp/vg-artikel` | Native Advertorial | "Beauty Within Magazine" — ser ut som VG-artikkel |
| VGVideoPage | `/lp/vg-video` | Video LP | Videofokusert kampanjeside |
| SolklarPage | `/lp/solklar` | Conversion LP | "Solklar" kampanje med tilbud |
| NaturligGlodPage | `/lp/naturlig-glod` | Conversion LP | "Naturlig Glød" kampanje |
| TilbudPage | `/lp/tilbud` | Conversion LP | Generell tilbudsside |
| FilmPage | `/lp/film` | Video LP | Filmatisk kampanjeside |

### 12.2 VGArtikelPage (Native Advertorial-referanse)

**Struktur:**
- "Beauty Within Magazine" header
- "Annonsørinnhold" merking
- Nyhetsstil layout (overskrift, byline, ingress)
- Vitenskapelig innhold (melanin, ingredienser)
- "Faktaboks" (faktaruter)
- A/B-testing av overskrifter og CTA-plassering
- Subtile CTA-knapper

### 12.3 Dynamisk ruting

`DynamicRoute`-komponenten i `App.tsx` sjekker databasen for matchende slugs:
- Artikler: `/artikkel/:slug` eller `/:slug`
- Kategorier: `/:slug`
- Landingssider: `/lp/:slug`

### 12.4 Checkout-flyt

To-stegs høy-konverteringsflyt:
1. **Steg 1 (Lead Capture):** Telefonnummer → oppslag for eksisterende kunde
2. **Steg 2 (Detaljer):** Navn, adresse, e-post
- Abonnementsfokus: 179,- intro → 299,-/mnd
- Facebook + Google Ads tracking integrert

---

## 13. Kreativt Verksted (5-stegs Workflow)

### 13.1 Oversikt

Kreativt Verksted er et 5-stegs produksjonsverktøy for å skape komplette annonsekreativer:

```
Steg 1          Steg 2          Steg 3         Steg 4         Steg 5
SCENE      →    TEKST      →    BILDE     →    VIDEO     →    EKSPORT
Velg scene,     Generer         Generer         Lag video      Eksporter
stemning,       annonse-        bilde med       med Ken        til kampanje
bakgrunn        tekst og        produkt-        Burns,         + partner
                vinkler         overlay         voiceover

```

### 13.2 Kjerneprinsipper

- **Produkt ALDRI AI-generert:** Ekte produktfoto overlayeres på AI-genererte scener
- **Multi-format:** Stories (9:16), Feed (1:1), Landscape (16:9)
- **Merkevaresamsvar:** Alle outputs sjekkes mot Brandbook-regler

### 13.3 Steg-detaljer

**Steg 1 — Scene:** Velg stemning, bakgrunn, lys, og komposisjon. AI genererer scene-bilde uten produkt.

**Steg 2 — Tekst:** Generer annonsetekst med vinkler. Velg hook, tone, CTA. Plattformtilpasning.

**Steg 3 — Bilde:** Kombiner scene + produktfoto. Juster posisjon, størrelse, skygger. Bilderedigering i nettleser.

**Steg 4 — Video:** Ken Burns-effekt, overgangsanimasjoner, tekst-overlay, voiceover (ElevenLabs/OpenAI TTS).

**Steg 5 — Eksport:** Knytt til kampanje, generer tracking-URL, eksporter til partner-portal.

---

## 14. Planlagt funksjonalitet

### 14.1 Multi-motor bildegenerering

**Planlagte motorer:**

| Motor | Styrke | Bruksområde |
|-------|--------|-------------|
| gpt-image-1 | Nåværende standard | Generell bildegenerering |
| Flux Pro | Fotorealistisk | Lifestyle, produktbilder |
| Ideogram 3 | Tekst-i-bilder | Annonser med lesbar tekst |
| Stable Diffusion 3.5 | Kontrollérbar | Spesifikke komposisjoner |
| Midjourney | Kunstnerisk kvalitet | Premium kampanjebilder |

**Videomotorer:**
| Motor | Styrke |
|-------|--------|
| Kling | Image-to-video, høy kvalitet |
| Runway Gen-3/4 | Text-to-video, rask |
| Minimax | Kostnadseffektiv |

**TTS-motorer:**
| Motor | Styrke |
|-------|--------|
| ElevenLabs | Norsk tale, høy kvalitet |
| OpenAI TTS | Rask, multi-språk |

### 14.2 Quality Gate Engine

**Konsept:** AI-basert kvalitetskontroll som evaluerer alt generert innhold.

**Score-system:**
- Skala: 0-100
- Terskel: 70 = bestått
- 6 evalueringsakser:
  1. **Komposisjon** — Visuell balanse og estetikk
  2. **Merkevaresamsvar** — Matcher brandbook-regler
  3. **Produktnøyaktighet** — Produktet ser riktig ut
  4. **Teknisk kvalitet** — Oppløsning, skarphet
  5. **Målgrupperelevans** — Treffer tiltenkt målgruppe
  6. **Budskapsamsvar** — Matcher strategibrief

**Regenereringsloop:**
```
Generer bilde
    │
    ▼
Quality Gate evaluering (score 0-100)
    │
    ├── Score ≥ 70 → PASS → Til review-kø
    │
    └── Score < 70 → FAIL
            │
            ▼
        Parse feedback til forbedret prompt
            │
            ▼
        Regenerer (maks 3 forsøk per motor)
            │
            ├── Pass → Til review-kø
            │
            └── Fortsatt fail → Bytt motor → Prøv igjen
```

### 14.3 Produktreferansesystem

**Konsept:** Kanoniske produktbilder fra alle vinkler som brukes som referanse ved AI-generering.

**Vinkler:**
- Flaske-front, flaske-side, flaske-45°
- Lokk-detalj, tablett-nærbilde
- Etikett-lesbar, innpakning

**Funksjon:**
- Marker galleri-assets som "kanonisk referanse" per vinkel
- Ved generering: inkluder referansebilde i prompt-kontekst
- Quality Gate verifiserer produktlikhet mot referanse

### 14.4 Kampanjeside-motor

**3 sidetyper:**

#### Type 1: Conversion LP
```
┌──────────────────────────┐
│ Hero: Kampanjebilde       │
│ + Headline + CTA          │
├──────────────────────────┤
│ 3 USP-kort                │
├──────────────────────────┤
│ Sosial proof (anmeldelser)│
├──────────────────────────┤
│ Tilbud + Countdown        │
├──────────────────────────┤
│ CTA-knapp (stor)          │
└──────────────────────────┘
```

#### Type 2: Native Advertorial
```
┌──────────────────────────┐
│ Magazine-header            │
│ "Annonsørinnhold"         │
├──────────────────────────┤
│ Overskrift (nyhetsstil)   │
│ Byline + Dato             │
├──────────────────────────┤
│ Ingress (2-3 setninger)   │
├──────────────────────────┤
│ Artikkelkropp             │
│ - Vitenskap               │
│ - Ingredienser            │
│ - Ekspertsitat            │
├──────────────────────────┤
│ Faktaboks                 │
├──────────────────────────┤
│ Subtil CTA                │
└──────────────────────────┘
```

#### Type 3: Editorial Review
```
┌──────────────────────────┐
│ "Vi testet Royal Tan      │
│  i 30 dager"              │
├──────────────────────────┤
│ Dag 1-7: Oppstart         │
│ Dag 8-14: Første endringer│
│ Dag 15-30: Resultat       │
├──────────────────────────┤
│ Score-panel (4.5/5)       │
├──────────────────────────┤
│ Sammenligning (tabell)    │
├──────────────────────────┤
│ Konklusjon + CTA          │
└──────────────────────────┘
```

**Message-match validering:**
AI sammenligner LP-innhold med tilhørende annonsetekst:
- Sjekker at hovedbudskap matcher
- Verifiserer at visuell stil er konsistent
- Score 0-100 (mål: >80%)

### 14.5 Ukentlig Autopilot

**Flyt:**
```
Mandag 06:00 (konfigurerbar)
    │
    ▼
1. Importer ytelsesdata fra Meta + Google (inkl. demografi)
    │
    ▼
2. Oppdater Playbook med nye vinner/taper-mønstre
    │
    ▼
3. Generer kampanjerapport med AI-anbefalinger
    │
    ▼
4. Generer strategibrief basert på Playbook + segmentdata
    │
    ▼
5. Produser:
   - N annonsetekster (basert på topp vinkler)
   - M bilder (via multi-motor + Quality Gate)
   - K videoer (Ken Burns, Stories-format)
   - L landingssider (conversion LP / native)
    │
    ▼
6. Quality Gate sjekker alt (score ≥70 = pass)
    │
    ▼
7. Intelligent targeting: foreslå optimal målgruppe per kreativ
    │
    ▼
8. Alt i review-kø → Admin godkjenner → Publiser
```

### 14.6 Performance per målgruppe (demografisk)

**Planlagt data:**
- Import av alder, kjønn, region, enhet, plassering fra Meta/Google
- Krysstabell: kreativ DNA-trekk × demografisk segment → ROAS/CPA/CTR
- "Hook X fungerer 3x bedre hos kvinner 25-34 fra Facebook Feed"

**Creative fatigue-deteksjon:**
- Overvåk ROAS-trend per variant over tid
- Varsel når ROAS faller >20% fra peak over 3+ dager
- Foreslå handling: pause, refresh kreativ, ny målgruppe

### 14.7 Intelligent targeting-forslag

**Kobling mellom Playbook og segmenter:**
- "Sosial proof-hooks har historisk best ROAS hos 'champion' RFM-segment"
- "Educational tone fungerer best for 'researcher' visitor cluster"
- Automatisk foreslå targeting per generert kreativ

---

## 15. Utviklerguide for reimplementering

### 15.1 Forutsetninger

- Node.js 20+
- PostgreSQL 15+
- Anthropic API-nøkkel (Claude)
- OpenAI API-nøkkel (bildegenering + TTS)
- Facebook Marketing API credentials
- Google Ads API credentials

### 15.2 Miljøvariabler

| Variabel | Beskrivelse |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string |
| `ANTHROPIC_API_KEY` | Anthropic Claude API-nøkkel |
| `OPENAI_API_KEY` | OpenAI API-nøkkel |
| `FB_PIXEL_ID` | Facebook Pixel ID |
| `FB_CONVERSIONS_API_TOKEN` | Facebook CAPI token |
| `GOOGLE_ADS_CLIENT_ID` | Google Ads OAuth client ID |
| `GOOGLE_ADS_CLIENT_SECRET` | Google Ads OAuth client secret |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Google Ads developer token |
| `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads refresh token |
| `RESEND_API_KEY` | Resend e-post API |
| `TWILIO_ACCOUNT_SID` | Twilio SMS |
| `TWILIO_AUTH_TOKEN` | Twilio auth |
| `ELEVENLABS_API_KEY` | ElevenLabs TTS |
| `SESSION_SECRET` | Express session secret |

### 15.3 Database-oppsett

```bash
# Installer avhengigheter
npm install

# Push skjema til database
npm run db:push

# (Alternativ ved konflikter)
npm run db:push --force
```

Skjema-filer:
- `shared/schema/intelligence.ts` — CI-tabeller
- `shared/schema/marketing.ts` — Markedsføring
- `shared/schema/orders.ts` — Ordrer og kunder
- `shared/schema/content.ts` — Innhold
- `shared/schema/core.ts` — Kjernetabeller

### 15.4 Engine-konvensjoner

Når du implementerer en ny motor:

1. **Opprett fil:** `server/engines/{motor-navn}-engine.ts`
2. **Eksporter funksjoner** som tar strukturerte input-typer
3. **Bruk model-router** for AI-kall: `routeModelCall({ tier, systemPrompt, messages, maxTokens })`
4. **Returner strukturerte output-typer**
5. **Registrer i orchestrator** som et `EngineStep`
6. **Legg til i ENGINE_TIER_MAP** i `model-router.ts`
7. **Opprett API-ruter** i `routes/creative-intelligence.ts`

**Mal for ny motor:**
```typescript
import { routeModelCall } from './model-router';

interface MyEngineInput {
  // Strukturert input
}

interface MyEngineOutput {
  // Strukturert output
}

export async function runMyEngine(input: MyEngineInput): Promise<MyEngineOutput> {
  const response = await routeModelCall({
    tier: 'fast', // eller 'reasoning'
    systemPrompt: 'Du er en ekspert på...',
    messages: [{ role: 'user', content: JSON.stringify(input) }],
    maxTokens: 2048
  });
  
  return parseJsonObject(response);
}
```

### 15.5 Modell-routing regler

- **Stor resonnering** (reasoning tier): Produkt/Strategi/Analyse/Kritikk/Brand Research
- **Rask/billig** (fast tier): Kopivariasjon, tagging, klassifisering, compliance
- **Multimodal** (multimodal tier): Visuell planlegging, bildeanalyse

### 15.6 Design-systemregler

**Admin (MatrixCORE):**
- Stone-palette: `stone-50`, `stone-100`, `stone-200`, `stone-300`, `stone-700`, `stone-800`, `stone-900`
- FORBUDT: `rounded-xl`, `rounded-lg`, `rounded-2xl`, `rounded-full`, shadows
- FORBUDT: Blå, rosa, lilla aksenter
- KPI-kort: flat, ingen shadow, `border border-stone-200`
- Mørk panel (`#1C1C1C`): KUN for Orb AI og varslingspanel

**Partner Portal (Vita Pura):**
- Bakgrunn: `#0C0C0C`
- Aksent: `#D4AF37` (gull)
- Logo: Vita Pura (ikke Royal Tan)
- Sidebar: Mørk med gull-highlights

**Storefront (Royal Tan):**
- Bakgrunn: `#1C1C1C` / `#0C0C0C`
- Gull: `#D4AF37`, `#E5C76B`, `#C9A432`
- Font: Playfair Display (serif) for overskrifter

### 15.7 Logger-signatur

```typescript
logger.warn(tag, message, context?)   // 3 separate argumenter
logger.info(tag, message, context?)
logger.error(tag, message, context?)
```

### 15.8 Steg-for-steg for å bygge fra scratch

1. **Database:** Opprett PostgreSQL-database. Definer skjemaer i `shared/schema/`.
2. **API-server:** Express med session-autentisering. Opprett ruter for CRUD.
3. **Model Router:** Konfigurer AI-modeller med tier-system.
4. **Product Engine:** Seed produktdata. Implementer profil-building.
5. **Brandbook Engine:** Definer regelstruktur. Implementer ekstraksjon.
6. **Strategy Engine:** Implementer brief-generering med funnel-logikk.
7. **Angle Engine:** AI vinkelgenerering med scoring og klassifisering.
8. **Copy Engine:** Plattformspesifikk tekstgenerering.
9. **Visual Engine:** Scene/layout-planlegging og asset-seleksjon.
10. **Compliance Engine:** EFSA-mønstersjekk + AI-omskriving.
11. **Critic Engine:** Multi-dimensjonal kvalitetsevaluering.
12. **Orchestrator:** Koble alle motorer i sekvensielle pipelines.
13. **Analysis Engine:** DNA-mapping + mønsterdeteksjon.
14. **Playbook Engine:** Læringsloop med vinner/taper-merger.
15. **Brand Research:** Nettstedsskanner med AI-analyse.
16. **Tracking:** UTM-fanging, piksel, klikk, Facebook CAPI.
17. **Attribution:** Ordrematch mot varianter, KPI-beregning.
18. **Segmentering:** RFM, clustering, prediksjoner.
19. **Admin UI:** 7-fane Creative Intelligence, Kreativt Verksted, Annonsestudio.
20. **Partner Portal:** KPI, kampanjer, Ads Builder, URL Builder, AI Analyse.
21. **Artikkelpipeline:** Automatisert generering med SEO/GEO-scoring.
22. **Landing Pages:** Dynamisk ruting, kampanjesider, A/B-testing.

---

## Appendiks A: Ordliste

| Begrep | Forklaring |
|--------|------------|
| **CI** | Creative Intelligence — det helhetlige kreative produksjonssystemet |
| **DNA** | Creative DNA — atomære kreative elementer med ytelseskobling |
| **Playbook** | Selvlærende kunnskapsdatabase basert på ytelsesdata |
| **EFSA** | European Food Safety Authority — regulerer kosttilskuddpåstander |
| **ROAS** | Return on Ad Spend — omsetning / annonsekostnad |
| **CPA** | Cost Per Acquisition — kostnad per konvertering |
| **CTR** | Click-Through Rate — klikk / visninger |
| **CLV** | Customer Lifetime Value — total kundeverdi |
| **RFM** | Recency, Frequency, Monetary — kundesegmenteringsmodell |
| **GEO** | Generative Engine Optimization — optimalisering for AI-søkemotorer |
| **LIX** | Lesbarhetsindeks — norsk lesbarhetsmål |
| **CAPI** | Conversions API — Facebook server-til-server tracking |
| **UTM** | Urchin Tracking Module — URL-parametre for kampanjesporing |
| **TOFU** | Top of Funnel — bevissthetsfase |
| **MOFU** | Middle of Funnel — vurderingsfase |
| **BOFU** | Bottom of Funnel — beslutningsfase |
| **MatrixCORE** | Admin-panelets kodenavn |
| **Vita Pura** | Partnermerket for annonseportalen |
| **Orb AI** | Stemmebasert AI-assistent i admin |
| **Quality Gate** | AI-basert kvalitetskontroll med score og regenereringsloop |

---

## Appendiks B: Filreferanse-indeks

| Fil | Linjer | Formål |
|-----|--------|--------|
| `shared/schema/intelligence.ts` | ~300 | Alle CI-databasetabeller |
| `shared/schema/marketing.ts` | ~500 | Markedsføringstabeller |
| `server/engines/orchestrator.ts` | ~450 | Pipeline-dirigent |
| `server/engines/model-router.ts` | ~120 | AI-modell routing |
| `server/engines/angle-engine.ts` | ~150 | Vinkelgenerering |
| `server/engines/copy-engine.ts` | ~180 | Tekstproduksjon |
| `server/engines/visual-engine.ts` | ~200 | Visuell planlegging |
| `server/engines/compliance-engine.ts` | ~200 | Regeloverholdelse |
| `server/engines/critic-engine.ts` | ~220 | Kvalitetsevaluering |
| `server/engines/playbook-engine.ts` | ~80 | Læringsloop |
| `server/engines/analysis-engine.ts` | ~250 | Ytelsesanalyse |
| `server/engines/brand-research-engine.ts` | ~200 | Nettstedsskanning |
| `server/routes/creative-intelligence.ts` | ~600 | Alle CI API-ruter |
| `server/services/ads-service.ts` | ~400 | Annonseattribusjon |
| `server/services/segment-service.ts` | ~300 | Segmentering |
| `client/src/components/admin/KreativIntelligensTab.tsx` | ~1761 | CI Admin UI |
| `client/src/pages/partner/PartnerPortal.tsx` | ~500 | Partner-portal layout |

---

*Dokumentasjonen er generert basert på faktisk kodebaseanalyse per april 2026. Planlagt funksjonalitet (Seksjon 14) er merket som "planlagt" og er ennå ikke implementert.*
