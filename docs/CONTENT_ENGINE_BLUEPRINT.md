# Innholdsproduksjonsmotor — Komplett Systembeskrivelse

> Denne dokumentasjonen beskriver hele det automatiske innholdsproduksjonssystemet for betakaroten.plus.
> Den er skrevet for å kunne brukes som mal for å bygge tilsvarende systemer for andre tjenester, produkter og nettsider.

---

## Innholdsfortegnelse

1. [Systemarkitektur — Oversikt](#1-systemarkitektur--oversikt)
2. [Scheduler — Hjernen i systemet](#2-scheduler--hjernen-i-systemet)
3. [Søkeordsmotor](#3-søkeordsmotor)
4. [Innholdsplanlegging (Content Plan)](#4-innholdsplanlegging-content-plan)
5. [Cold-Start Strategi & Faser](#5-cold-start-strategi--faser)
6. [Artikkelmaler (Templates)](#6-artikkelmaler-templates)
7. [AI-generering av artikler](#7-ai-generering-av-artikler)
8. [Bilde-pipeline](#8-bilde-pipeline)
9. [SEO-scoring & Auto-forbedring](#9-seo-scoring--auto-forbedring)
10. [CTA-generering (Call-to-Action)](#10-cta-generering-call-to-action)
11. [Publisering & Distribusjon](#11-publisering--distribusjon)
12. [Sitemap-arkitektur](#12-sitemap-arkitektur)
13. [IndexNow & Søkemotornotifisering](#13-indexnow--søkemotornotifisering)
14. [robots.txt & AI-crawler-regler](#14-robotstxt--ai-crawler-regler)
15. [llms.txt — AI-søkemotoroptimalisering](#15-llmstxt--ai-søkemotoroptimalisering)
16. [SEO Audit Engine](#16-seo-audit-engine)
17. [AI-minne & Selvlæring](#17-ai-minne--selvlæring)
18. [Rangering & Ytelsesmåling](#18-rangering--ytelsesmåling)
19. [Innholdsoppfriskning (Content Refresh)](#19-innholdsoppfriskning-content-refresh)
20. [Google Search Console — Integrasjon](#20-google-search-console--integrasjon)
21. [Hvordan tilpasse for et nytt prosjekt](#21-hvordan-tilpasse-for-et-nytt-prosjekt)

---

## 1. Systemarkitektur — Oversikt

```
┌─────────────────────────────────────────────────────────────────┐
│                        SCHEDULER                                │
│         (hver 3. time: full pipeline, hvert 5. min: hurtigjobb) │
└──────┬──────────┬──────────┬──────────┬──────────┬──────────────┘
       │          │          │          │          │
       ▼          ▼          ▼          ▼          ▼
  Søkeords-   Innholds-   Artikkel-   Publiser-  Innholds-
  research    planlegging  generering  ing        oppfriskning
       │          │          │          │          │
       ▼          ▼          ▼          ▼          ▼
  ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐
  │DataFor │ │Content │ │Claude  │ │IndexNow│ │SEO     │
  │SEO API │ │Plan DB │ │API     │ │+ Ping  │ │Scorer  │
  └────────┘ └────────┘ └────────┘ └────────┘ └────────┘
                           │
                    ┌──────┴──────┐
                    │             │
                    ▼             ▼
               ┌────────┐   ┌────────┐
               │Bilder  │   │Intern  │
               │Pipeline│   │Lenking │
               └────────┘   └────────┘
```

### Nøkkelfiler

| Fil | Ansvar |
|-----|--------|
| `server/scheduler/index.ts` | Hovedscheduler — starter alle automatiske jobber |
| `server/scheduler/content-jobs.ts` | All innholdsproduksjonslogikk |
| `server/keyword-research.ts` | Søkeordoppdagelse og scoring |
| `server/cold-start-strategy.ts` | Faser, maler, malfordelinger, CTA-stil |
| `server/anthropic.ts` | Claude AI-integrasjon for generering |
| `server/seo-scorer.ts` | SEO/LIX/LLM/Konverteringsscore |
| `server/sitemap.ts` | Sitemap index + 6 sub-sitemaps + llms.txt |
| `server/indexnow.ts` | Søkemotornotifisering (IndexNow, Google/Bing ping) |
| `server/seo-audit.ts` | 25+ SEO-sjekker med auto-fix |
| `server/image-pipeline.ts` | Pexels + AI-bildegenerering |
| `server/internal-linker.ts` | Automatisk internlenking |
| `server/google-search-console.ts` | Google Search Console API-integrasjon |
| `shared/schema.ts` | Databaseskjema (Drizzle ORM) |

---

## 2. Scheduler — Hjernen i systemet

Scheduleren kjører to separate løkker:

### Hurtigjobber (hvert 5. minutt)
- Publiserer planlagte artikler (`publishScheduledArticles`)
- Avpubliserer utgåtte artikler (`unpublishScheduledArticles`)
- Retry av feilede konverteringer

### Full pipeline (hver 3. time)
1. **`processAutoPipeline()`** — Fyller innholdsplanen med nye søkeord og emner
2. **`processContentPlanAutoGeneration()`** — Genererer artikler for godkjente planpunkter
3. **`processScheduledPublishing()`** — Publiserer klare artikler
4. **`processContentRefresh()`** — Oppdaterer svake artikler (ukentlig)
5. **`processPerformanceMemory()`** — Lærer fra topp-artikler (ukentlig)
6. **`processRankTracking()`** — Sjekker søkeordrangeringer (daglig)

### Kode (server/scheduler/index.ts)
```typescript
async function runQuickTasks() {
  await processScheduledPublishing();
  await retryFailedConversions();
}

async function runFullPipeline() {
  await processAutoPipeline();
  await processContentPlanAutoGeneration();
  await processContentRefresh();
  await processPerformanceMemory();
}

// Start
setInterval(runQuickTasks, 5 * 60 * 1000);
setInterval(runFullPipeline, 180 * 60 * 1000);
```

---

## 3. Søkeordsmotor

### 3.1 Søkeordoppdagelse

Systemet bruker to spor for å finne søkeord:

#### Pillar-spor (kjerne-søkeord)
Brukeren definerer 5-15 kjerne-søkeord i pipeline-innstillinger. Systemet roterer gjennom disse med en round-robin-indeks som lagres i databasen (`lastKeywordIndex`).

#### Research-spor (automatisk oppdagelse)
Claude AI genererer 25-30 relaterte norske søkefraser basert på kjernekeywords:

```typescript
// server/keyword-research.ts
async function discoverOpportunityKeywords(pillarKeywords: string[]) {
  // 1. Send kjernekeywords til Claude
  const queries = await generateRelatedQueries(pillarKeywords);
  // Prompt: "Generer 25-30 norske søkefraser som dekker:
  //   - Spørsmål (hva, hvordan, hvorfor)
  //   - Long-tail (spesifikke fraser)
  //   - Sammenligninger (X vs Y)
  //   - Tematisk autoritet (brede relaterte emner)"

  // 2. Berik med ekte data
  const enriched = await enrichKeywords(queries);
  // Bruker DataForSEO API for søkevolum, vanskelighetsgrad, CPC
  // Fallback: Claude estimerer verdier

  // 3. Score og filtrer
  const scored = enriched.map(kw => ({
    ...kw,
    opportunityScore: (kw.volume * kw.relevance) / (kw.difficulty + 1)
  }));

  // 4. Filtrer duplikater mot eksisterende
  return scored.filter(kw => !existsInDB(kw));
}
```

### 3.2 Revenue-basert søkeordprioritering

```typescript
// server/keyword-research.ts
function scoreKeywordsByRevenuePotential(keywords) {
  // Hent historiske konverteringsdata
  const conversionData = await getConversionsByLandingPage();

  for (const kw of keywords) {
    // Sjekk nåværende rangering
    const ranking = await getCurrentRanking(kw);

    if (ranking.position <= 3) {
      kw.score = 5;  // Allerede topp 3 — lav prioritet
    } else if (ranking.position <= 10) {
      kw.score = 30; // Topp 10 — moderat rom for vekst
    } else {
      // Beregn estimert verdi
      kw.score = searchVolume * conversionRate * avgRevenuePerConversion;
    }
  }
}
```

### 3.3 Søkeordgodkjenning

Oppdagede søkeord lagres som `approved: false` i `keyword_suggestions`.
Admin gjennomgår i KeywordsTab og godkjenner/avviser.
Kun godkjente research-keywords kan brukes i innholdsplanen.

---

## 4. Innholdsplanlegging (Content Plan)

### 4.1 Automatisk planoppbygging (`processAutoPipeline`)

```
Kjerne-søkeord + Oppdagede søkeord
            │
            ▼
   Beregn publiseringsdatoer
   (basert på publishDays + articlesPerWeek)
            │
            ▼
   For hver tom publiseringsdato:
   ├── Velg beste tilgjengelige søkeord (etter score)
   ├── Bestem spor (pillar/research round-robin)
   ├── Tildel artikkelmal via Cold-Start strategi
   ├── Tildel kategori (vektet distribusjon)
   └── Lagre som content_plan_item (status: "planned")
            │
            ▼
   Send e-post til admin for godkjenning
```

### 4.2 Content Plan Item Livssyklus

```
planned → approved → generating → generated → scheduled → published
  │           │          │            │            │           │
  │           │          │            │            │           └─ Live på nett
  │           │          │            │            └─ Venter på publiseringsdato
  │           │          │            └─ Ferdig generert, venter på bilder/review
  │           │          └─ Under generering (atomisk lås)
  │           └─ Godkjent av admin
  └─ Opprettet av autopipeline
```

### 4.3 Race-condition beskyttelse

```typescript
// Atomisk statusoppdatering — forhindrer dobbel generering
const updateResult = await db.update(contentPlanItems)
  .set({ status: "generating" })
  .where(and(
    eq(contentPlanItems.id, item.id),
    eq(contentPlanItems.status, "approved")  // KUN hvis fortsatt "approved"
  ))
  .returning();

if (updateResult.length === 0) {
  console.log(`Item ${item.id} allerede tatt av annen prosess — hopper over`);
  continue;
}
```

---

## 5. Cold-Start Strategi & Faser

Strategien styrer HVILKEN TYPE innhold som genereres, basert på hvor mange artikler nettstedet allerede har.

### 5.1 Tre faser

| Fase | Artikler | Fokus | Mål |
|------|----------|-------|-----|
| **MOFU** (fase 1) | 0-14 | Konvertering | Fange kjøpsklare søk raskt |
| **TOFU** (fase 2) | 15-39 | Autoritet | Bygge tematisk autoritet og trafikk |
| **Data-drevet** (fase 3) | 40+ | Auto-tuning | Optimalisere basert på data |

### 5.2 Malfordeling per fase

```
MOFU (konverteringsfokus):
  conversion_landing:       30%  ████████████████
  commercial_comparison:    25%  █████████████
  problem_solution:         25%  █████████████
  seasonal_topical:         10%  █████
  informational_deep_guide:  5%  ███
  eeat_trust:                5%  ███

TOFU (autoritetsfokus):
  informational_deep_guide: 35%  ██████████████████
  eeat_trust:               20%  ██████████
  problem_solution:         15%  ████████
  commercial_comparison:    10%  █████
  conversion_landing:       10%  █████
  seasonal_topical:         10%  █████

Data-drevet (balansert):
  Alle maler ca. 15-20% — justeres automatisk
```

### 5.3 Automatisk fasedeteksjon

```typescript
function detectCurrentPhase(): ContentPhase {
  const articleCount = await getPublishedArticleCount();
  if (articleCount < 15) return "mofu";
  if (articleCount < 40) return "tofu";
  return "data_driven";
}
```

---

## 6. Artikkelmaler (Templates)

Systemet har 6 distinkte artikkelmaler med svært ulike DNA-er:

### 6.1 Verdiartikler (Reader-first)

#### `informational_deep_guide` — Dybdeguide
- **Ord:** 1500-2500 | **H2-er:** 7-8 | **CTA:** 1 (subtil, etter 75%)
- **Påkrevde elementer:** FAQ (5+ spørsmål), 2+ tabeller, definisjoner, callout-bokser
- **Produktregel:** Maks 1 nevnelse, etter 60% av innholdet, som ett av flere alternativer
- **Eksempel:** "Alt du trenger å vite om betakaroten: Komplett guide 2025"

#### `eeat_trust` — E-E-A-T Tillitsartikkel
- **Ord:** 1200-1800 | **H2-er:** 6-7 | **CTA:** 1 (tillitsbasert, etter 80%)
- **Påkrevde elementer:** 8+ kildehenvisninger (FHI, EFSA, PubMed), ekspertsitater, forfatterinfo
- **Produktregel:** Maks 1 nevnelse i avslutning, alltid med kildehenvisning
- **Eksempel:** "Hva sier forskningen om betakaroten og hudpigmentering?"

### 6.2 Konverteringsartikler (Product-focused)

#### `conversion_landing` — Konverteringsartikkel
- **Ord:** 800-1200 | **H2-er:** 4-5 | **CTA-er:** 3-4 (urgent, ved 20%/45%/70%/95%)
- **Struktur:** Smerte → Forståelse → Løsning → Bevis → Handling
- **Påkrevde elementer:** Smertepunkt-åpning, ingrediensseksjon, sosialt bevis, sammenligningstabell, prisframing
- **Produktregel:** Produktet er hele artikkelens fokus
- **Eksempel:** "Naturlig solbrunhet uten sol — slik virker Ditt Produkt"

#### `commercial_comparison` — Sammenligning
- **Ord:** 800-1200 | **H2-er:** 5-6 | **CTA-er:** 2 (direkte)
- **Påkrevde elementer:** Sammenligningstabell (5+ produkter), fordeler/ulemper, tydelig anbefaling
- **Produktregel:** Objektiv sammenligning med klar vinner
- **Eksempel:** "Betakaroten-tilskudd test 2025: Vi sammenligner 7 merker"

#### `problem_solution` — Problem → Løsning
- **Ord:** 1000-1500 | **H2-er:** 5-7 | **CTA-er:** 2-3 (empatisk)
- **3-stegs empati-rammeverk:**
  1. VALIDERING — "Du er ikke alene..."
  2. FORSTÅELSE — "Det påvirker ikke bare..."
  3. AVSLØRING — "Forskning viser at..."
- **Produktregel:** Gradvis introduksjon etter at problemet er etablert
- **Eksempel:** "Sliter du med blek vinterhud? Her er hva som faktisk hjelper"

#### `seasonal_topical` — Sesongartikkel
- **Ord:** 600-1000 | **H2-er:** 4-5 | **CTA-er:** 2 (tidsriktig)
- **Påkrevde elementer:** Sesong-hook, vitenskapelig kobling, 3-5 praktiske tips, kort FAQ
- **Produktregel:** Produktet er ETT av 3-5 tips, plassert i midten
- **Eksempel:** "Sommerhud 2025: 5 ting du bør gjøre FØR ferien"

### 6.2 CTA-stil per mal

| Mal | CTA-stil | Antall | Eksempel-tekst |
|-----|----------|--------|---------------|
| `informational_deep_guide` | `subtle` | 1 | "Lær mer om naturlige tilskudd" |
| `eeat_trust` | `trust` | 1 | "Se forskningen bak Ditt Produkt" |
| `commercial_comparison` | `direct` | 2 | "Bestill med 40% rabatt" |
| `problem_solution` | `empathetic` | 2-3 | "Vi forstår — prøv løsningen" |
| `conversion_landing` | `urgent` | 3-4 | "Start i dag — 179,- første måned" |
| `seasonal_topical` | `timely` | 2 | "Forbered huden nå" |

---

## 7. AI-generering av artikler

### 7.1 Steg 1: Disposisjon (Outline)

Claude mottar et detaljert prompt for å lage artikkelstruktur:

```
INPUT:
  - Søkeord: "betakaroten for hud"
  - Eksisterende artikler (for internlenking)
  - Målgruppe, tone, lengde
  - EFSA-regler for helsepåstander

OUTPUT (JSON):
  {
    title: "Betakaroten for hud: Komplett guide til naturlig gløt",
    metaTitle: "Betakaroten for hud — Slik virker det [2025 Guide]",
    metaDescription: "Lær hvordan betakaroten påvirker hudpigmentering...",
    outline: [
      { type: "h2", heading: "Hva er betakaroten?", description: "..." },
      { type: "h3", heading: "Hvordan absorberes det?", description: "..." },
      ...
    ],
    faqItems: [
      { question: "Er betakaroten trygt?", answer: "..." },
      ...
    ],
    internalLinkSuggestions: ["/blogg/vitamin-a-guide", ...],
    externalLinkSuggestions: [
      { anchor: "FHI om betakaroten", url: "https://www.fhi.no/..." }
    ]
  }
```

### 7.2 Steg 2: Full artikkel fra disposisjon

Claude skriver fullstendig HTML-artikkel med:

1. **Malspesifikke instruksjoner** via `getTemplatePromptInstructions(template)`
2. **Produktnevnelsesregler** via `getProductMentionRules(template)`
3. **Skrivstil-rotasjon** — 8 stiler som roterer deterministisk (round-robin):
   - Vitenskapelig, Personlig, Energisk, Journalistisk, Storytelling, Praktisk, Samtaleform, Ekspertanmeldelse
4. **AI-minne** — Lærte regler fra tidligere justeringer (stil, innhold, tone)
5. **Redaksjonell stilguide** — Globale merkevareregler
6. **Editor-widgets** — Artikkelen plasserer:
   - `<div data-widget="callout">` — Info-bokser
   - `<div data-widget="contextual-image" data-query="english search query">` — Bildeplassholdere
   - Tabeller, FAQ-seksjoner, trinnvise instruksjoner

### 7.3 Steg 3: Etterbehandling

```
Rå artikkel fra Claude
       │
       ├── enhanceWithInternalLinks()
       │     Finner relevante artikler basert på keyword-overlap
       │     Setter inn <a href="/blogg/slug">ankertekst</a>
       │     Mål: minimum 3 internlenker
       │
       ├── processArticleImages()
       │     Parser contextual-image widgets
       │     Søker Pexels API → Fallback til AI-generert bilde
       │     Laster opp til Object Storage
       │     Erstatter widget med <figure>
       │
       ├── generateArticleCTA()
       │     Genererer malspesifikk CTA
       │     (subtil for dybdeguide, urgent for konvertering)
       │
       └── scoreArticle()
             Beregner SEO/LIX/LLM/Konverteringsscore
             Hvis SEO < 50 eller LLM < 40 → trigge auto-forbedring
```

### 7.4 Kostnadsregistrering

Hver AI-kall registrerer token-forbruk i `content_costs`:

```typescript
await recordContentCost(articleId, "ai_generation", {
  inputTokens: 3500,
  outputTokens: 8200
}, "Innholdsplan auto-generering");
// Estimert kostnad: ~0.15 NOK per artikkel (Claude Sonnet)
```

---

## 8. Bilde-pipeline

### 8.1 Flyt

```
Artikkel generert
       │
       ├── 1. Featured image
       │     buildPhotorealisticPrompt() →
       │       "Nordic woman, natural sunlight, botanical garden,
       │        50mm f/1.8 lens, warm golden hour, no text/logos"
       │     → OpenAI gpt-image-1 (1536x1024, quality: high)
       │     → Upload til Object Storage
       │
       └── 2. Kontekstuell bilder (2-5 stk basert på artikkellengde)
             For hvert <div data-widget="contextual-image">:
             │
             ├── Pexels API (data-query attributt)
             │   └── Retry med forenklet søk (3 første ord)
             │
             └── Fallback: AI-generert bilde
                   buildPhotorealisticPrompt() med seksjonsspesifikk kontekst
```

### 8.2 Prompt-arkitektur for fotorealistiske bilder

```
Scene: [Spesifikk scene tilpasset artikkelens emne]
Photography: Canon EOS R5, [objektiv], [blender]
Composition: Rule of thirds, [framing]
Lighting: Natural [type], [retning]
Style: Editorial magazine, high-end, Nordic aesthetic
Constraints: NO text, NO logos, NO watermarks, photorealistic
```

---

## 9. SEO-scoring & Auto-forbedring

### 9.1 Fire parallelle scorer (0-100 hver)

#### SEO-score (tradisjonell)
| Kategori | Maks poeng | Hva sjekkes |
|----------|-----------|-------------|
| Tittel | 15 | Lengde 30-60 tegn, keyword inkludert, tall/spørsmål |
| Meta-beskrivelse | 8 | Lengde 120-160 tegn, keyword, CTA-element |
| Overskriftsstruktur | 10 | 3+ H2-er, H3-er, keyword i overskrift |
| Nøkkelord | 10 | Tetthet 0.5-2.5%, tidlig plassering |
| Internlenker | 8 | 3-7 stykker, variert ankertekst |
| Eksternlenker | 8 | 2-3 autoritative (.no, EFSA, PubMed) |
| Bilder | 5 | Featured image + alt-tekst |
| Strukturerte data | 7 | FAQ-schema, definisjoner, HowTo |
| Tematisk dybde | 22 | Ordtelling, seksjoner, tabeller, lister |
| E-E-A-T | 7 | Kildehenvisninger, callouts |

#### LIX-score (lesbarhet)
Norsk lesbarhetsindeks: `(ord/setninger) + (lange_ord * 100 / totale_ord)`
- Mål: 30-40 (blogg-nivå)
- Under 24: For enkel
- Over 54: For vanskelig

#### LLM/GEO-score (AI-søkemotor-optimalisering)
| Kategori | Maks | Hva sjekkes |
|----------|------|-------------|
| Kort svar (Short Answer) | 25 | 30-80 ord direkte svar, tall inkludert |
| Faktatetthet | 20 | Tall/statistikk per 150-200 ord |
| Definisjoner | 15 | "er et/en", "defineres som" |
| Kildehenvisninger | 15 | 5+ kilder, "forskning viser" |
| Modulær struktur | 10 | H2-seksjoner som kan stå alene |
| FAQ-seksjon | 10 | 3-5 spørsmål med 40+ ord svar |
| Tabeller/widgets | 5 | Accordion, callout, tabeller |

#### Konverteringsscore (kun for kommersielle artikler)
| Kategori | Maks | Hva sjekkes |
|----------|------|-------------|
| Sammenligningstabell | 15 | Tabell + sammenligningsord |
| Pris/rabatt-nevnelser | 10 | "179", "rabatt", "tilbud" |
| Sosialt bevis | 15 | "50 000", "fornøyde", "kunder" |
| CTA-er | 10 | 2+ oppfordringer til handling |
| FAQ-seksjon | 10 | Spørsmål i overskrifter |
| Urgency-elementer | 10 | "nå", "i dag", "begrenset" |
| Fordelsliste | 15 | Ingredienser, virkestoffer |
| Tillitssignaler | 15 | "garanti", "fri frakt", "returrett" |

### 9.2 Auto-forbedring

```typescript
// Etter generering — hvis score er for lav
const scores = scoreArticle(article);
if (scores.seoScore < 50 || scores.llmScore < 40) {
  const improved = await improveArticle(article.content, {
    seoWeaknesses: scores.seoDetails.filter(d => d.status === 'bad'),
    llmWeaknesses: scores.llmDetails.filter(d => d.status === 'bad'),
    instructions: "Forbedre svake områder uten å endre artikkelens budskap"
  });
  await storage.updateArticle(article.id, { content: improved.content });
}
```

---

## 10. CTA-generering (Call-to-Action)

### 10.1 Malspesifikk CTA

```typescript
generateArticleCTA(title, excerpt, content, articleTemplate)
```

Genererer ulike CTA-er basert på maltype:

| Maltype | CTA-stil | Eksempel |
|---------|----------|---------|
| Dybdeguide | Subtil | "Utforsk forskningen bak betakaroten" |
| E-E-A-T | Tillitsbasert | "Se forskningen bak Ditt Produkt" |
| Sammenligning | Direkte | "Prøv vinneren — 179,- første måned" |
| Problem/løsning | Empatisk | "Vi forstår frustrasjonen — prøv løsningen" |
| Konvertering | Urgent | "Bestill nå med 40% rabatt — fri frakt" |
| Sesong | Tidsriktig | "Forbered huden før sommeren" |

### 10.2 CTA HTML-widget

```html
<div class="cta-block" style="background:#1C1C1C;padding:24px 32px;margin:32px 0;text-align:center;">
  <p style="color:#D4AF37;font-weight:bold;font-size:18px;margin-bottom:8px;">
    CTA-overskrift
  </p>
  <p style="color:#e5e5e5;margin-bottom:16px;">
    Oppfordringstekst
  </p>
  <a href="/bestill" style="display:inline-block;background:#D4AF37;color:#1C1C1C;padding:12px 24px;font-weight:bold;text-decoration:none;">
    Knappetekst →
  </a>
</div>
```

---

## 11. Publisering & Distribusjon

### 11.1 Publiseringsflyt

```
Artikkel generert (status: "generated")
       │
       ├── Admin gjennomgår (via magic link e-post)
       │     ├── Godkjenner → status: "published"
       │     └── Returnerer feedback → AI forbedrer
       │
       └── ELLER: Auto-publisering (hvis aktivert)
             Scheduler sjekker publishDate hvert 5. min
             Status endres til "published" når dato passeres
```

### 11.2 Ved publisering trigges automatisk:

```
Artikkel publisert
       │
       ├── notifyContentChange([slug], 'publish')
       │     ├── Invalider sitemap-cache
       │     ├── Push til IndexNow (Bing, Yandex, Naver, Seznam)
       │     └── Ping Google sitemap-endpoint
       │
       ├── Oppdater sitemap-blog.xml med ny artikkel
       ├── Oppdater llms.txt med ny artikkel
       └── Logg i audit trail
```

---

## 12. Sitemap-arkitektur

### 12.1 Sitemap Index

`/sitemap.xml` peker til 6 spesialiserte sub-sitemaps:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://betakaroten.plus/sitemap-pages.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-blog.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-categories.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-images.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-landing.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-video.xml</loc></sitemap>
</sitemapindex>
```

### 12.2 Sub-sitemaps

| Sitemap | Innhold | lastmod |
|---------|---------|---------|
| `sitemap-pages.xml` | 13 statiske sider (hjem, bestill, ingredienser) | Fast dato (2025-01-15) |
| `sitemap-blog.xml` | Alle publiserte artikler + `<image:image>` tags | Artikkelens publishedAt |
| `sitemap-categories.xml` | Kategorier med `/kategori/` prefix | Nyeste artikkel i kategorien |
| `sitemap-images.xml` | Opp til 1000 mediebibliotekbilder | Opplastingsdato |
| `sitemap-landing.xml` | Markedsførings-landingssider | Fast dato |
| `sitemap-video.xml` | Video-anmeldelser med video:video tags | Opplastingsdato |

### 12.3 Caching

- 10 minutters TTL per sub-sitemap (in-memory)
- `invalidateSitemapCache()` tømmer ALLE cacher
- Trigges av: publisering, avpublisering, oppdatering, sletting, kategori-endring

### 12.4 Bilde-validering i sitemap

```typescript
function isValidImageUrl(url: string | null): boolean {
  if (!url) return false;
  if (url.startsWith('http://') || url.startsWith('https://')) return true;
  if (url.startsWith('/') && url.length > 1) return true;
  return false;
}
```

---

## 13. IndexNow & Søkemotornotifisering

### 13.1 Sentralisert notifiseringsfunksjon

```typescript
// server/indexnow.ts
async function notifyContentChange(
  slugs: string[],
  action: 'publish' | 'update' | 'unpublish' | 'delete'
) {
  const baseUrl = process.env.PUBLIC_BASE_URL || 'https://betakaroten.plus';
  const urls = slugs.map(s => `${baseUrl}/${s}`);

  // 1. Invalider sitemap-cache
  invalidateSitemapCache();

  // 2. Push til IndexNow
  await pushUrlsToIndexNow(urls);

  // 3. Ping Google & Bing sitemap-endpoints
  await pingSitemapToSearchEngines();
}
```

### 13.2 IndexNow-push

```typescript
async function pushUrlsToIndexNow(urls: string[]) {
  // POST til api.indexnow.org/indexnow
  await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      host: 'betakaroten.plus',
      key: INDEXNOW_API_KEY,
      urlList: urls
    })
  });
  // Støtter: Bing, Yandex, Naver, Seznam, DuckDuckGo
}
```

### 13.3 Google/Bing sitemap-ping

```typescript
async function pingSitemapToSearchEngines() {
  const sitemapUrl = `${baseUrl}/sitemap.xml`;
  // Google
  await fetch(`https://www.google.com/ping?sitemap=${sitemapUrl}`);
  // Bing
  await fetch(`https://www.bing.com/ping?sitemap=${sitemapUrl}`);
}
```

### 13.4 Nøkkelverifisering

IndexNow krever en verifiseringsfil:
```
GET /67e41b36bff1c1e91956120cb55bcc5f.txt
→ Returnerer: "67e41b36bff1c1e91956120cb55bcc5f"
```

### 13.5 Alle triggere

| Hendelse | Hva pushes |
|----------|-----------|
| Artikkel publisert | `/blogg/{slug}` |
| Artikkel oppdatert (publisert) | `/blogg/{slug}` |
| Slug endret på publisert artikkel | Både gammel OG ny URL |
| Artikkel avpublisert | `/blogg/{slug}` |
| Artikkel slettet | `/blogg/{slug}` |
| Bulk-publisering | Alle publiserte slugs |
| Bulk-arkivering/sletting | Alle berørte slugs |
| Kategori opprettet/endret | `/kategori/{slug}` |
| Planlagt publisering (scheduler) | `/blogg/{slug}` |

---

## 14. robots.txt & AI-crawler-regler

```
GET /robots.txt
```

Dynamisk generert med differensierte regler:

```
User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/
Sitemap: https://betakaroten.plus/sitemap.xml

# AI-søkemotorer — eksplisitt tillatt
User-agent: GPTBot
Allow: /
User-agent: ChatGPT-User
Allow: /
User-agent: ClaudeBot
Allow: /
User-agent: PerplexityBot
Allow: /
User-agent: Applebot-Extended
Allow: /
User-agent: Google-Extended
Allow: /

# Blokker uønskede bots
User-agent: AhrefsBot
Disallow: /
User-agent: SemrushBot
Disallow: /
```

---

## 15. llms.txt — AI-søkemotoroptimalisering

```
GET /llms.txt
```

En kuratert Markdown-fil designet for AI-søkemotorer (ChatGPT, Perplexity, Gemini):

```markdown
# Ditt Produkt - Betakaroten kosttilskudd
> Norges ledende betakaroten-tilskudd med 21 aktive virkestoffer...

## Hovedsider
- [Bestill Ditt Produkt](https://betakaroten.plus/bestill)
- [Ingredienser](https://betakaroten.plus/ingredienser)
- [Om oss](https://betakaroten.plus/om-oss)

## Bloggkategorier
- [Hudpleie](/kategori/hudpleie) - 12 artikler
- [Vitenskap](/kategori/vitenskap) - 8 artikler

## Populære artikler
1. [Betakaroten for hud: Komplett guide](/blogg/betakaroten-for-hud) - 3400 visninger
2. [Vitamin A vs betakaroten](/blogg/vitamin-a-vs-betakaroten) - 2100 visninger
...

## Juridisk
- [Personvern](/personvern)
- [Vilkår](/vilkar)
```

- Oppdateres automatisk ved sitemap-cache-invalidering
- 1 time cache
- Viser topp 15 artikler etter visninger

---

## 16. SEO Audit Engine

### 16.1 25+ sjekker på tvers av 4 kategorier

#### Teknisk SEO
- Sitemap tilgjengelig og gyldig
- robots.txt tilgjengelig
- HTTPS aktiv
- IndexNow-nøkkel verifisert
- Kanoniske URLer satt

#### Innhold
- Artikkelantall (minst 10)
- Meta-beskrivelser (120-160 tegn)
- Featured images på alle artikler
- Ordtelling (500+ ord)
- Alt-tekst på bilder
- Kategorier med innhold
- **H1-sjekk:** Maks 1 H1-tag per artikkel
- **Duplikat meta-deteksjon:** Flagg artikler med identisk tittel/beskrivelse
- **Interne ødelagte lenker:** Parser HTML for `/blogg/`-lenker, verifiserer at slug finnes
- **Artikkeltypedistribusjon:** Advarer hvis >80% er samme type

#### LLM/GEO
- llms.txt tilgjengelig
- FAQ-schema på artikler
- Kort svar (Short Answer)
- Kildehenvisninger
- HowTo-schema
- AI-crawlere tillatt i robots.txt

#### Søkepush
- IndexNow-status og historikk
- Sitemap-ping fungerer
- Antall indekserbare URLer

### 16.2 Auto-fix

```typescript
// Meta-beskrivelse auto-fix
const metaDescription = article.excerpt
  .replace(/<[^>]*>/g, '')  // Fjern HTML-tags
  .trim()
  .slice(0, 155);           // Maks 155 tegn

// Alt-tekst auto-fix
const altText = `${article.title} - illustrasjon`;
```

---

## 17. AI-minne & Selvlæring

### 17.1 Tre lag med minne

```
┌─────────────────────────────────┐
│ Lag 1: Permanent stilguide      │ ← Globale merkevareregler
│   "Bruk bokmål, EFSA-regler"   │
├─────────────────────────────────┤
│ Lag 2: Episodisk feedback       │ ← Lært fra manuelle korreksjoner
│   "Unngå ordet 'solkrem'"      │
│   "Bruk alltid 'nordmenn'"     │
├─────────────────────────────────┤
│ Lag 3: Ytelsesminne             │ ← Lært fra konverteringsdata
│   "Listicles konverterer 2x"   │
│   "FAQ-seksjon øker tid-på-side"│
└─────────────────────────────────┘
```

### 17.2 Ytelsesminne (ukentlig)

```typescript
async function processPerformanceMemory() {
  // 1. Hent topp-artikler (etter konverteringer, visninger, AI-trafikk)
  const topArticles = await getTopPerformingArticles();

  // 2. Claude analyserer hva som fungerer
  const insights = await generatePerformanceInsights(topArticles);
  // "Artikler med FAQ-seksjon har 40% høyere engagement"
  // "Listicles med 5+ punkter konverterer best"

  // 3. Lagre som regler
  await saveAiFeedbackRule({
    ruleType: "performance",
    rule: insight.pattern,
    weight: insight.confidence,
    source: "auto_performance"
  });
}
```

### 17.3 Injeksjon i prompts

Alle regler injiseres automatisk i artikkelgenereringsprompts:

```typescript
function getAiMemoryContext(): string {
  const rules = await db.select().from(aiFeedbackRules)
    .where(eq(aiFeedbackRules.active, true))
    .orderBy(desc(aiFeedbackRules.weight));

  return rules.map(r => `- ${r.rule}`).join('\n');
}
```

---

## 18. Rangering & Ytelsesmåling

### 18.1 Daglig rangeringssjekk

```typescript
async function processRankTracking() {
  // 1. Hent alle nøkkelord fra publiserte artikler
  const keywords = await extractKeywordsFromArticles();

  // 2. Sjekk posisjon via DataForSEO SERP API
  for (const batch of chunks(keywords, 100)) {
    const results = await checkSERPPositions(batch);
    // DataForSEO returnerer: posisjon, URL, SERP-features
  }

  // 3. Lagre i keyword_rankings
  await saveRankings(results);
  // Inkluderer: position, previousPosition, searchVolume, url
}
```

### 18.2 Søkeord → Inntekt-attribusjon

```typescript
// Join: keyword_rankings → articles → orders
// Viser hvilke søkeord som driver faktisk omsetning
const keywordRevenue = await db.query(`
  SELECT
    kr.keyword,
    kr.position,
    kr.searchVolume,
    COUNT(o.id) as conversions,
    SUM(o.orderValue) as revenue
  FROM keyword_rankings kr
  JOIN articles a ON kr.url LIKE '%' || a.slug || '%'
  JOIN orders o ON o.landingPage LIKE '%' || a.slug || '%'
  WHERE o.status = 'completed'
  GROUP BY kr.keyword
  ORDER BY revenue DESC
`);
```

---

## 19. Innholdsoppfriskning (Content Refresh)

### 19.1 Ukentlig auto-refresh

```
Finn kandidater for oppfriskning:
  ├── SEO-score < 60
  ├── LLM-score < 50
  ├── Trafikkfall > 20% (siste 15d vs forrige 15d)
  └── Publisert > 30 dager siden
       │
       ▼
  Claude analyserer svakheter:
  "Mangler kildehenvisninger, FAQ er for kort,
   nøkkelordtetthet er for lav"
       │
       ▼
  AI skriver forbedret versjon
       │
       ▼
  Status: "draft" + "pending_review"
  Sender magic link e-post til admin
       │
       ▼
  Admin godkjenner → publiseres
  refreshCount++ , refreshedAt = now()
```

---

## 20. Google Search Console — Integrasjon

> **Status: Implementert og live**

### 20.1 Arkitektur

```
┌─────────────────────────────────────────┐
│           Google Search Console          │
│         (betakaroten.plus verifisert)    │
└──────────┬──────────────────────────────┘
           │ OAuth2 (refresh_token)
           ▼
┌─────────────────────────────────────────┐
│    server/google-search-console.ts       │
│                                          │
│  ├── fetchSearchPerformance()            │
│  │     Søkeord, klikk, visninger, CTR    │
│  │     posisjon per søkeord/side         │
│  │                                       │
│  ├── inspectUrl()                        │
│  │     Indekseringsstatus for URL        │
│  │     Siste crawl, robotstxt-status     │
│  │                                       │
│  ├── getQuickWinKeywords()               │
│  │     Søkeord med størst potensial      │
│  │     (høy impression, lav CTR/posisjon)│
│  │                                       │
│  ├── syncGSCData()                       │
│  │     Daglig synk → keyword_rankings    │
│  │                                       │
│  ├── listSitemaps() / submitSitemap()    │
│  │     Sitemap-administrasjon            │
│  │                                       │
│  └── testGSCConnection()                 │
│        Verifiser tilkobling              │
└─────────────────────────────────────────┘
```

### 20.2 OAuth2-flyt

Bruker SAMME Google OAuth-credentials som Google Ads (`GOOGLE_ADS_CLIENT_ID` / `GOOGLE_ADS_CLIENT_SECRET`), men med Search Console-scope:

```
Admin klikker "Koble til GSC"
       │
       ▼
GET /api/auth/gsc/authorize
  → Genererer state-token, lagrer i DB
  → Returnerer Google OAuth URL med:
     scope: "https://www.googleapis.com/auth/webmasters.readonly"
     access_type: offline
     prompt: consent
       │
       ▼
Bruker godkjenner i Google
       │
       ▼
GET /api/auth/gsc/callback
  → Mottar authorization code
  → Bytter code → access_token + refresh_token
  → Lagrer i ad_platform_connections (platform: "google_search_console")
  → Redirect til /admin?gsc_connected=1
```

### 20.3 Daglig automatisk synkronisering

Scheduleren kjører `processGSCSync()` daglig:

```typescript
async function processGSCSync() {
  // 1. Sjekk at GSC er konfigurert og tilkoblet
  // 2. Hent søkeordsdata for siste 28 dager fra GSC Performance API
  // 3. Match søkeord mot eksisterende artikler
  // 4. Lagre i keyword_rankings med previousPosition
  // 5. Logg toppsøkeord som system_event
}
```

### 20.4 Quick Win-søkeord

Automatisk identifiserer "lett-å-vinne" søkeord:

| Kategori | Kriterier | Anbefalt handling |
|----------|-----------|-------------------|
| `low_ctr` | Posisjon 1-10, CTR < 5% | Forbedre meta-tittel/beskrivelse |
| `push_to_page_1` | Posisjon 11-20 | Utvide innhold, flere internlenker |
| `high_volume_improvable` | Posisjon 1-10, 100+ visninger | Optimaliser for featured snippet |

### 20.5 URL-inspeksjon

```typescript
// Sjekk om en spesifikk URL er indeksert
const status = await inspectUrl("https://betakaroten.plus/blogg/betakaroten-guide");
// Returnerer: { indexed: true, verdict: "PASS", lastCrawled: "2025-03-08T..." }
```

### 20.6 API-endepunkter

| Endepunkt | Metode | Beskrivelse |
|-----------|--------|-------------|
| `/api/auth/gsc/authorize` | GET | Start OAuth2-flyt |
| `/api/auth/gsc/callback` | GET | OAuth2-callback |
| `/api/gsc/status` | GET | Tilkoblingsstatus |
| `/api/gsc/test` | POST | Test tilkobling |
| `/api/gsc/sync` | POST | Manuell synkronisering |
| `/api/gsc/performance` | GET | Søkeordsytelse (?days=28&dimension=query) |
| `/api/gsc/quick-wins` | GET | Søkeord med størst potensial |
| `/api/gsc/inspect-urls` | POST | Indekseringsstatus for URLer |
| `/api/gsc/sitemaps` | GET | Liste over innleverte sitemaps |
| `/api/gsc/submit-sitemap` | POST | Lever inn sitemap til Google |
| `/api/marketing/disconnect-gsc` | POST | Koble fra GSC |

### 20.7 Forutsetninger

- Google Cloud-prosjekt med Search Console API aktivert
- Samme OAuth2-credentials som Google Ads (GOOGLE_ADS_CLIENT_ID/SECRET)
- Redirect URI registrert: `https://betakaroten.plus/api/auth/gsc/callback`
- Domenet verifisert i Google Search Console
- Valgfritt: `GSC_SITE_URL` env var (default: PUBLIC_BASE_URL)

---

## 21. Hvordan tilpasse for et nytt prosjekt

### 21.1 Hva må endres

| Komponent | Hva endres | Eksempel |
|-----------|-----------|---------|
| **Merkevare** | Produktnavn, nettsted, pris, rabatt | "SmartVitamin" → betakaroten.plus |
| **Kjerne-søkeord** | Pillar keywords i pipeline-innstillinger | ["vitamin d", "immunforsvar", "energi"] |
| **Kategorier** | Kategorier i DB + sitemap | Hudpleie, Helse, Trening, Mat |
| **Artikkelmaltyper** | Malfordelinger i PHASE_CONFIGS | Justér % per fase |
| **CTA-innhold** | Priser, rabatter, USP-er | "249,- første måned (30% rabatt)" |
| **EFSA-regler** | Produktspesifikke helsepåstander | Vitamin D + benhelse = tillatt |
| **Bilde-prompts** | Bildestil og scener | "Nordic wellness" → "Urban fitness" |
| **Tone & målgruppe** | I pipeline-innstillinger | "Norske menn 30-50, aktiv livsstil" |
| **IndexNow-nøkkel** | Ny API-nøkkel per domene | Generér via indexnow.org |
| **Domene** | `PUBLIC_BASE_URL` env var | `https://smartvitamin.no` |

### 21.2 Steg-for-steg oppsett

```
1. Klon kodebasen
2. Sett opp PostgreSQL database
3. Sett environment-variabler:
   - ANTHROPIC_API_KEY (Claude AI)
   - OPENAI_API_KEY (bildegenerering)
   - PEXELS_API_KEY (stockbilder)
   - PUBLIC_BASE_URL (ditt domene)
   - INDEXNOW_API_KEY (generér på indexnow.org)
   - DATAFORSEO_LOGIN/PASSWORD (valgfritt, for ekte søkedata)

4. Tilpass i kode:
   - server/cold-start-strategy.ts → Maler, faser, produktregler
   - server/anthropic.ts → Prompt-maler, merkevareinfo
   - server/sitemap.ts → Statiske sider, sidestruktur
   - shared/theme-config.ts → Merkevarefarger, fonts, kontaktinfo

5. Opprett kategorier i admin-panelet
6. Legg inn kjerne-søkeord i pipeline-innstillinger
7. Aktiver autopilot → Systemet begynner å produsere

Tidslinje:
  Dag 1-3: Opprett, MOFU-artikler genereres
  Uke 2: 10-15 artikler live, IndexNow pusher
  Uke 4: Overgang til TOFU, tematisk autoritet bygges
  Måned 2: Data-drevet fase, systemet auto-tuner
  Måned 3+: Selvgående innholdsproduksjon
```

### 21.3 Viktige designvalg å være klar over

1. **Alt er på norsk (bokmål)** — Alle AI-prompts, CTA-tekster, SEO-sjekker er skrevet for norsk marked. For andre språk: endre alle prompt-templates, LIX-beregning (er norsk-spesifikk), og mål-søkemotorer.

2. **EFSA-compliance** — Helsepåstandsregler er innebygd i promptene. For andre bransjer: fjern/erstatt med relevante bransjeregler.

3. **Én-produkt-fokus** — Systemet er optimalisert for ett hovedprodukt. For fler-produkter: utvid CTA-systemet og produktnevnelsesreglene.

4. **DataForSEO er valgfritt** — Systemet fungerer med AI-estimerte søkevolumet. DataForSEO gir ekte data men koster.

5. **IndexNow dekker ikke Google direkte** — Google støtter ikke IndexNow. Vi pinger Google via sitemap-URL og bruker Google Search Console API for indekseringssjekk og ytelsesdata (se seksjon 20).

---

*Sist oppdatert: Mars 2025*
*System: betakaroten.plus MatrixCORE Content Engine v2*
