# MatrixCORE — Bygginstruksjoner for betakaroten.plus-integrasjon

Steg-for-steg guide for å bygge MatrixCORE-dashboardet som styrer betakaroten.plus.

---

## 1. Arkitektur-oversikt

```
┌──────────────────────────────────────────────┐
│                MatrixCORE                     │
│                                               │
│  ┌──────────┐  ┌───────────┐  ┌───────────┐  │
│  │Dashboard │  │Beslutning │  │Data-lake  │  │
│  │  UI      │  │  Engine   │  │           │  │
│  └────┬─────┘  └─────┬─────┘  └─────┬─────┘  │
│       │              │              │         │
│       └──────────────┼──────────────┘         │
│                      │                        │
└──────────────────────┼────────────────────────┘
                       │
            API v1 + Webhooks
                       │
┌──────────────────────┼────────────────────────┐
│          betakaroten.plus                      │
│  Data-innsamling · AI-analyse · Eksperimenter  │
└────────────────────────────────────────────────┘
```

### Roller
- **betakaroten.plus**: Samler data, analyserer, genererer forslag — men gjør ingenting uten instruks
- **MatrixCORE**: Mottar all data, vurderer, bestemmer, sender instrukser tilbake

---

## 2. Oppsett — Kom i gang

### 2.1 API-nøkkel
1. Logg inn på betakaroten.plus admin (`/admin`)
2. Gå til "API-nøkler"
3. Opprett ny nøkkel med permission `*` (full tilgang)
4. Lagre nøkkelen sikkert — den vises kun én gang

### 2.2 Webhook-mottak
1. Sett opp en webhook-mottaker på Matrix-serveren (se `api-examples/webhook-receiver.js`)
2. Registrer webhook via API:
```bash
curl -X POST https://betakaroten.plus/api/v1/webhooks \
  -H "Authorization: Bearer btk_xxxxx" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://matrix.example.com/webhooks/betakaroten",
    "events": ["*"],
    "secret": "din_webhook_secret"
  }'
```

### 2.3 Miljøvariabler
```env
BETAKAROTEN_API_URL=https://betakaroten.plus
BETAKAROTEN_API_KEY=btk_xxxxx_yyyyyyyyyyyy
BETAKAROTEN_WEBHOOK_SECRET=din_webhook_secret
```

---

## 3. Dashboards å bygge

### 3.1 Hovedoversikt (Marketing Performance)

**Datakilde:** `GET /api/v1/marketing/performance?days=30`

**Viser:**
- KPI-kort: Omsetning, Konverteringer, Besøkende, CR%, Annonseforbruk, CPA, ROAS
- Trendpiler (sammenligning med forrige periode)
- Aktive eksperimenter (antall)
- Anomali-varsler

**Oppdateringsfrekvens:** Hvert 5. minutt

### 3.2 Eksperiment-dashboard

**Datakilder:**
- `GET /api/v1/marketing/experiments` — alle eksperimenter
- `GET /api/v1/marketing/experiments/:id` — detaljer med resultater og innsikter

**Viser:**
- Eksperiment-liste med status-badges (planlagt/aktiv/fullført/arkivert)
- Per eksperiment: daglige resultater, KPIer, UTM-lenker, innsikter
- AI-genererte innsikter (vinner/taper/anomali/mulighet/læring)

**Handlinger (bare i Matrix):**
- "Godkjenn og start" → `POST /api/v1/marketing/experiments/:id/activate`
- "Avslutt" → `POST /api/v1/marketing/experiments/:id/complete`
- "Oppdater" → `PUT /api/v1/marketing/experiments/:id`

### 3.3 AI-forslag dashboard

**Datakilde:** `GET /api/v1/marketing/ai-proposals?status=proposed`

**Viser:**
- Alle AI-forslag med prioritet, type, begrunnelse, støttebevis
- Status-flyt: Utkast → Foreslått → Godkjent/Avvist

**Handlinger:**
- "Godkjenn" → `PUT /api/v1/marketing/ai-proposals/:id/review` med `{"status":"approved"}`
- "Avvis" → `PUT /api/v1/marketing/ai-proposals/:id/review` med `{"status":"rejected"}`
- "Implementer som eksperiment" → `POST /api/v1/marketing/ai-proposals/:id/implement`

### 3.4 Kunnskapsbase-dashboard

