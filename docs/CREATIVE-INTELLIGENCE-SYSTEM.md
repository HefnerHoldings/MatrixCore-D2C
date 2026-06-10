# Creative Intelligence & Performance Analytics — Komplett Systemdokumentasjon

> **Formål**: Denne dokumentasjonen er den autoritative referansen for hele Creative Intelligence-laget i Ditt Produkt-plattformen. Den dekker arkitektur, datamodeller, API-er, arbeidsflyter, motorlogikk, læringsloop og reimplementeringsguide.

> **Sist oppdatert**: April 2026

---

## Innholdsfortegnelse

1. [Systemvisjon](#1-systemvisjon)
2. [Arkitekturoversikt](#2-arkitekturoversikt)
3. [Modulær motorarkitektur](#3-modulær-motorarkitektur)
4. [Model Router — AI-modellhåndtering](#4-model-router)
5. [Creative DNA — Strukturert identitet](#5-creative-dna)
6. [Full Pipeline — Sekvensielt stegflyt](#6-full-pipeline)
7. [Plattformspesifikasjoner](#7-plattformspesifikasjoner)
8. [EFSA Compliance](#8-efsa-compliance)
9. [Learning Loop — Lukket feedback-system](#9-learning-loop)
10. [Strategy Briefs & Testhypoteser](#10-strategy-briefs)
11. [Brand Research Engine](#11-brand-research-engine)
12. [Database-skjema](#12-database-skjema)
13. [API-referanse](#13-api-referanse)
14. [Performance Analytics — Prediksjon & Segmentering](#14-performance-analytics)
15. [Admin-grensesnitt — Brukerguide](#15-admin-grensesnitt)
16. [Partner Portal — Brukerguide](#16-partner-portal)
17. [Reimplementeringsguide](#17-reimplementeringsguide)
18. [Planlagt funksjonalitet](#18-planlagt-funksjonalitet)
19. [Filreferanse](#19-filreferanse)

---

## 1. Systemvisjon

Creative Intelligence er **lærningskjernen** som forbinder Kreativt Verksted, Kampanjesystemet og Performance Analytics til et lukket feedback-system.

### Fra annonseverktøy til Ad Operating System

```
TRADISJONELT:  Menneske → Lag annonse → Publiser → Se resultater → Gjenta
                         (ingen automatisk læring)

CREATIVE INTELLIGENCE:
  Produktkunnskap + Merkevareregler + Historisk ytelse
       ↓
  AI-generering (Angle → Copy → Visual → Compliance → Critic)
       ↓
  Publisering med Creative DNA-tagging
       ↓
  Ytelsesdata (impressions, clicks, conversions, ROAS)
       ↓
  Analyse (vinnende/tapende mønstre)
       ↓
  Playbook-oppdatering (kumulativ læring)
       ↓
  Neste generering bruker oppdatert playbook
       ↓
  LUKKET LOOP — systemet lærer å selge mer effektivt over tid
```

### Fem kjernefunksjoner

1. **Strukturert identitet (Creative DNA):** Hver annonsevariant tagges med hook, trigger, tone, format, CTA-type, funnel-steg og visuelle mønstre
2. **Performance-attribusjon til DNA:** Ytelsesdata kobles til kreative komponenter — ikke bare «hvilken annonse vant?» men «hvilken hook vant?»
3. **Live Product Playbook:** Kontinuerlig kunnskapsbase per produkt som identifiserer vinnende vinklinger, påstander og visuelle stiler
4. **Automatisert teststyring:** Anbefaler neste steg (skaler, stopp, iterer) basert på ytelsesdata
5. **Merkevare- og compliance-beskyttelse:** Håndhever EFSA-regler og merkevareregler som aktive begrensninger i genereringsmotoren

---

## 2. Arkitekturoversikt

```
┌────────────────────────────────────────────────────────────────────┐
│                    CREATIVE INTELLIGENCE LAYER                      │
│                                                                      │
│  ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────────────┐  │
│  │ Product   │   │ Brandbook│   │ Strategy │   │ Brand Research   │  │
│  │ Engine    │──▶│ Engine   │──▶│ Engine   │   │ Engine           │  │
│  └──────────┘   └──────────┘   └─────┬────┘   └────────┬─────────┘  │
│                                      │                  │            │
│                                      ▼                  ▼            │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │                     ORCHESTRATOR                              │    │
│  │  Pipeline: Angle → Copy → Visual → Compliance → Critic       │    │
│  │  Logging:  orchestration_runs + llm_runs                      │    │
│  └─────────┬────────────┬────────────┬───────────┬──────────────┘    │
│            │            │            │           │                    │
│       ┌────▼────┐  ┌────▼────┐  ┌───▼───┐  ┌───▼────┐              │
│       │  Angle  │  │  Copy   │  │Visual │  │Compli- │              │
│       │  Engine │  │  Engine │  │Engine │  │ance    │              │
│       └─────────┘  └─────────┘  └───────┘  └────────┘              │
│            │                                     │                    │
│       ┌────▼─────────────────────────────────────▼───────────────┐   │
│       │               CRITIC ENGINE                               │   │
│       │  hookStrength · genericityScore · funnelFitScore          │   │
│       └──────────────────────────┬────────────────────────────────┘   │
│                                  │                                    │
│                                  ▼                                    │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │              LEARNING LOOP (Closed Feedback)                  │    │
│  │                                                                │    │
│  │  Analysis Engine ──▶ Playbook Engine                          │    │
│  │  (winning/losing)     (cumulative knowledge)                  │    │
│  │                                                                │    │
│  │  Inputs: impressions, clicks, conversions, ROAS, CPA          │    │
│  │  Outputs: winningHooks, winningCtas, doNotRepeat,             │    │
│  │           nextTestRecommendations                              │    │
│  └──────────────────────────────────────────────────────────────┘    │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │              MODEL ROUTER                                      │    │
│  │  Tier mapping: reasoning (0.3) · fast (0.5) · multimodal (0.3)│    │
│  │  Model: claude-sonnet-4-20250514 for all tiers                        │    │
│  └──────────────────────────────────────────────────────────────┘    │
└────────────────────────────────────────────────────────────────────┘
```

### Nøkkelprinsipper

- **Motorer er modulære:** Hver motor har et klart avgrenset ansvar og kan byttes ut uavhengig
- **Orchestrator er stateful:** Logger hvert pipeline-steg med varighet og status i databasen
- **Learning Loop er kumulativ:** Playbooken vokser monotont — ny kunnskap merges, gammel slettes aldri
- **Compliance er dobbel:** Både regex-basert (deterministisk) og LLM-basert (kontekstuell) sjekk

---

## 3. Modulær motorarkitektur

Alle motorer ligger i `server/engines/`. De deles i fire kategorier:

- **AI-prosessorer:** Kaller Claude via Model Router for å generere innhold
- **CRUD-moduler:** Håndterer databaseoperasjoner for domeneentiteter
- **Regelbaserte moduler:** Bruker deterministisk logikk (regex, scoring-formler)
- **Koordineringsmoduler:** Orkestrerer flyt mellom andre motorer

| Motor | Fil | Kategori | LLM-tier | Beskrivelse |
|---|---|---|---|---|
| **Product Engine** | `product-engine.ts` | CRUD | — | DB-operasjoner for produkter og produktprofiler. Bygger strukturerte profiler fra rå produktdata (USP-er, målgrupper, innvendinger, kjøpsdrivere). Inkluderer `seedRoyalTanProfile()` for initiell data. |
| **Brandbook Engine** | `brandbook-engine.ts` | CRUD | — | DB-operasjoner for brandbooks og merkevareregler. Parser regler i kategorier: `tone`, `visual`, `layout`, `logo`. Inkluderer `seedRoyalTanBrandbook()`. |
| **Strategy Engine** | `strategy-engine.ts` | Hybrid | — | CRUD for strategi-briefs og hypoteser + regelbasert brief-generering. Velger primærhook, testvariabler og anbefalte formater basert på funnel-steg, produktprofil, brandregler og playbook. |
| **Angle Engine** | `angle-engine.ts` | AI | `reasoning` | Genererer 7 strategiske markedsføringsvinklinger via Claude. Scorer og klassifiserer etter hook-kategori, emosjonell trigger, plattform og målgruppematch. |
| **Copy Engine** | `copy-engine.ts` | AI | `fast` | Genererer plattformtilpasset annonsetekst for 6 plattformer via Claude. Validerer tegngrenser. Støtter `rewriteCopy()` og `compressCopy()`. |
| **Visual Engine** | `visual-engine.ts` | Regelbasert | — | Bygger visuelle planer: hero-asset-utvalg via tag-matching mot mediebibliotek, scenebeskrivelse, layout med produktplassering. Håndhever `productTopRule`. |
| **Compliance Engine** | `compliance-engine.ts` | Hybrid | `fast` | Dobbelt sjekk: 1) `runClaimsCheck()` — regex mot 9 EFSA-forbudte mønstre, 2) `runAIComplianceReview()` — LLM kontekstanalyse. Genererer `safeRewrites` for blokkert innhold. |
| **Critic Engine** | `critic-engine.ts` | Hybrid | `reasoning` | Regelbasert scoring: `scoreHookStrength()`, `detectGenericOutput()` (14 norske fraser), `scoreFunnelFit()`. LLM-basert: `suggestImprovements()` (3-5 forbedringsforslag). |
| **Analysis Engine** | `analysis-engine.ts` | Regelbasert | — | Analyserer ytelsesdata fra kampanjevarianter. Klassifiserer hook/tone/visuelt mønster. Identifiserer vinnende/tapende mønstre per dimensjon. |
| **Playbook Engine** | `playbook-engine.ts` | CRUD/Logikk | — | Oppdaterer produktets kumulative kunnskapsbase (`learning_loop_playbooks`). Merger nye vinnere/tapere med eksisterende via `mergeUnique()`. Bygger læringsoversikt via `buildProductLearningSummary()`. |
| **Brand Research** | `brand-research-engine.ts` | AI | `reasoning` | Crawler domener via HTTP-fetch, ekstraherer HTML-data regelbasert (headings, CTAs, images), analyserer brand voice via Claude. Kan overføre funn til brandbook. |
| **Orchestrator** | `orchestrator.ts` | Koordinering | — | Kjører pipelines sekvensielt med DB-logging (`orchestration_runs` + `llm_runs`), bygger Creative DNA, kobler kampanjeanalyse til playbook-oppdatering. |

---

## 4. Model Router

**Fil:** `server/engines/model-router.ts`

Alle AI-kall rutes gjennom en sentralisert router som mapper motortype → modelltier → modellkonfigurasjon.

### Tier-konfigurasjon

| Tier | Modell | Temperatur | Max Tokens | Bruksområde |
|---|---|---|---|---|
| `reasoning` | claude-sonnet-4-20250514 | 0.3 | 4096 | Strategisk analyse, vinkelgenerering, kritikk |
| `fast` | claude-sonnet-4-20250514 | 0.5 | 2048 | Tekstgenerering, compliance, produktdata |
| `multimodal` | claude-sonnet-4-20250514 | 0.3 | 4096 | Visuell analyse og planlegging |
| `default` | (konfigurert via DEFAULT_MODEL_STR) | 0.3 | 4096 | Fallback |

### Motor → Tier mapping

| Motor | Tier |
|---|---|
| `strategy`, `angle`, `analysis`, `critic` | `reasoning` |
| `product`, `brandbook`, `copy`, `compliance` | `fast` |
| `visual` | `multimodal` |

### Nøkkelfunksjoner

```typescript
routeModelCall(req: ModelRequest): Promise<ModelResponse>
// Utfører LLM-kall med riktig modell/temperatur basert på tier
// Returnerer: { text, model, inputTokens, outputTokens }

parseJsonArray(text: string): unknown[]
// Ekstraherer JSON-array fra LLM-respons (matcher første [...])

parseJsonObject(text: string): Record<string, unknown>
// Ekstraherer JSON-objekt fra LLM-respons (matcher første {...})

getModelForEngine(engine: EngineType): ModelConfig
// Returnerer modellkonfigurasjon for gitt motortype

getAllModelConfigs(): Record<ModelTier, ModelConfig>
// Returnerer alle konfigurasjoner (eksponert via API for admin-grensesnitt)
```

---

## 5. Creative DNA

Hver annonsekampanje-variant tagges med strukturerte metadata som gjør det mulig å attribuere ytelse til spesifikke kreative komponenter.

### To parallelle DNA-systemer

Det finnes to DNA-tabeller med forskjellige bruksområder:

#### 1. `creative_dna` (intelligence.ts) — Pipeline-output

Brukes av Orchestrator for å tagge varianter generert via pipeline.

| Felt | Type | Beskrivelse |
|---|---|---|
| `variantId` | FK → `ad_creative_variants` | Kobling til annonsevariant |
| `hook` | text | Hook-tekst brukt |
| `trigger` | text | Emosjonell trigger (nysgjerrighet, tilhørighet, selvtillit, etc.) |
| `tone` | text | Tone (promotional, educational, emotional, direct, etc.) |
| `formatPattern` | text | Visuelt mønster (lifestyle, product_shot, ugc_style) |
| `ctaType` | text | CTA-type: `soft` (les mer) eller `hard` (kjøp nå) |
| `funnelStage` | text | `cold` / `warm` / `hot` |
| `platform` | text | Meta, Google, VG, TikTok, Snapchat |
| `visualPriority` | text | Visuell prioritet (product_top, etc.) |
| `productProminenceScore` | real | 0-1 score for produktsynlighet |
| `educationVsDirectScore` | real | Akse: edukativt ↔ direkte salg |
| `trustVsAspirationScore` | real | Akse: tillit ↔ aspirasjon |
| `performanceData` | jsonb | Ytelsesdata koblet til denne DNA-en |

#### 2. `creative_dna_tags` (marketing.ts) — Kampanjeanalyse

Brukes av Analysis Engine for å klassifisere eksisterende varianter.

| Felt | Type | Beskrivelse |
|---|---|---|
| `variantId` | varchar | Variant-ID |
| `campaignId` | varchar | Kampanje-ID |
| `hook` | text | Hook-tekst |
| `trigger` | text | Emosjonell trigger |
| `cta` | text | CTA-tekst |
| `tone` | text | Klassifisert tone |
| `visualPattern` | text | Visuelt mønster |
| `copyFramework` | text | Copy-rammeverk |
| `angleType` | text | Vinkeltype |
| `audienceSegment` | text | Målgruppesegment |
| `productSlug` | text | Produktidentifikator |

### DNA-bygging i Orchestrator

```typescript
buildCreativeDNA(angle, copySet, complianceResult, criticResult, platform, tone, funnelStage)
// hookCategory ← angle.hookCategory
// trigger ← angle.trigger
// ctaType ← regex-analyse: /kjøp|bestill|siste sjanse|nå/ → 'hard', ellers 'soft'
// format ← 'image' (standardverdi)
// complianceScore ← complianceResult.complianceScore
// criticScore ← criticResult.overallScore
```

---

## 6. Full Pipeline

**Funksjon:** `runFullPipeline()` i `server/engines/orchestrator.ts`

### Input-kontrakt

```typescript
interface PipelineInput {
  productProfile: {
    name: string;        // "Ditt Produkt"
    description: string; // Produktbeskrivelse
    ingredients: string; // Ingrediensliste
    price: string;       // "349,- (intro 179,-)"
    usp: string;         // Unikt salgsargument
  };
  brandRules: {
    tone: string;              // "Premium men tilgjengelig"
    forbiddenClaims: string[]; // EFSA-forbudte påstander
    approvedClaims: string[];  // EFSA-godkjente påstander
    primaryColor: string;      // "#D4AF37" (gull)
    secondaryColor: string;    // "#1C1C1C"
    fontFamily: string;        // "Inter, sans-serif"
    productTopRule: boolean;   // true (alltid for Ditt Produkt)
  };
  strategyBrief: {
    objective: string;      // Kampanjemål
    targetAudience: string; // Målgruppe
    message: string;        // Kjernebudskap
    tone: string;           // Ønsket tone
    platforms: string[];    // ["meta", "google", "vg"]
  };
  mediaLibrary: Array<{
    id: string; name: string; url: string;
    type: 'image' | 'video'; angle?: string; tags?: string[];
  }>;
  performancePatterns?: string; // Fra playbook
  selectedAngleIds?: string[]; // Forhåndsvalgte vinklinger
}
```

### Stegflyt

```
STEG 1: ANGLE PHASE (reasoning tier)
├── generateAngles() → 7 vinklinger via Claude
│   Prompt: Norsk, EFSA-regler, 8 hook-kategorier
│   Output: Array<GeneratedAngle>
│     { id, title, hook, hookCategory, trigger, summary,
│       recommendedPlatform, score (1-10), audienceMatch }
├── scoreAngles() → Sorter etter score
└── Velg topp 3 eller brukerspesifiserte (selectedAngleIds)

For HVER valgt vinkel:

  STEG 2: COPY PHASE (fast tier)
  ├── Avled funnelStage fra hookCategory:
  │   cold: education, news
  │   warm: social_proof, aspiration, ugc
  │   hot: fear_of_missing_out, problem_solution, emotional
  ├── CTA-tilpasning:
  │   cold: Les mer, Se mer, Oppdag
  │   warm: Prøv nå, Bestill, Se tilbud
  │   hot: Kjøp nå, Bestill nå, Siste sjanse
  ├── generatePlatformCopy() → Tekst for alle valgte plattformer
  │   Output: GeneratedCopySet { angleId, angleName, platformCopies[] }
  └── Validerer tegngrenser per plattform (se seksjon 7)

  STEG 3: VISUAL PHASE (regelbasert, ingen LLM)
  ├── selectHeroAsset()
  │   Strategi: Tag-matching mot vinkelens hookCategory
  │   Scoring: +2 for tag/name-match, +3 for front/hero angle, +1 for image
  │   Fallback: needsGeneration=true hvis mediebibliotek er tomt
  ├── buildScenePlan() → mood, belysning, bakgrunn, produktplassering, generationPrompt
  ├── buildLayoutPlan() → produktposisjon, tekstposisjon, overlay-opacity, CTA-posisjon
  └── productTopEnforced: true (alltid for Ditt Produkt)

  STEG 4: COMPLIANCE PHASE (hybrid: regex + LLM)
  ├── runClaimsCheck() → 9 regex-mønstre (se seksjon 8)
  ├── runPolicyCheck() → Plattformspesifikke regler
  ├── runAIComplianceReview() → LLM kontekstanalyse (fast tier)
  │   Genererer safeRewrites for blokkert innhold
  └── Output: ComplianceResult
  │   { complianceScore (0-100), passed (bool), warnings[],
  │     blockedClaims[], safeRewrites{}, manualReviewRequired }

  STEG 5: CRITIC PHASE (hybrid: regelbasert + LLM)
  ├── scoreHookStrength()
  │   +10: spørsmålstegn, +8: tall, +12: trigger-ord, +5: utropstegn, +8: personalisering
  │   -: generisitetsstraff
  ├── detectGenericOutput() → 14 norske generiske fraser
  │   "perfekt for deg", "prøv i dag", "ikke gå glipp av", "handle nå",
  │   "unik formel", "fantastisk resultat", "den beste", "alle elsker",
  │   "du fortjener", "ta vare på deg selv", "se forskjellen",
  │   "naturlig skjønnhet", "fra innsiden", "premium kvalitet"
  ├── scoreFunnelFit() → Matcher CTA/språk til funnel-steg
  │   Positiv: Riktig CTA-type for steg (+10 per match)
  │   Negativ: Feil CTA-type for steg (-15 per match)
  ├── suggestImprovements() → 3-5 forslag via LLM (reasoning tier)
  └── verdict: excellent (80+) | good (60+) | needs_work (40+) | weak (<40)

  STEG 6: DNA TAGGING
  └── buildCreativeDNA() → Strukturert identitet per variant
```

### Output-kontrakt

```typescript
interface PipelineResult {
  angles: GeneratedAngle[];       // Alle genererte vinklinger
  selectedAngles: GeneratedAngle[]; // Valgte vinklinger
  variants: PipelineVariant[];    // Ferdige varianter
  summary: {
    totalVariants: number;
    passedCompliance: number;
    averageCriticScore: number;
    averageComplianceScore: number;
  };
}

interface PipelineVariant {
  angle: GeneratedAngle;
  copySet: GeneratedCopySet;
  visualPlan: VisualPlan;
  complianceResult: ComplianceResult;
  criticResult: CriticResult;
  creativeDna: CreativeDNA;
}
```

---

## 7. Plattformspesifikasjoner

Copy Engine genererer tekst for 6 plattformer med strenge tegngrenser.

| Plattform | Felt | Maks tegn | CTA-format |
|---|---|---|---|
| **Meta Feed** | headline | 40 | SHOP_NOW / LEARN_MORE / SIGN_UP / ORDER_NOW |
| | primaryText | 125 | |
| | description | 30 | |
| **Meta Stories/Reels** | headlineOverlay | 30 | |
| | ctaText | 20 | |
| **VG Native** | headline | 50 | |
| | bodyText | 90 | |
| **Google Display** | headline1 | 30 | |
| | headline2 | 30 | |
| | description | 90 | |
| **TikTok** | hookScript | 100 | Hook for første 5 sekunder |
| | overlayText | 50 | |
| | cta | 20 | |
| **Snapchat** | headline | 34 | |
| | body | 45 | |

Copy Engine validerer tegngrenser og rapporterer `withinLimits` per plattform.

---

## 8. EFSA Compliance

Compliance Engine implementerer EU-regulert kontroll for kosttilskudd-markedsføring.

### Forbudte mønstre (regex-basert)

| Mønster | Årsak | Alvorlighet |
|---|---|---|
| `vil bli brun / garantert brun / sikker brun` | Lovnad om garantert resultat | `blocked` |
| `kurerer / helbreder / behandler / medisinsk` | Medisinsk påstand | `blocked` |
| `forebygger sykdom / beskytter mot kreft / hindrer / forhindrer` | Sykdomspåstand | `blocked` |
| `erstatter solkrem / trenger ikke solkrem` | Farlig helsepåstand | `blocked` |
| `klinisk bevist / vitenskapelig bevist / 100% effektiv` | Uverifisert vitenskap | `high` |
| `ingen bivirkninger / helt ufarlig / 100% trygt` | Absolutt sikkerhetspåstand | `high` |
| `lege anbefaler / doktor anbefaler` | Uspesifisert medisinsk anbefaling | `high` |
| `mirakel / revolusjonerende / banebrytende` | Overdrevet markedsføringsspråk | `medium` |
| `før og etter / dramatisk forskjell / transformasjon` | Implisert resultatgaranti | `medium` |

### Godkjente påstander (EFSA)

Disse kan brukes fritt i annonsetekst:

- Bidrar til normal hud
- Bidrar til beskyttelse av celler mot oksidativt stress
- Bidrar til normal pigmentering
- Naturlig glød / stråle innenfra
- Hudens naturlige farge
- Bidrar til normalt hår og negler

### Compliance-flyt

```
1. runClaimsCheck() — Regex mot forbudte mønstre + produktspesifikke forbud
2. runPolicyCheck() — Plattformspesifikke regler
3. runAIComplianceReview() — LLM-analyse for kontekstuell compliance
4. Beregn complianceScore (0-100)
5. Generer safeRewrites for blokkert innhold via LLM
6. Returner: { passed, warnings[], blockedClaims[], safeRewrites{} }
```

Standard disclaimer som alltid skal inkluderes:
> "Kosttilskudd erstatter ikke et variert kosthold."

---

## 9. Learning Loop

Learning Loop er det lukkede feedback-systemet som gjør at plattformen lærer fra kampanjeytelse.

### 9.1 Analysis Engine

**Fil:** `server/engines/analysis-engine.ts`

Analyserer ytelsesdata fra kampanjevarianter og mapper resultater tilbake til Creative DNA.

#### Klassifiseringslogikk

| Funksjon | Beskrivelse |
|---|---|
| `extractHookFromText(text)` | Ekstraherer hook fra første setning (maks 80 tegn) |
| `classifyTone(text)` | Klassifiserer tone basert på norske nøkkelord |
| `classifyVisualPattern(variant)` | Klassifiserer visuelt mønster basert på bilde-URL |

Tone-klassifisering:

| Tone | Trigger-ord |
|---|---|
| `promotional` | gratis, tilbud, spar, rabatt, kun |
| `educational` | visste du, forskning, studie, bevist |
| `emotional` | drøm, føl, opplev, fantastisk |
| `direct` | prøv nå, bestill, kjøp, start |
| `problem_solution` | problem, løsning, sliter, plage |
| `neutral` | (fallback) |

#### Analyse-output

```typescript
interface AnalysisResult {
  winningPatterns: PatternResult[];  // Mønstre med score > 60
  losingPatterns: PatternResult[];   // Mønstre med score < 40
  hookPerformance: Record<string, DimensionPerformance>;
  ctaPerformance: Record<string, DimensionPerformance>;
  visualPatternPerformance: Record<string, DimensionPerformance>;
  nextTestRecommendations: Array<{
    recommendation: string;
    rationale: string;
    priority: string;
  }>;
  summary: string;
  variantsAnalyzed: number;
}

interface DimensionPerformance {
  impressions: number;
  clicks: number;
  conversions: number;
  roas: number;
  ctr: number;
}
```

### 9.2 Playbook Engine

**Fil:** `server/engines/playbook-engine.ts`

Vedlikeholder en kumulativ kunnskapsbase per produkt.

#### Database-tabell: `learning_loop_playbooks` (marketing.ts)

| Felt | Type | Beskrivelse |
|---|---|---|
| `productSlug` | text (unique) | Unik produktidentifikator |
| `productName` | text | Produkt visningsnavn |
| `winningHooks` | jsonb (string[]) | Liste over hooks som fungerer |
| `winningCtas` | jsonb (string[]) | CTAer med best ROAS |
| `winningVisualPatterns` | jsonb (string[]) | Visuelle mønstre som konverterer |
| `winningTriggers` | jsonb (string[]) | Emosjonelle triggere som virker |
| `losingPatterns` | jsonb (string[]) | Mønstre som underpresterer |
| `doNotRepeat` | jsonb (string[]) | Subset av losingPatterns (se under) |
| `bestPerformingTone` | text | Tone med best ytelse |
| `bestAudience` | text | Målgruppe med best ytelse |
| `avgWinningRoas` | real | Gjennomsnittlig ROAS for vinnende mønstre |
| `avgWinningCtr` | real | Gjennomsnittlig CTR for beste hook |
| `totalAnalysisRuns` | integer | Antall analyser utført |
| `lastAnalysisAt` | timestamp | Tidspunkt for siste analyse |

#### Merge-logikk

`applyPlaybookUpdate()` bruker `mergeUnique()` for å legge til nye mønstre uten å slette eksisterende:

```
1. Hent eksisterende playbook for productSlug
2. Ekstraher vinnende hooks/CTAs/visuelle mønstre/triggere fra analysisResult
3. mergeUnique(existing, new) → Kombiner uten duplikater
4. Oppdater avgWinningRoas og avgWinningCtr
5. Inkrementer totalAnalysisRuns
```

#### doNotRepeat-filtrering

`doNotRepeat` fylles med `losingPatterns.filter(p => p.score > 50)`. **Viktig:** Analysis Engine bruker score som **relativ viktighetsrangering** (0-100) for tapende mønstre, der høyere score = mer signifikant taper. `score > 50` betyr altså "de mest signifikante taperne" — mønstre som bør unngås i fremtidige genereringer.

### 9.3 Campaign Analysis Flow

```typescript
runCampaignAnalysisFlow(campaignId: string, productSlug?: string)
  1. Hent kampanje fra DB
  2. Opprett analysisRun (status: "running") i analysis_runs
  3. runFullAnalysis(campaignId, slug) → AnalysisResult
  4. applyPlaybookUpdate(slug, productName, analysis) → Merge med playbook
  5. Lagre resultater i analysisRuns (status: "completed")
  → Returnerer: { analysisRunId, analysis, playbookUpdated, productSlug }

runProductAnalysisFlow(productSlug: string)
  → Analyserer alle varianter for et produkt (på tvers av kampanjer)
  → Samme flyt som kampanjeanalyse men filtrerer på productSlug
```

#### Database-tabell: `analysis_runs` (marketing.ts)

Lagrer historikk over alle analyser med komplett resultat:

| Felt | Type |
|---|---|
| `type` | text ("campaign" / "product") |
| `campaignId` | varchar (nullable) |
| `productSlug` | text (nullable) |
| `status` | text ("pending" / "running" / "completed" / "failed") |
| `winningPatterns` | jsonb |
| `losingPatterns` | jsonb |
| `hookPerformance` | jsonb |
| `ctaPerformance` | jsonb |
| `visualPatternPerformance` | jsonb |
| `nextTestRecommendations` | jsonb |
| `summary` | text |
| `variantsAnalyzed` | integer |
| `playbookUpdated` | boolean |

---

## 10. Strategy Briefs & Testhypoteser

**Fil:** `server/engines/strategy-engine.ts`

### Brief-generering

`buildStrategyBrief()` genererer strukturerte briefs basert på:

1. **Produktprofil** — USP-er, målgrupper, godkjente/forbudte påstander
2. **Brandregler** — Tone-ord, layout-regler, visuelle krav
3. **Playbook** — Vinnende mønstre fra tidligere (hvis tilgjengelig)
4. **Funnel-steg** — Bestemmer testvariabler og formater

#### Testvariabler per funnel-steg

| Steg | Testvariabler |
|---|---|
| **Cold** | hook_category, educational_depth, awareness_cta |
| **Warm** | social_proof_type, offer_framing, urgency_level |
| **Hot** | discount_type, scarcity, direct_cta_variant |

#### Anbefalte formater per funnel-steg

| Steg | Formater |
|---|---|
| **Cold** | carousel, article_native, video_explainer |
| **Warm** | single_image, ugc_testimonial, story_sequence |
| **Hot** | single_image_offer, countdown, retargeting_banner |

### Testhypoteser

Opprettes automatisk ved brief-generering via `generateHypotheses()`:

```typescript
interface TestHypothesis {
  hypothesis: string;         // "Education-hook gir høyere CTR enn emotional"
  variable: string;           // "hook_category"
  expectedOutcome: string;    // "CTR > 2.5%"
  actualOutcome?: string;     // Fylles etter testing
  status: string;             // "pending" → "testing" → "confirmed" / "rejected"
  confidenceScore?: number;   // 0-1 etter evaluering
}
```

### Database-tabeller (intelligence.ts)

#### `strategy_briefs`

| Felt | Beskrivelse |
|---|---|
| `productId` | FK til products |
| `goal` | Kampanjemål |
| `funnelStage` | cold / warm / hot |
| `primaryHook` | Valgt primærhook fra USP-er |
| `secondaryHooks` | Backup-hooks (max 3) |
| `testVariables` | Variabler som skal testes |
| `fixedVariables` | Variabler som holdes konstant |
| `recommendedFormats` | Anbefalte annonsformater |
| `targetAudience` | Målgruppe |
| `toneDirective` | Tone-instruks |
| `briefJson` | Komplett brief som JSON |

#### `test_hypotheses`

| Felt | Beskrivelse |
|---|---|
| `strategyBriefId` | FK til strategy_briefs |
| `hypothesis` | Hypotesetekst |
| `variable` | Variabel som testes |
| `expectedOutcome` | Forventet resultat |
| `actualOutcome` | Faktisk resultat (nullable) |
| `status` | pending / testing / confirmed / rejected |
| `confidenceScore` | 0-1 (nullable) |

---

## 11. Brand Research Engine

**Fil:** `server/engines/brand-research-engine.ts`

Automatisert markedsforskning som crawler domener og ekstraherer brand voice.

### Arbeidsflyt

```
crawlDomain(domain: string, productId?: string)

  1. FETCH: Hent HTML fra opp til 10 sider
     ├── fetchPageHtml() med 15s timeout
     ├── User-Agent: "BrandResearchBot/1.0"
     └── Feilhåndtering per side

  2. EXTRACT: Ekstraher strukturert data per side
     ├── Tittel, meta-description, OG-bilde
     ├── Headings (h1-h6)
     ├── Paragraphs (20-1000 tegn)
     ├── CTAs (buttons, links med CTA-språk)
     └── Images (src, alt, type-klassifisering)

  3. ANALYZE: AI-analyse av brand voice (reasoning tier)
     ├── toneWords: Ord som definerer tonen
     ├── avoidWords: Ord som unngås
     ├── voiceStyle: Overordnet stilbeskrivelse
     ├── colorPalette: Identifiserte farger
     ├── typography: Identifiserte fonter
     ├── keyMessages: Nøkkelbudskap
     ├── emotionalTone: Emosjonell grunntone
     ├── targetAudienceInferred: Antatt målgruppe
     ├── brandPersonality: Merkepersonlighet
     └── visualStyle: Visuell stil

  4. STORE: Lagre i brandResearchScans + brandGalleryAssets

applyResearchToBrandbook(scanId: string, brandbookId: string)
  → Overfører brand voice-analyse som brand_rules til valgt brandbook
  → Oppretter regler for tone, visual, layout basert på funn
```

### Database-tabeller (intelligence.ts)

#### `brand_research_scans`

| Felt | Type | Beskrivelse |
|---|---|---|
| `domain` | text | Skannet domene |
| `productId` | varchar (nullable) | Tilknyttet produkt |
| `pages` | jsonb | Array av side-metadata |
| `extractedTexts` | jsonb | Array av ekstruhert tekst per side |
| `extractedImages` | jsonb | Array av bilder med alt-tekst |
| `brandVoiceAnalysis` | jsonb | AI-analyse av brand voice |
| `status` | text | pending / completed / failed |

#### `brand_gallery_assets`

| Felt | Type | Beskrivelse |
|---|---|---|
| `productId` | varchar (nullable) | Tilknyttet produkt |
| `category` | text | Kategori (logo, product, lifestyle, etc.) |
| `name` | text | Asset-navn |
| `url` | text | Asset-URL |
| `objectPath` | text | Objektlagringsbane |
| `tags` | jsonb (string[]) | Søkbare tags |
| `metadata` | jsonb | Ekstra metadata |
| `width` / `height` | integer | Dimensjoner |

---

## 12. Database-skjema

### Oversikt over skjemafiler

Skjemaet er fordelt over to filer med forskjellige ansvarsområder:

| Fil | Tabeller | Ansvar |
|---|---|---|
| `shared/schema/intelligence.ts` | products, product_profiles, brandbooks, brand_rules, creative_dna, product_playbooks, strategy_briefs, test_hypotheses, llm_runs, orchestration_runs, brand_gallery_assets, brand_research_scans | Produktkunnskap, pipeline-generering, observabilitet |
| `shared/schema/marketing.ts` | learning_loop_playbooks, creative_dna_tags, analysis_runs | Kampanjeanalyse, learning loop, ytelsesmåling |

### Relasjoner

```
products
  ├── product_profiles (1:1 via productId)
  ├── brandbooks (1:many via productId)
  │   └── brand_rules (1:many via brandbookId)
  ├── product_playbooks (1:1 via productId)
  ├── strategy_briefs (1:many via productId)
  │   └── test_hypotheses (1:many via strategyBriefId)
  ├── brand_gallery_assets (1:many via productId)
  └── brand_research_scans (1:many via productId)

ad_creative_variants (fra marketing.ts)
  ├── creative_dna (1:1 via variantId)
  └── creative_dna_tags (1:many via variantId)

ad_campaigns (fra marketing.ts)
  └── analysis_runs (1:many via campaignId)

learning_loop_playbooks
  └── Kobling via productSlug (ikke FK)
```

### Indekser

Alle tabeller har relevante indekser for ytelse:

| Tabell | Indekser |
|---|---|
| `creative_dna` | variant_id, hook, platform, funnel_stage |
| `creative_dna_tags` | variant_id, campaign_id, product_slug |
| `analysis_runs` | campaign_id, product_slug, status |
| `orchestration_runs` | pipeline_type, status, created_at |
| `llm_runs` | engine, created_at |
| `brand_rules` | brandbook_id, category |
| `strategy_briefs` | product_id, status |

---

## 13. API-referanse

**Fil:** `server/routes/creative-intelligence.ts` (1071 linjer)

Alle endepunkter krever admin-autentisering (`requireAdmin` middleware).

### 13.1 Produktkunnskap

| Metode | Endpoint | Beskrivelse |
|---|---|---|
| GET | `/api/creative-intelligence/products` | Hent alle produkter |
| POST | `/api/creative-intelligence/products` | Opprett produkt |
| PUT | `/api/creative-intelligence/products/:id` | Oppdater produkt |
| DELETE | `/api/creative-intelligence/products/:id` | Slett produkt (+ profiler) |
| GET | `/api/creative-intelligence/profiles` | Hent alle produktprofiler |
| GET | `/api/creative-intelligence/profiles/:productId` | Hent profil for produkt |
| POST | `/api/creative-intelligence/profiles` | Opprett profil |
| PUT | `/api/creative-intelligence/profiles/:id` | Oppdater profil |
| POST | `/api/creative-intelligence/seed-royal-tan` | Seed Ditt Produkt produkt + profil + brandbook |

### 13.2 Brandbook & Regler

| Metode | Endpoint | Beskrivelse |
|---|---|---|
| GET | `/api/creative-intelligence/brandbooks` | Hent alle brandbooks |
| POST | `/api/creative-intelligence/brandbooks` | Opprett brandbook |
| PUT | `/api/creative-intelligence/brandbooks/:id` | Oppdater brandbook |
| GET | `/api/creative-intelligence/brand-rules/:brandbookId` | Hent regler for brandbook |
| POST | `/api/creative-intelligence/brand-rules` | Opprett regel |
| PUT | `/api/creative-intelligence/brand-rules/:id` | Oppdater regel |
| DELETE | `/api/creative-intelligence/brand-rules/:id` | Slett regel |

### 13.3 Creative DNA

| Metode | Endpoint | Beskrivelse |
|---|---|---|
| GET | `/api/creative-intelligence/creative-dna` | Hent DNA-tags (query: `limit`, default 50, max 200) |
| POST | `/api/creative-intelligence/creative-dna` | Opprett DNA |
| PUT | `/api/creative-intelligence/creative-dna/:id` | Oppdater DNA |
| DELETE | `/api/creative-intelligence/creative-dna/:id` | Slett DNA |

### 13.4 Playbooks

| Metode | Endpoint | Beskrivelse |
|---|---|---|
| GET | `/api/creative-intelligence/playbooks` | Hent alle playbooks (product_playbooks) |
| GET | `/api/creative-intelligence/playbooks/:productId` | Hent playbook for produkt |
| POST | `/api/creative-intelligence/playbooks` | Opprett playbook |
| PUT | `/api/creative-intelligence/playbooks/:id` | Oppdater playbook |
| DELETE | `/api/creative-intelligence/playbooks/:id` | Slett playbook |

### 13.5 Strategy Briefs & Hypoteser

| Metode | Endpoint | Beskrivelse |
|---|---|---|
| GET | `/api/creative-intelligence/strategy-briefs` | Hent alle briefs |
| POST | `/api/creative-intelligence/strategy-briefs` | Opprett brief manuelt |
| PUT | `/api/creative-intelligence/strategy-briefs/:id` | Oppdater brief |
| DELETE | `/api/creative-intelligence/strategy-briefs/:id` | Slett brief + tilhørende hypoteser |
| POST | `/api/creative-intelligence/strategy-briefs/generate` | **AI-generer brief** (krever productId, goal, funnelStage) |
| GET | `/api/creative-intelligence/hypotheses` | Hent alle hypoteser |
| GET | `/api/creative-intelligence/hypotheses/:briefId` | Hent hypoteser for brief |
| POST | `/api/creative-intelligence/hypotheses` | Opprett hypotese |
| PUT | `/api/creative-intelligence/hypotheses/:id` | Oppdater hypotese |
| DELETE | `/api/creative-intelligence/hypotheses/:id` | Slett hypotese |

### 13.6 AI Pipeline (Kreativ produksjon)

| Metode | Endpoint | Beskrivelse | LLM |
|---|---|---|---|
| POST | `/api/admin/creative-intelligence/angles` | Generer markedsføringsvinklinger | ✅ reasoning |
| POST | `/api/admin/creative-intelligence/copy` | Generer plattformtilpasset tekst | ✅ fast |
| POST | `/api/admin/creative-intelligence/visual` | Bygg visuell plan | ❌ regelbasert |
| POST | `/api/admin/creative-intelligence/compliance` | Kjør compliance-sjekk | ✅ fast |
| POST | `/api/admin/creative-intelligence/critic` | Kjør kvalitetsvurdering | ✅ reasoning |
| POST | `/api/admin/creative-intelligence/rewrite` | Omskriv tekst med instruksjon | ✅ fast |
| POST | `/api/admin/creative-intelligence/compress` | Komprimer tekst til maks tegn | ✅ fast |
| POST | `/api/admin/creative-intelligence/pipeline` | **Kjør full pipeline** (5 steg) | ✅ multi |

### 13.7 Performance Analytics & Learning Loop

| Metode | Endpoint | Beskrivelse |
|---|---|---|
| POST | `/api/admin/intelligence/analyze-campaign` | Analyser kampanje + oppdater playbook |
| POST | `/api/admin/intelligence/analyze-product` | Analyser alle varianter for produkt |
| GET | `/api/admin/intelligence/playbooks` | Learning loop playbooks (learning_loop_playbooks) |
| GET | `/api/admin/intelligence/playbook/:productSlug` | Playbook per produkt (by slug) |
| GET | `/api/admin/intelligence/learning-summary/:productSlug` | Komplett læringsoversikt med anbefalinger |
| GET | `/api/admin/intelligence/recommendations/:productSlug` | Kun anbefalinger (topHooks, topCtas, avoidPatterns) |
| POST | `/api/admin/intelligence/strategy-brief` | Generer strategianbefaling basert på playbook |
| GET | `/api/admin/intelligence/analysis-history` | Analysehistorikk (query: campaignId, productSlug, limit) |
| GET | `/api/admin/intelligence/overview` | Samlet oversikt (analyse + playbooks) |

### 13.8 Brand Research & Galleri

| Metode | Endpoint | Beskrivelse |
|---|---|---|
| GET | `/api/creative-intelligence/research/scans` | Hent skanninger (query: productId) |
| GET | `/api/creative-intelligence/research/scans/:id` | Hent skanning per ID |
| POST | `/api/creative-intelligence/research/scan` | Start ny domene-skanning (body: domain, productId?) |
| POST | `/api/creative-intelligence/research/apply-to-brandbook` | Overfør funn til brandbook (body: scanId, brandbookId) |
| DELETE | `/api/creative-intelligence/research/scans/:id` | Slett skanning |
| GET | `/api/creative-intelligence/gallery` | Hent galleri-assets (query: productId) |
| POST | `/api/creative-intelligence/gallery` | Opprett asset |
| PUT | `/api/creative-intelligence/gallery/:id` | Oppdater asset |
| DELETE | `/api/creative-intelligence/gallery/:id` | Slett asset |

### 13.9 System & Observabilitet

| Metode | Endpoint | Beskrivelse |
|---|---|---|
| GET | `/api/creative-intelligence/orchestration-runs` | Pipeline-historikk (siste 50) |
| GET | `/api/creative-intelligence/orchestration-runs/:id` | Detaljer per pipeline-kjøring |
| PUT | `/api/creative-intelligence/orchestration-runs/:id` | Oppdater kjøring |
| DELETE | `/api/creative-intelligence/orchestration-runs/:id` | Slett kjøring |
| GET | `/api/creative-intelligence/llm-runs` | LLM-kallhistorikk (siste 20) |
| GET | `/api/creative-intelligence/model-config` | Aktiv modellkonfigurasjon (tiers + mapping) |
| GET | `/api/creative-intelligence/overview` | Systemtellere (products, profiles, brandbooks, dna, playbooks, briefs, llmRuns) |

---

## 14. Performance Analytics

### 14.1 Prediction Engine

**Fil:** `server/prediction-engine.ts`

ML-basert konverteringsprediksjon med TensorFlow.js og K-means clustering.

#### 14 atferdsfeatures

| # | Feature | Beskrivelse | Type |
|---|---|---|---|
| 1 | `total_pages` | Antall sidevisninger i sesjon | Numerisk |
| 2 | `total_time_s` | Total tid på nettstedet (sekunder) | Numerisk |
| 3 | `max_scroll_depth` | Maksimal scrolldybde (0-100) | Numerisk |
| 4 | `avg_scroll_depth` | Gjennomsnittlig scrolldybde | Numerisk |
| 5 | `cta_click_count` | Antall CTA-klikk | Numerisk |
| 6 | `exit_intent_count` | Antall exit-intent hendelser | Numerisk |
| 7 | `form_interactions` | Antall skjemainteraksjoner | Numerisk |
| 8 | `pages_before_checkout` | Sider besøkt før checkout | Numerisk |
| 9 | `content_depth` | Innholdsdybde (antall kategorier besøkt) | Numerisk |
| 10 | `device_mobile` | Mobil enhet | Binær (0/1) |
| 11 | `traffic_source_paid` | Betalt trafikk | Binær (0/1) |
| 12 | `visit_count` | Totalt antall besøk (returbesøkende) | Numerisk |
| 13 | `time_of_day` | Klokkeslett normalisert 0-1 | Numerisk |
| 14 | `funnel_depth` | Funnel-dybde (0-5) | Numerisk |

#### Innholdskategorisering

Sider klassifiseres i kategorier for `content_depth`-beregning:

| URL-mønster | Kategori |
|---|---|
| `/virkestoffer`, `/teknologi`, `/maksimal-opptak` | ingredienser |
| `/historier` | kundehistorier |
| `/bestill` | checkout |
| `/blogg` | reviews |
| `/support`, `/vilkar`, `/angrerett` | praktisk |
| `/` | hjem |

#### Modellarkitektur

- **Type:** Dense neural network (TensorFlow.js)
- **Skalering:** Min-max normalisering per feature
- **Trening:** Basert på 90 dagers besøkerdata
- **Lagring:** `/tmp/conversion-model/`
- **Clustering:** K-means (ml-kmeans) for besøkersegmentering

### 14.2 Segment Service

**Fil:** `server/services/segment-service.ts`

Dynamisk audience-segmentering med støtte for 5 datakilde-typer.

#### Tilgjengelige felt per kilde

| Kilde | Felt |
|---|---|
| `order` | phone, email, city, order_value, created_at, utm_source, utm_medium, utm_campaign, fraud_score, status |
| `customer` | subscription_status, subscription_duration_days, total_renewals, clv, rfm_segment, total_orders, total_revenue, first_utm_source |
| `behavior` | max_scroll_depth, cta_click_count, visit_count |
| `funnel` | funnel_step |
| `ml` | visitor_cluster, conversion_probability |

#### Operatorer

| Operator | Beskrivelse |
|---|---|
| `equals` | Eksakt match |
| `not_equals` | Ikke lik |
| `contains` | Inneholder (tekst) |
| `greater_than` | Større enn (numerisk) |
| `less_than` | Mindre enn (numerisk) |
| `in_last_days` | Innenfor siste N dager |
| `is_not_null` | Har verdi |
| `in_list` | Finnes i liste |

#### Audience Sync

- **PII-hashing:** SHA-256 hashing av telefon og e-post før ekstern sending
- **Meta Custom Audiences:** Synk segmenter til Facebook Custom Audience API
- **Google Customer Match:** Synk til Google Ads Customer Match
- **Value-based audiences:** Støtter CLV-vektet audience-opprettelse
- **Lookalike:** Kan opprette lookalike-audiences basert på kildesegment

---

## 15. Admin-grensesnitt

### Creative Intelligence i MatrixCORE

Creative Intelligence er tilgjengelig via MatrixCORE admin-panelet med følgende arbeidsflyter:

#### Produktkunnskap

1. **Produkter** — Opprett/rediger produkter og produktprofiler
2. **Brandbooks** — Administrer merkevareregler per produkt
3. **Brand Research** — Start domene-skanninger for konkurrentanalyse
4. **Galleri** — Administrer mediebibliotek med kategorier og tags

#### Kreativ produksjon

1. **Generer vinklinger** — AI-genererte markedsføringsvinklinger basert på strategi
2. **Generer tekst** — Plattformtilpasset annonsetekst per vinkel
3. **Visuell plan** — Automatisk layout- og asset-planlegging
4. **Compliance-sjekk** — EFSA-validering med auto-rewrite
5. **Kvalitetsvurdering** — Critic-scoring med forbedringsforslag
6. **Full pipeline** — Alt i ett: Vinkel → Tekst → Visuell → Compliance → Kritikk

#### Performance Analytics

1. **Kampanjeanalyse** — Analyser kampanjeytelse og oppdater playbook
2. **Produktanalyse** — Analyser alle varianter for et produkt
3. **Playbooks** — Se kumulativ læring per produkt
4. **Anbefalinger** — Få AI-genererte anbefalinger for neste kampanje
5. **Analysehistorikk** — Se alle tidligere analyser

#### System

1. **Pipeline-historikk** — Se alle orchestration-kjøringer med steg-detaljer
2. **LLM-logg** — Se alle AI-kall med modell, tokens og varighet
3. **Modellkonfig** — Se aktiv modellkonfigurasjon
4. **Oversikt** — Systemtellere

### Seed Ditt Produkt

For å initialisere systemet med Ditt Produkt-data:

```
POST /api/creative-intelligence/seed-royal-tan

Oppretter:
1. Product: "Ditt Produkt" (slug: "royal-tan")
2. ProductProfile med:
   - USP-er, godkjente/forbudte påstander
   - Målgrupper, innvendinger, kjøpsdrivere
   - Ingredienser og prisinfo
3. Brandbook med regler:
   - Tone: Premium men tilgjengelig
   - Farger: Gull (#D4AF37), Svart (#1C1C1C)
   - Layout: productTopRule = true
```

---

## 16. Partner Portal

Partners i Ditt Selskap-portalen har **ikke direkte tilgang** til Creative Intelligence-funksjonalitet. Partners jobber med ferdige kampanjer og varianter som er opprettet via Creative Intelligence i admin-panelet.

Partnerenes arbeidsflyt er:
1. Admin oppretter kampanjer via Creative Intelligence pipeline
2. Varianter (med Creative DNA-tags) publiseres i kampanjer
3. Partners ser og rapporterer på sine tildelte kampanjer
4. Ytelsesdata fra partnerens kampanjer mates tilbake til Learning Loop

---

## 17. Reimplementeringsguide

Hvis systemet skal reimplementeres fra bunnen av, følg denne rekkefølgen:

### Fase 1: Datamodell

1. Implementer `shared/schema/intelligence.ts` — Alle produktkunnskap-tabeller
2. Implementer Creative Intelligence-tabellene i `shared/schema/marketing.ts` — learning_loop_playbooks, creative_dna_tags, analysis_runs
3. Kjør `npm run db:push` for å synkronisere skjema

### Fase 2: CRUD-motorer

1. `product-engine.ts` — CRUD + seedRoyalTanProfile
2. `brandbook-engine.ts` — CRUD + seedRoyalTanBrandbook + parseBrandbook
3. `strategy-engine.ts` — CRUD + buildStrategyBrief + generateHypotheses

### Fase 3: Model Router

1. `model-router.ts` — routeModelCall, parseJsonArray, parseJsonObject
2. Konfigurer Anthropic SDK-klient i `server/anthropic/client.ts`
3. Test med enkel prompt for å verifisere tilkobling

### Fase 4: AI-motorer (kan bygges parallelt)

1. `angle-engine.ts` — generateAngles, scoreAngles, classifyAngles
2. `copy-engine.ts` — generatePlatformCopy, rewriteCopy, compressCopy
3. `compliance-engine.ts` — runClaimsCheck, runPolicyCheck, runFullComplianceCheck
4. `critic-engine.ts` — scoreHookStrength, detectGenericOutput, scoreFunnelFit, runFullCritic

### Fase 5: Regelbaserte motorer

1. `visual-engine.ts` — selectHeroAsset, buildScenePlan, buildLayoutPlan, buildVisualPlan
2. `analysis-engine.ts` — mapPerformanceToDNA, runFullAnalysis

### Fase 6: Koordinering & Learning Loop

1. `orchestrator.ts` — runPipeline, runFullPipeline, buildCreativeDNA
2. `playbook-engine.ts` — applyPlaybookUpdate, buildProductLearningSummary
3. Koble kampanjeanalyse → playbook-oppdatering (runCampaignAnalysisFlow)

### Fase 7: Brand Research

1. `brand-research-engine.ts` — crawlDomain, applyResearchToBrandbook
2. Krever HTTP-fetch (ikke Puppeteer) for domene-crawling

### Fase 8: API-ruter

1. `server/routes/creative-intelligence.ts` — Registrer alle 60+ endepunkter
2. Test hvert domene uavhengig

### Fase 9: Performance Analytics

1. `server/prediction-engine.ts` — Feature-ekstraksjon, TensorFlow.js modell, K-means
2. `server/services/segment-service.ts` — Dynamisk segmentering, audience sync

### Kritiske avhengigheter

| Avhengighet | NPM-pakke | Bruksområde |
|---|---|---|
| Anthropic SDK | `@anthropic-ai/sdk` | Model Router → Claude |
| Drizzle ORM | `drizzle-orm` | Alle DB-operasjoner |
| Zod | `zod` | Request-validering |
| TensorFlow.js | `@tensorflow/tfjs` | Konverteringsprediksjon |
| K-means | `ml-kmeans` | Besøker-clustering |

---

## 18. Planlagt funksjonalitet

Følgende funksjoner er beskrevet i systemarkitekturen men ikke fullstendig implementert:

### Planlagt

- **Automatisert test-styring:** Systemet analyserer og anbefaler, men implementerer ikke automatisk skaler/stopp/iterer-handlinger
- **Playbook-til-pipeline-kobling:** Playbook-data kan mates inn som `performancePatterns` i pipeline, men denne koblingen er manuell
- **Multi-produkt-støtte:** Systemet er designet for flere produkter, men kun Ditt Produkt er seedet
- **Visuell produksjon:** Visual Engine bygger planer, men faktisk bildeproduksjon (AI-scenegenerering + produktoverlegg) håndteres av Kreativt Verksted, ikke Creative Intelligence
- **Audience Sync-automatisering:** Segment Service støtter Meta/Google sync, men krever manuelle API-nøkler og konfigurering

### Arkitektoniske forbedringer å vurdere

- Konsolidering av dual-schema (creative_dna vs creative_dna_tags, product_playbooks vs learning_loop_playbooks)
- Automatisk playbook-injection i pipeline (i stedet for manuell performancePatterns-streng)
- Sanntids-webhook for playbook-oppdateringer (varsle når nye mønstre identifiseres)
- A/B-testing-integrasjon mellom Strategy Briefs og Experiments-modulen

---

## 19. Filreferanse

### Motorer (`server/engines/`)

| Fil | Linjer | Beskrivelse |
|---|---|---|
| `orchestrator.ts` | 539 | Pipeline-koordinering, Creative DNA, kampanjeanalyseflyt |
| `model-router.ts` | 119 | AI-modellruting og LLM-kall |
| `angle-engine.ts` | 133 | Vinkelgenerering via Claude |
| `copy-engine.ts` | 206 | Plattformtilpasset tekstgenerering |
| `visual-engine.ts` | 191 | Visuell planlegging (regelbasert) |
| `compliance-engine.ts` | 171 | EFSA compliance (regex + LLM) |
| `critic-engine.ts` | 164 | Kvalitetsvurdering (regelbasert + LLM) |
| `analysis-engine.ts` | 433 | Ytelsesanalyse og mønsteridentifikasjon |
| `playbook-engine.ts` | 152 | Kumulativ læring per produkt |
| `strategy-engine.ts` | 300 | Strategibriefs og testhypoteser |
| `product-engine.ts` | 159 | Produktkatalog CRUD |
| `brandbook-engine.ts` | 143 | Brandbook CRUD |
| `brand-research-engine.ts` | 358 | Domene-crawling og brand voice-analyse |

### Ruter

| Fil | Linjer | Beskrivelse |
|---|---|---|
| `server/routes/creative-intelligence.ts` | 1071 | 60+ API-endepunkter for hele CI-laget |

### Skjema

| Fil | Tabeller |
|---|---|
| `shared/schema/intelligence.ts` | products, product_profiles, brandbooks, brand_rules, creative_dna, product_playbooks, strategy_briefs, test_hypotheses, llm_runs, orchestration_runs, brand_gallery_assets, brand_research_scans |
| `shared/schema/marketing.ts` | learning_loop_playbooks, creative_dna_tags, analysis_runs (+ ad_campaigns, ad_creatives, ad_creative_variants, etc.) |

### Tjenester

| Fil | Beskrivelse |
|---|---|
| `server/services/segment-service.ts` | Audience-segmentering med 5 datakilde-typer |
| `server/services/ads-ai-analysis-service.ts` | AI kampanjeanalyse (bruker analysis-engine) |

### ML/Prediksjon

| Fil | Beskrivelse |
|---|---|
| `server/prediction-engine.ts` | TensorFlow.js konverteringsprediksjon + K-means clustering |
