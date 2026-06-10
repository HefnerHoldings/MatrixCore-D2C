# MatrixCORE Marketing Center — Full Specification

Komplett datakatalog, API-spesifikasjon og driftsinstrukser for fjernkontroll av betakaroten.plus fra MatrixCORE.

## Arkitektur

```
┌─────────────────────┐                    ┌──────────────────────┐
│     MatrixCORE      │◄───── API v1 ────►│   betakaroten.plus   │
│    (Sentralt nav)   │                    │   (Produktside)      │
│                     │◄─── Webhooks ─────│                      │
│  Beslutninger       │                    │  Data-innsamling     │
│  Godkjennelser      │───── Instrukser ──►│  AI-analyse          │
│  Budsjettjustering  │                    │  Eksperimenter       │
└─────────────────────┘                    └──────────────────────┘
```

**Dataflyt:**
1. betakaroten.plus → Matrix: Alle data pushes fortløpende via webhooks
2. Matrix → betakaroten.plus: Instrukser via API (godkjennelser, budsjetter, kampanjer)
3. All data logges med full sporbarhet

---

## Autentisering

Alle API-kall krever Bearer token:

```http
Authorization: Bearer btk_xxxxxxxx_yyyyyyyyyyyyyyyyyyyyyyyyyyyy
```

### Tillatelser

| Permission | Dekker |
|---|---|
| `*` | Full tilgang |
| `analytics:read` | Marketing, data, ML, eksperimenter |
| `content:read` | Artikler, kategorier, maler, sider |
| `content:write` | Opprette/endre innhold, A/B-tester |
| `orders:read` | Ordrer, statistikk |
| `orders:write` | Oppdatere ordrestatus |
| `contacts:read` | Nyhetsbrev-abonnenter |
| `contacts:write` | Administrere kontakter |
| `settings:read` | Sites, webhooks, API-nøkler |
| `settings:write` | Endre innstillinger, priser, pipeline |

---

## A. Eksisterende API-endepunkter

### Analytics
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/analytics/overview?days=30` | Analysesammendrag |
| GET | `/api/v1/analytics/sessions` | Sesjoner |
| GET | `/api/v1/analytics/pageviews` | Sidevisninger |
| GET | `/api/v1/analytics/conversions` | Konverteringer |
| GET | `/api/v1/analytics/funnel-events` | Funnel-hendelser |

### Ordrer
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/orders?limit=100` | Liste ordrer |
| GET | `/api/v1/orders/:id` | Hent ordre |
| PUT | `/api/v1/orders/:id/status` | Oppdater status |
| GET | `/api/v1/orders/stats/overview` | Ordrestatistikk |

### Artikler (full CRUD)
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/articles?status=published` | Liste artikler |
| GET | `/api/v1/articles/:id` | Hent artikkel |
| POST | `/api/v1/articles` | Opprett artikkel |
| PUT | `/api/v1/articles/:id` | Oppdater artikkel |
| DELETE | `/api/v1/articles/:id` | Slett artikkel |
| GET | `/api/v1/articles/stats/overview` | Artikkelstatistikk |

### Kategorier (full CRUD)
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/categories` | Liste kategorier |
| GET | `/api/v1/categories/:id` | Hent kategori |
| POST | `/api/v1/categories` | Opprett kategori |
| PUT | `/api/v1/categories/:id` | Oppdater kategori |
| DELETE | `/api/v1/categories/:id` | Slett kategori |

### Media
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/media?type=image` | Liste mediefiler |
| GET | `/api/v1/media/:id` | Hent mediefil |
| PUT | `/api/v1/media/:id` | Oppdater mediefil |
| DELETE | `/api/v1/media/:id` | Slett mediefil |

### Maler
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/templates` | Liste maler |
| GET | `/api/v1/templates/:id` | Hent mal |
| POST | `/api/v1/templates` | Opprett mal |
| PUT | `/api/v1/templates/:id` | Oppdater mal |
| DELETE | `/api/v1/templates/:id` | Slett mal |