**Datakilde:** `GET /api/v1/marketing/knowledge-base`

**Viser:**
- Alle oppføringer gruppert etter kategori
- Hypotesestatus (utestet/testing/bekreftet/motbevist)
- Konfidensverdier, tagger, kilde
- Erstatnings-kjeder (supersededBy)

**Handlinger:**
- Legge til kunnskap → `POST /api/v1/marketing/knowledge-base`
- Oppdatere → `PUT /api/v1/marketing/knowledge-base/:id`

### 3.5 Innholdsstyring

**Datakilder:**
- `GET /api/v1/articles` — alle artikler
- `GET /api/v1/pages` — alle redigerbare sider
- `GET /api/v1/data/content-plans` — innholdsplaner

**Handlinger:**
- Opprette/redigere artikler → `POST/PUT /api/v1/articles`
- Oppdatere sider (vilkår, integritetspolicy) → `PUT /api/v1/pages/:path`
- Generere innholdsplan → `POST /api/v1/control/content-plan/generate`
- Godkjenne innholdsplan → `PUT /api/v1/control/content-plan/:id/approve`
- Trigger AI-artikkel → `POST /api/v1/control/ai/generate-article`

### 3.6 Produktøkonomi & Prisstyring

**Datakilde:** `GET /api/v1/data/product-economics`

**Viser:**
- Produktregnskap med beregnede felt (LTV, break-even CPA, target CPA)
- Prisoversikt (intro, månedlig, frakt)

**Handlinger:**
- Oppdater produktøkonomi → `PUT /api/v1/control/product-economics/:slug`
- Endre priser → `PUT /api/v1/control/pricing`

### 3.7 Kunde- og ordreanalyse

**Datakilder:**
- `GET /api/v1/data/customers` — kundeprofiler med RFM
- `GET /api/v1/orders` — ordrer med attribusjon
- `GET /api/v1/data/abandoned-carts` — forlatte handlekurver
- `GET /api/v1/data/fraud-profiles` — fraud-profiler

**Viser:**
- RFM-segmentering (champion/loyal/at-risk/lost)
- Kundelivstidsverdi (CLV)
- Fraud-score og blokkerte kunder
- Forlatte handlekurver med gjenopprettingsstatus

### 3.8 ML & Prediksjoner

**Datakilde:** `GET /api/v1/data/ml-predictions`

**Viser:**
- Besøkerklustere med konverteringsrate og optimal behandling
- Modellversjoner med nøyaktighet
- Dropout-profiler med hypotesekategorier

---

## 4. Data-synkronisering

### 4.1 Polling-frekvenser

| Datakilde | Frekvens | Endepunkt |
|---|---|---|
| Marketing Performance | 5 min | `GET /api/v1/marketing/performance` |
| Eksperimenter | 15 min | `GET /api/v1/marketing/experiments` |
| AI-forslag | 15 min | `GET /api/v1/marketing/ai-proposals` |
| Kunnskapsbase | 30 min | `GET /api/v1/marketing/knowledge-base` |
| Kunder & ordrer | 1 time | `GET /api/v1/data/customers` + `GET /api/v1/orders` |
| ML-prediksjoner | 1 time | `GET /api/v1/data/ml-predictions` |
| Annonsedata | 1 time | `GET /api/v1/data/ads` |
| Artikler & sider | 1 time | `GET /api/v1/articles` + `GET /api/v1/pages` |
| SEO-data | 6 timer | `GET /api/v1/page-seo` |
| Full synk | 24 timer | Alle endepunkter |

### 4.2 Webhook-mottak (sanntid)

Webhooks gir sanntidsdata. Bruk polling som fallback.

**Kritiske webhooks å håndtere:**
1. `order.created` — ny ordre, oppdater dashboards umiddelbart
2. `conversion.tracked` — konvertering, oppdater KPIer
3. `ai.proposal_created` — nytt AI-forslag, vis notifikasjon
4. `experiment.completed` — eksperiment avsluttet, vis resultater
5. `fraud.alert` — fraud detektert, varsle admin

Se `webhook-events.json` for komplett liste med payload-formater.

---

## 5. Eksperiment-godkjennelsesflyt

```
betakaroten.plus AI                Matrix                  betakaroten.plus
       │                              │                           │
       │ ── AI genererer forslag ──►  │                           │
       │    (ai.proposal_created      │                           │
       │     webhook)                 │                           │
       │                              │                           │
       │                    Vurder forslag                        │
       │                    i Matrix-dashboard                    │
       │                              │                           │
       │                    ┌─ Godkjenn ─┐                       │
       │                    │            │                        │
       │             PUT .../review      │                        │
       │             status: approved    │                        │
       │                    │            │                        │
       │             POST .../implement  │                        │
       │             (oppretter          │                        │
       │              eksperiment)    ──►│ Eksperiment opprettet  │
       │                    │            │ status: planned        │
       │                    │            │                        │
       │             POST .../activate ──►│ Eksperiment startet  │
       │                    │            │ status: active         │
       │                    │            │                        │
       │                    │    (daglig data samles)             │
       │                    │            │                        │
       │             POST .../complete ──►│ Eksperiment avsluttet│
       │                    │            │ Innsikter generert     │
       │                    │            │ (experiment.completed  │
       │                    │            │  webhook)              │
       │                    │            │                        │
       │                    └─ Avvis ────┘                        │
       │                    PUT .../review                        │
       │                    status: rejected                      │
       │                    feedback: "..."                       │
```

### Implementering i Matrix:

```javascript
// 1. Hent ventende forslag
const proposals = await fetch(`${API}/api/v1/marketing/ai-proposals?status=proposed`, {
  headers: { Authorization: `Bearer ${KEY}` }
}).then(r => r.json());

// 2. Vis i dashboard med godkjenn/avvis-knapper

// 3. Ved godkjennelse:
await fetch(`${API}/api/v1/marketing/ai-proposals/${id}/review`, {
  method: 'PUT',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ status: 'approved', feedback: 'Godkjent', reviewedBy: 'matrix-admin' })
});

// 4. Konverter til eksperiment:
await fetch(`${API}/api/v1/marketing/ai-proposals/${id}/implement`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ approvedBy: 'matrix-admin' })
});

// 5. Start eksperiment:
await fetch(`${API}/api/v1/marketing/experiments/${expId}/activate`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ approvedBy: 'matrix-admin' })
});
```

---

## 6. Innholdsstyring fra Matrix

### 6.1 Oppdatere statiske sider

Sider som kan redigeres: vilkår, integritetspolicy, angrerett-retur, support, virkestoffer, slik-fungerer-det

```javascript
// Hent gjeldende innhold
const page = await fetch(`${API}/api/v1/pages/vilkar`, {
  headers: { Authorization: `Bearer ${KEY}` }
}).then(r => r.json());

// Oppdater
await fetch(`${API}/api/v1/pages/vilkar`, {
  method: 'PUT',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    title: 'Kjøpsbetingelser',
    content: '<h1>Oppdaterte vilkår per mars 2026</h1><p>...</p>',
    metaTitle: 'Kjøpsbetingelser | Betakaroten.plus',
    metaDescription: 'Våre oppdaterte vilkår og betingelser'
  })
});
```

### 6.2 Artikler

```javascript
// Opprett artikkel
await fetch(`${API}/api/v1/articles`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    title: 'Betakaroten og solbeskyttelse',
    slug: 'betakaroten-solbeskyttelse',
    content: '<h1>...</h1><p>...</p>',
    excerpt: 'Slik beskytter betakaroten huden din...',
    status: 'published',
    categoryId: 'cat_hud',
    metaTitle: 'Betakaroten og solbeskyttelse | Betakaroten.plus',
    metaDescription: 'Alt du trenger å vite om...'
  })
});

// Trigger AI-artikkelgenerering
await fetch(`${API}/api/v1/control/ai/generate-article`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    topic: 'Fordeler med betakaroten for vinterhud',
    targetKeyword: 'betakaroten vinterhud',
    categoryId: 'cat_hud'
  })
});
```

### 6.3 Priser

```javascript
await fetch(`${API}/api/v1/control/pricing`, {
  method: 'PUT',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    productSlug: 'royal-tan',
    introPrice: 199,
    monthlyPrice: 299,
    shippingCostIntro: 0,
    shippingCostRecurring: 0
  })
});
```

---

## 7. Multi-produkt

### 7.1 Registrere ny produktside

```javascript
await fetch(`${API}/api/v1/sites`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name: 'Vitamin D Plus',
    slug: 'vitamin-d-plus',
    domain: 'vitamindplus.no',
    type: 'product'
  })
});
```