### Abonnenter
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/subscribers?status=active` | Liste abonnenter |
| GET | `/api/v1/subscribers/:email` | Hent abonnent |
| POST | `/api/v1/subscribers` | Opprett abonnent |
| PUT | `/api/v1/subscribers/:id` | Oppdater abonnent |
| DELETE | `/api/v1/subscribers/:id` | Slett abonnent |
| GET | `/api/v1/subscribers/stats/overview` | Statistikk |

### SEO & Strukturert Data
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/page-seo` | Alle SEO-innstillinger |
| GET | `/api/v1/page-seo/:path` | SEO for side |
| GET | `/api/v1/structured-data` | Strukturert data |
| POST | `/api/v1/structured-data` | Opprett |
| PUT | `/api/v1/structured-data/:id` | Oppdater |
| DELETE | `/api/v1/structured-data/:id` | Slett |

### Nøkkelord
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/keywords?used=false` | Liste nøkkelord |
| POST | `/api/v1/keywords` | Opprett nøkkelord |
| DELETE | `/api/v1/keywords/:id` | Slett nøkkelord |

### Systemkonfigurasjon
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET/POST/PUT/DELETE | `/api/v1/sites` | Multi-site styring |
| GET/POST/PUT/DELETE | `/api/v1/webhooks` | Webhook-konfigurasjon |
| GET | `/api/v1/webhooks/:id/deliveries` | Leveringslogg |
| GET/POST/PUT/DELETE | `/api/v1/api-keys` | API-nøkler |
| GET/POST/PUT/DELETE | `/api/v1/schedules` | Innholdstidsplaner |

---

## B. Nye MarkedsføringsSenter-endepunkter

### Marketing Performance

**GET** `/api/v1/marketing/performance?days=30`

Ferdigberegnede KPIer med trender.

Response:
```json
{
  "success": true,
  "data": {
    "kpis": {
      "revenue": 45000,
      "conversions": 120,
      "visitors": 5400,
      "conversionRate": 2.22,
      "adSpend": 15000,
      "cpa": 125,
      "roas": 3.0
    },
    "previousPeriod": {
      "conversions": 95,
      "revenue": 38000
    },
    "activeExperiments": 2,
    "period": {
      "days": 30,
      "startDate": "2026-01-01T00:00:00.000Z"
    }
  }
}
```

### Marketing Experiments

| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/marketing/experiments?status=active` | Liste eksperimenter |
| GET | `/api/v1/marketing/experiments/:id` | Hent med resultater og innsikter |
| PUT | `/api/v1/marketing/experiments/:id` | Oppdater eksperiment |
| POST | `/api/v1/marketing/experiments/:id/activate` | Matrix starter eksperiment |
| POST | `/api/v1/marketing/experiments/:id/complete` | Matrix avslutter eksperiment |

**POST** `/api/v1/marketing/experiments/:id/activate`

Request:
```json
{
  "approvedBy": "matrix-admin"
}
```

Response:
```json
{
  "success": true,
  "data": {
    "id": "exp_123",
    "name": "Solklar LP vs Standard",
    "status": "active",
    "startDate": "2026-02-01T00:00:00.000Z",
    "approvedBy": "matrix-admin",
    "approvedAt": "2026-02-01T00:00:00.000Z"
  }
}
```

### Knowledge Base

| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/marketing/knowledge-base?category=best_practice` | Liste kunnskapsoppføringer |
| POST | `/api/v1/marketing/knowledge-base` | Legg til kunnskap fra Matrix |
| PUT | `/api/v1/marketing/knowledge-base/:id` | Oppdater kunnskap |

**POST** `/api/v1/marketing/knowledge-base`

Request:
```json
{
  "category": "internal_learning",
  "title": "Video-annonser konverterer bedre enn statiske",
  "content": "Basert på 3 måneders testing: video-ads har 40% høyere CR enn statiske bilder for Ditt Produkt",
  "source": "manual",
  "tags": ["video", "creative", "meta"],
  "confidence": 0.85
}
```

### AI Strategy Proposals

| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/marketing/ai-proposals?status=proposed` | Liste AI-forslag |
| PUT | `/api/v1/marketing/ai-proposals/:id/review` | Godkjenn/avvis forslag |
| POST | `/api/v1/marketing/ai-proposals/:id/implement` | Konverter til eksperiment |