### 7.2 Dashboard-struktur for multi-produkt

```
MatrixCORE Dashboard
├── Alle produkter (aggregert visning)
│   ├── Total omsetning
│   ├── Total CPA per produkt
│   └── Eksperiment-oversikt
├── betakaroten.plus
│   ├── KPIer
│   ├── Eksperimenter
│   ├── AI-forslag
│   └── Kunnskapsbase
├── vitamindplus.no (fremtidig)
│   ├── KPIer
│   ├── Eksperimenter
│   └── ...
└── Innstillinger
    ├── API-nøkler per side
    ├── Webhook-konfigurasjon
    └── Brukertilgang
```

### 7.3 Separate API-nøkler

Hver produktside bør ha sin egen API-nøkkel med spesifiserte tillatelser. Matrix lagrer en nøkkel per produktside.

---

## 8. Kunnskapsbase-konsumering

### 8.1 Vise i Matrix

```javascript
// Hent hele kunnskapsbasen
const kb = await fetch(`${API}/api/v1/marketing/knowledge-base`, {
  headers: { Authorization: `Bearer ${KEY}` }
}).then(r => r.json());

// Grupper etter kategori
const grouped = {};
kb.data.forEach(entry => {
  if (!grouped[entry.category]) grouped[entry.category] = [];
  grouped[entry.category].push(entry);
});

// Vis med konfidens-fargekoding
// confidence > 0.8 = grønn, 0.5-0.8 = gul, < 0.5 = rød
```

### 8.2 Bruke kunnskap i beslutninger

Kunnskapsbasen er bygget for å informere beslutninger:

1. **Hypoteser** (`hypothesisStatus: 'untested'`): Lag eksperiment for å teste
2. **Bekreftet** (`hypothesisStatus: 'confirmed'`): Bruk som grunnlag for strategi
3. **Motbevist** (`hypothesisStatus: 'disproven'`): Unngå å gjenta feil
4. **Markedstrender** (`category: 'market_trend'`): Sjekk `validUntil` — trender utløper
5. **Erstattet** (`supersededBy` satt): Ny innsikt har tatt over — vis historikken

### 8.3 Legge til kunnskap fra Matrix

```javascript
await fetch(`${API}/api/v1/marketing/knowledge-base`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    category: 'internal_learning',
    title: 'Video-ads outperformer statiske bilder',
    content: 'Basert på 3 måneders manuell testing: video-ads har 40% høyere CR',
    source: 'manual',
    tags: ['video', 'creative', 'meta'],
    confidence: 0.85
  })
});
```

---

## 9. Sikkerhet

### 9.1 API-nøkler
- Opprett separate nøkler for ulike formål (dashboard-polling vs. webhook-mottak vs. drift)
- Bruk minimal permission per nøkkel
- Sett utløpsdato på nøkler

### 9.2 Webhook-verifisering
- Alle webhooks signeres med HMAC-SHA256
- Verifiser signaturen før du behandler payload (se `api-examples/webhook-receiver.js`)
- Bruk timing-safe comparison

### 9.3 Rate Limiting
- 100 requests/minutt per API-nøkkel
- Bruk caching i Matrix for data som ikke endres ofte
- Batch-henting der mulig (f.eks. `GET /api/v1/data/customers?limit=500`)

---

## 10. Feilhåndtering

### Vanlige HTTP-statuskoder
| Kode | Betydning | Handling |
|---|---|---|
| 200 | OK | Behandle data |
| 201 | Opprettet | Ressurs lagret |
| 400 | Ugyldig request | Sjekk request body |
| 401 | Ikke autorisert | Sjekk API-nøkkel |
| 403 | Forbudt | Mangler tillatelse |
| 404 | Ikke funnet | Ressurs finnes ikke |
| 409 | Konflikt | Duplikat (f.eks. slug) |
| 429 | Rate limited | Vent og prøv igjen |
| 500 | Serverfeil | Rapporter til admin |

### Retry-strategi
```javascript
async function fetchWithRetry(url, options, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    const res = await fetch(url, options);
    if (res.status === 429) {
      await new Promise(r => setTimeout(r, 1000 * (i + 1)));
      continue;
    }
    return res;
  }
  throw new Error('Max retries exceeded');
}
```