**PUT** `/api/v1/marketing/ai-proposals/:id/review`

Request:
```json
{
  "status": "approved",
  "feedback": "Godkjent - start med 500 kr/uke",
  "reviewedBy": "matrix-admin"
}
```

### Ad Spend Intake

**POST** `/api/v1/marketing/ad-spend`

Motta spend-data fra Matrix (enkelt eller batch).

Request:
```json
[
  {
    "platform": "meta",
    "campaignId": "camp_123",
    "campaignName": "Ditt Produkt - Sommer 2026",
    "date": "2026-02-01",
    "spend": 500,
    "impressions": 12000,
    "clicks": 340,
    "conversions": 12
  }
]
```

---

## C. Data-endepunkter (Matrix henter rådata)

| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/data/customers?limit=100` | Kundeprofiler med RFM, CLV, fraud |
| GET | `/api/v1/data/sessions?startDate=...` | Sessions med touchpoints |
| GET | `/api/v1/data/ml-predictions?limit=50` | Klustere, scoring, dropout-profiler |
| GET | `/api/v1/data/ads?days=30` | All annonsedata (spend, kampanjer, creatives) |
| GET | `/api/v1/data/reviews?limit=100` | Anmeldelser og video-reviews |
| GET | `/api/v1/data/abandoned-carts?limit=100` | Forlatte handlekurver |
| GET | `/api/v1/data/ab-tests` | A/B-test resultater |
| GET | `/api/v1/data/content-plans` | Innholdsplaner og status |
| GET | `/api/v1/data/fraud-profiles?active=true` | Fraud blocklist |
| GET | `/api/v1/data/product-economics` | Produktregnskap med LTV/CPA |

### Product Economics Response (med beregnede felt)

```json
{
  "success": true,
  "data": [
    {
      "id": "pe_1",
      "productName": "Ditt Produkt",
      "productSlug": "royal-tan",
      "introPrice": 179,
      "monthlyPrice": 299,
      "shippingCostIntro": 49,
      "shippingCostRecurring": 0,
      "cogsPerUnit": 45,
      "platformFeePercent": 3.5,
      "expectedRetentionMonths": 5,
      "ltv6m": 1087,
      "ltv12m": 1087,
      "breakEvenCpa": 177,
      "targetCpa": 142
    }
  ]
}
```

### Customers Response (inkl. RFM)

```json
{
  "success": true,
  "data": [
    {
      "id": "cust_1",
      "phone": "+4799999999",
      "email": "ola@example.com",
      "firstName": "Ola",
      "lastName": "Nordmann",
      "totalOrders": 5,
      "totalRevenue": 1395,
      "clv": 1395,
      "fraudScore": 0,
      "rfmRecency": 5,
      "rfmFrequency": 5,
      "rfmMonetary": 4,
      "rfmSegment": "champion",
      "firstUtmSource": "meta",
      "lastUtmCampaign": "exp_royal-tan-sommer_abc123"
    }
  ]
}
```

### ML Predictions Response

```json
{
  "success": true,
  "data": {
    "clusters": [
      {
        "clusterId": 0,
        "clusterName": "Rask kjøper",
        "size": 340,
        "conversionRate": 0.12,
        "avgConversionProbability": 0.78,
        "dominantHypothesis": "high_intent",
        "bestTreatment": "direct_cta"
      }
    ],
    "models": [
      {
        "modelType": "conversion_prediction",
        "version": 3,
        "accuracy": 0.82,
        "samplesTrained": 1500,
        "active": true
      }
    ],
    "dropoutProfiles": [
      {
        "visitorId": "v_abc123",
        "pagesVisited": ["/", "/virkestoffer", "/bestill"],
        "exitPage": "/bestill",
        "hypothesisCategory": "price_sensitive",
        "hypothesisConfidence": 0.7,
        "conversionProbability": 0.45,
        "visitorCluster": 2
      }
    ]
  }
}
```

---

## D. Drift-endepunkter (Matrix styrer betakaroten)

| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| POST | `/api/v1/control/content-plan/generate` | Trigger innholdsplan-generering |
| PUT | `/api/v1/control/content-plan/:id/approve` | Godkjenn innholdsplan |
| POST | `/api/v1/control/ai/generate-article` | Trigger AI-artikkelgenerering |
| POST | `/api/v1/control/audience-sync/:segmentId` | Trigger retargeting-sync |
| POST | `/api/v1/control/ab-test` | Opprett A/B-test |
| PUT | `/api/v1/control/ab-test/:id` | Styr A/B-test |
| PUT | `/api/v1/control/pipeline-settings` | Oppdater AI-pipeline-konfig |
| POST | `/api/v1/control/seo/analyze/:articleId` | Trigger SEO-analyse |
| POST | `/api/v1/control/keyword-check` | Trigger keyword-ranking-sjekk |
| PUT | `/api/v1/control/product-economics/:slug` | Oppdater produktregnskap |
| PUT | `/api/v1/control/pricing` | Oppdater produktpriser |
| POST | `/api/v1/matrix/instructions` | Generelt instruksjon-endepunkt |

### Sider (Matrix kontrollerer statiske sider)

| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/pages` | Liste alle redigerbare sider |
| GET | `/api/v1/pages/:path` | Hent side med innhold og SEO |
| PUT | `/api/v1/pages/:path` | Oppdater side (innhold, SEO, alt) |

**PUT** `/api/v1/pages/vilkar`

Request:
```json
{
  "title": "Kjøpsbetingelser",
  "content": "<h1>Oppdaterte vilkår</h1><p>...</p>",
  "metaTitle": "Kjøpsbetingelser | Betakaroten.plus",
  "metaDescription": "Våre kjøpsbetingelser og vilkår"
}
```

### Prisoppdatering

**PUT** `/api/v1/control/pricing`

Request:
```json
{
  "productSlug": "royal-tan",
  "introPrice": 199,
  "monthlyPrice": 299,
  "shippingCostIntro": 0,
  "shippingCostRecurring": 0
}
```

### Opprett A/B-test

**POST** `/api/v1/control/ab-test`

Request:
```json
{
  "name": "Bestill-knapp farge",
  "page": "/",
  "element": "cta-button",
  "variants": "[{\"id\":\"A\",\"label\":\"Gull\"},{\"id\":\"B\",\"label\":\"Grønn\"}]",
  "trafficSplit": 50
}
```

### Generell instruksjon

**POST** `/api/v1/matrix/instructions`

Request:
```json
{
  "action": "update_hero_text",
  "payload": {
    "headline": "Ny overskrift",
    "subheadline": "Ny undertekst"
  }
}
```

---

## E. Webhook-katalog

### Eksisterende webhooks (9)

| Event | Beskrivelse | Payload |
|---|---|---|
| `order.created` | Ny ordre | Ordre-objekt |
| `order.updated` | Ordre oppdatert | Ordre-objekt |
| `order.completed` | Ordre fullført | Ordre-objekt |
| `article.created` | Artikkel opprettet | Artikkel-objekt |
| `article.updated` | Artikkel oppdatert | Artikkel-objekt |
| `article.published` | Artikkel publisert | Artikkel-objekt |
| `article.deleted` | Artikkel slettet | `{ id, title }` |
| `subscriber.created` | Ny abonnent | Abonnent-objekt |
| `subscriber.unsubscribed` | Abonnent avmeldt | Abonnent-objekt |

### Nye webhooks (14)

| Event | Beskrivelse | Payload |
|---|---|---|
| `conversion.tracked` | Konvertering registrert | `{ id, visitorId, value, utmSource, utmCampaign, landingPage }` |
| `session.completed` | Session avsluttet | `{ id, visitorId, landingPage, device, pagesVisited, duration }` |
| `ml.prediction_updated` | Ny kluster/scoring | `{ visitorId, cluster, conversionProbability, hypothesis }` |
| `experiment.result_added` | Daglig eksperiment-data | `{ experimentId, date, visits, conversions, spend, revenue }` |
| `experiment.completed` | Eksperiment avsluttet | Eksperiment-objekt med innsikter |
| `ai.proposal_created` | Nytt AI-forslag | AI-forslag-objekt |
| `ai.knowledge_updated` | Kunnskapsbase oppdatert | Kunnskapsoppføring-objekt |
| `fraud.alert` | Ny fraud-deteksjon | `{ orderId, fraudScore, fraudFlags, phone }` |
| `cart.abandoned` | Forlatt handlekurv | `{ id, email, phone, visitorId, recoveryToken }` |
| `review.submitted` | Ny anmeldelse | Anmeldelse-objekt |
| `marketing.performance_updated` | Daglig KPI-oppsummering | KPI-sammendrag |
| `content_plan.generated` | Innholdsplan klar | Innholdsplan-objekt |
| `seo.analysis_completed` | SEO-analyse ferdig | `{ articleId, scores }` |
| `audience.sync_completed` | Retargeting-sync ferdig | `{ segmentId, platform, matchedUsers }` |

### Webhook Payload Format

```json
{
  "event": "conversion.tracked",
  "timestamp": "2026-02-01T14:30:00.000Z",
  "data": {
    "id": "conv_abc123",
    "visitorId": "v_xyz789",
    "value": 228,
    "utmSource": "meta",
    "utmCampaign": "exp_royal-tan-sommer_abc123",
    "landingPage": "/lp/solklar"
  }
}
```

### Signaturverifisering

Header: `X-Webhook-Signature: sha256=<hmac_hex>`

```javascript
const crypto = require('crypto');
function verify(payload, signature, secret) {
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
```

---

## F. Datakatalog — 21 domener

### 1. Kunder & RFM (`customers`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | varchar | Primærnøkkel |
| phone | text | Telefonnummer (unik) |
| email | text | E-post |
| firstName, lastName | text | Navn |
| totalOrders | integer | Antall ordrer |
| totalRevenue | integer | Total omsetning (NOK) |
| cancelledOrders | integer | Kansellerte ordrer |
| clv | integer | Kundelivstidsverdi (NOK) |
| fraudScore | integer | Fraud-score (0-100) |
| fraudFlags | text | Fraud-flagg |
| isBlocked | boolean | Blokkert? |
| firstUtmSource/Medium/Campaign | text | Første attribusjon |
| lastUtmSource/Medium/Campaign | text | Siste attribusjon |
| rfmRecency/Frequency/Monetary | integer | RFM-scorer |
| rfmSegment | text | RFM-segment |
| firstOrderAt, lastOrderAt | timestamp | Ordre-tidspunkter |

**API:** `GET /api/v1/data/customers`

### 2. Ordrer & Attribusjon (`orders`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | varchar | Primærnøkkel |
| wooOrderId | text | WooCommerce ordre-ID |
| firstName, lastName, email, phone | text | Kundeinformasjon |
| address, zipCode, city | text | Adresse |
| orderValue | integer | Beløp i NOK |
| status | text | Status (pending/completed/cancelled) |
| utmSource/Medium/Campaign/Term/Content | text | UTM-parametere |
| landingPage | text | Landingsside |
| sessionId, visitorId | text | Session-kobling |
| gclid, fbclid | text | Annonseklikk-IDer |
| fraudScore | integer | Fraud-score |
| fraudFlags | text | Fraud-flagg |
| customerId | varchar | Kundekobling |

**API:** `GET /api/v1/orders`

### 3. Sessions & Atferd (`sessions`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | varchar | Primærnøkkel |
| visitorId | text | Besøkende-ID |
| utmSource/Medium/Campaign/Term/Content | text | UTM |
| referrer | text | Henviser |
| landingPage | text | Landingsside |
| device, browser, country | text | Enhet |
| trafficType | text | Trafikktype |
| firstSeen, lastSeen | timestamp | Tidspunkter |

**API:** `GET /api/v1/data/sessions`

### 4. Besøksprofiler (`visitor_profiles`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| visitorId | text | Besøkende-ID |
| language, timezone | text | Språk/tidssone |
| os, platform | text | OS/plattform |
| screenWidth/Height | integer | Skjermstørrelse |
| browserName/Version | text | Nettleser |
| deviceBrand/Model | text | Enhet |
| connectionType | text | Tilkoblingstype |
| adBlocker | boolean | Annonseblokkering |
| vpnSuspected | boolean | VPN mistanke |
| ipCity/Region/Country | text | IP-geolokasjon |

### 5. ML & Prediksjon

**Visitor Clusters** (`visitor_clusters`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| clusterId | integer | Kluster-ID |
| clusterName | text | Navn (f.eks. "Rask kjøper") |
| size | integer | Antall besøkende |
| conversionRate | real | Konverteringsrate |
| avgConversionProbability | real | Gjennomsnittlig sannsynlighet |
| dominantHypothesis | text | Dominant hypotese |
| bestTreatment | text | Beste behandling |

**Dropout Profiles** (`dropout_profiles`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| visitorId | text | Besøkende-ID |
| pagesVisited | text[] | Sider besøkt |
| exitPage | text | Utgangsside |
| hypothesisCategory | text | Hypotesekategori |
| hypothesisConfidence | real | Konfidens |
| conversionProbability | real | Konverteringssannsynlighet |
| visitorCluster | integer | Kluster |
| converted | boolean | Konvertert? |

**ML Model Versions** (`ml_model_versions`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| modelType | text | Modelltype |
| version | integer | Versjon |
| accuracy | real | Nøyaktighet |
| samplesTrained | integer | Treningsdata |
| active | boolean | Aktiv |

**API:** `GET /api/v1/data/ml-predictions`

### 6. Annonser (`ad_spend`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| platform | text | Plattform (meta/google/tiktok) |
| campaignId/Name | text | Kampanje-ID/navn |
| adsetName | text | Annonsesett |
| date | timestamp | Dato |
| spend | integer | Forbruk (NOK) |
| impressions | integer | Visninger |
| clicks | integer | Klikk |
| conversions | integer | Konverteringer |
| reach | integer | Rekkevidde |

**API:** `GET /api/v1/data/ads`

### 7. Annonseplattformer (`ad_platform_connections`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| platform | text | meta/google/tiktok |
| accountId/Name | text | Kontoinformasjon |
| status | text | connected/disconnected |
| lastSyncAt | timestamp | Siste synk |
| syncFrequency | text | Synkfrekvens |

### 8. Innhold & SEO (`articles`, `page_seo`)

**Articles** — se artikkel-CRUD i seksjon A.

**Page SEO** (`page_seo`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| path | text | URL-sti (unik) |
| title | text | Sidetittel |
| content | text | Sideinnhold (HTML) |
| metaTitle/Description | text | Meta-tagger |
| keywords | text | Nøkkelord |
| seoScore | integer | SEO-score |

**API:** `GET/PUT /api/v1/pages/:path`

### 9. A/B-testing (`ab_tests`, `ab_test_impressions`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| name | text | Testnavn |
| page | text | Side |
| element | text | Element |
| variants | text | Varianter (JSON) |
| trafficSplit | integer | Trafikkdeling % |
| status | text | draft/running/completed |
| winnerVariant | text | Vinner |

**API:** `GET /api/v1/data/ab-tests`, `POST/PUT /api/v1/control/ab-test`

### 10. Anmeldelser (`product_reviews`, `video_reviews`)

**Product Reviews:**

| Kolonne | Type | Beskrivelse |
|---|---|---|
| name | text | Anmelderens navn |
| rating | integer | Vurdering (1-5) |
| title, content | text | Tittel og innhold |
| verified | boolean | Verifisert kjøp |
| status | text | pending/approved/rejected |

**Video Reviews:**

| Kolonne | Type | Beskrivelse |
|---|---|---|
| firstName, lastName | text | Navn |
| videoUrl | text | Video-URL |
| status | text | pending/approved/rejected |
| duration | integer | Varighet (sekunder) |

**API:** `GET /api/v1/data/reviews`

### 11. Forlatte handlekurver (`abandoned_carts`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| visitorId | text | Besøkende-ID |
| email, phone | text | Kontaktinfo |
| recoveryToken | text | Gjenopprettings-token |
| emailSent/smsSent | boolean | Påminnelse sendt |
| recovered | boolean | Gjenopprettet? |
| convertedOrderId | text | Konvertert ordre-ID |

**API:** `GET /api/v1/data/abandoned-carts`

### 12. Nyhetsbrev (`newsletter_subscribers`)

Se abonnent-endepunkter i seksjon A.

### 13. Fraud (`fraud_profiles`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| phone, email, ipAddress | text | Identifikatorer |
| addressHash | text | Adresse-hash |
| riskType | text | Risikoype |
| severity | text | Alvorlighetsgrad |
| isActive | boolean | Aktiv |

**API:** `GET /api/v1/data/fraud-profiles`

### 14. AI-pipeline (`ai_strategy_proposals`, `ai_feedback_rules`)

**AI Strategy Proposals:**

| Kolonne | Type | Beskrivelse |
|---|---|---|
| proposalType | text | new_experiment/budget_change/etc. |
| title | text | Tittel |
| rationale | text | Begrunnelse |
| proposedAction | jsonb | Detaljert plan |
| supportingEvidence | jsonb | Støttebevis |
| priority | text | low/medium/high/critical |
| status | text | draft/proposed/approved/rejected |
| feedback | text | Tilbakemelding |
| implementedExperimentId | varchar | Koblet eksperiment |

**API:** `GET /api/v1/marketing/ai-proposals`

### 15. Eksperimenter (`marketing_experiments`, `experiment_results`, `experiment_insights`)

**Marketing Experiments:**

| Kolonne | Type | Beskrivelse |
|---|---|---|
| name | text | Eksperimentnavn |
| status | text | planned/active/completed/archived |
| productSlug | text | Produkt |
| platforms | text[] | Plattformer |
| landingPages | text[] | Landingssider |
| adTypes | text[] | Annonsetyper |
| weeklyBudget/totalBudget | integer | Budsjett (NOK) |
| utmCampaign | text | UTM-kampanje (auto) |
| goalMetric | text | conversion_rate/cpa/roas/revenue |
| goalTarget | real | Målverdi |
| createdBy | text | human/ai |
| approvedBy | text | Godkjent av |

**Experiment Results:**

| Kolonne | Type | Beskrivelse |
|---|---|---|
| experimentId | varchar | Eksperiment-ref |
| date | timestamp | Dato |
| landingPage | text | Landingsside |
| adType | text | Annonsetype |
| platform | text | Plattform |
| visits/conversions/spend/revenue | integer | Resultater |

**Experiment Insights:**

| Kolonne | Type | Beskrivelse |
|---|---|---|
| experimentId | varchar | Eksperiment-ref |
| insightType | text | winner/loser/anomaly/opportunity/learning |
| title, description | text | Innsikt |
| confidence | real | Konfidens (0-1) |
| dataPoints | jsonb | Data |

**API:** `GET /api/v1/marketing/experiments`

### 16. Kunnskapsbase (`marketing_knowledge_base`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| category | text | experiment_result/market_trend/best_practice/platform_update/internal_learning/competitor_insight/hypothesis/theory |
| title | text | Tittel |
| content | text | Innhold |
| source | text | internal_data/web_research/experiment_N/manual/ai_analysis |
| sourceUrl | text | Kilde-URL |
| tags | text[] | Tagger |
| confidence | real | Konfidens (0-1) |
| validUntil | timestamp | Utløpsdato |
| isActive | boolean | Aktiv |
| supersededBy | varchar | Erstattet av |
| hypothesisStatus | text | untested/testing/confirmed/disproven/inconclusive |
| linkedExperimentId | varchar | Koblet eksperiment |

**API:** `GET/POST/PUT /api/v1/marketing/knowledge-base`

### 17. Produktøkonomi (`product_economics`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| productName | text | Produktnavn |
| productSlug | text | Slug (unik) |
| introPrice | integer | Introduksjonspris (NOK) |
| monthlyPrice | integer | Månedspris (NOK) |
| shippingCostIntro/Recurring | integer | Fraktkostnad (NOK) |
| cogsPerUnit | integer | Varekostnad per enhet (NOK) |
| platformFeePercent | real | Plattformgebyr % |
| expectedRetentionMonths | integer | Forventet retensjon |

**Beregnede felt (levert av API):**

| Felt | Formel |
|---|---|
| ltv6m | introProfit + monthlyProfit × min(5, retention-1) |
| ltv12m | introProfit + monthlyProfit × min(11, retention-1) |
| breakEvenCpa | introRevenue - introCost |
| targetCpa | breakEvenCpa × 0.8 |

**API:** `GET /api/v1/data/product-economics`, `PUT /api/v1/control/product-economics/:slug`

### 18. Konverteringer (`conversions`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| sessionId | varchar | Session-ref |
| visitorId | text | Besøkende-ID |
| orderId | text | Ordre-ID |
| value | integer | Verdi (NOK) |
| utmSource/Medium/Campaign | text | Attribusjon |
| landingPage | text | Landingsside |

**API:** `GET /api/v1/analytics/conversions`

### 19. Media (`media_assets`, `media_renditions`, `media_usage`)

Se media-endepunkter i seksjon A.

### 20. Exit-intent (`exit_intent_chats`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| visitorId | text | Besøkende-ID |
| messages | jsonb | Chat-meldinger |
| outcome | text | closed/converted/continued |
| converted | boolean | Konvertert? |
| dropoutCategory | text | Dropout-kategori |

### 21. System (`sites`, `webhooks`, `api_keys`, `dashboard_settings`)

Se systemkonfigurasjon i seksjon A.

---

## G. Beregnede felt og formler

### LTV-beregning

```
introRevenue = introPrice + shippingCostIntro
monthlyRevenue = monthlyPrice + shippingCostRecurring
introCost = cogsPerUnit + (introPrice × platformFeePercent / 100)
monthlyCost = cogsPerUnit + (monthlyPrice × platformFeePercent / 100)
introProfit = introRevenue - introCost
monthlyProfit = monthlyRevenue - monthlyCost

LTV(6m) = introProfit + monthlyProfit × min(5, retention - 1)
LTV(12m) = introProfit + monthlyProfit × min(11, retention - 1)
```

### Break-even CPA

```
breakEvenCPA = introProfit
targetCPA = breakEvenCPA × 0.8  (20% margin)
```

### ROAS

```
ROAS = revenue / adSpend
```

### Marginal CPA

```
marginalCPA = (totalSpend_new - totalSpend_old) / (totalConversions_new - totalConversions_old)
```

---

## H. Multi-produkt

Matrix håndterer data fra flere produktsider ved å:

1. Bruke `productSlug` som skillenøkkel i eksperimenter og produktøkonomi
2. Bruke `sites`-tabellen for å registrere hver produktside
3. Ha separate API-nøkler per produktside
4. Motta webhooks med site-identifikator

---

## I. Sikkerhet

- **API-nøkler**: SHA-256 hashet, kun prefix lagret lesbart
- **Rate limiting**: 100 requests/minutt per API-nøkkel
- **HMAC-signerte webhooks**: SHA-256 signatur i `X-Webhook-Signature`
- **Permission-basert tilgang**: Granulære tillatelser per nøkkel
- **Nøkkelutløp**: Valgfri utløpsdato per API-nøkkel
- **Hemmeligheter maskert**: Secrets returneres aldri i klartekst via API
