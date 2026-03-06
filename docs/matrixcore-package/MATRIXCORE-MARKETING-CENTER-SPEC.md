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

### AI-anbefalinger
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/ai-recommendations` | Liste AI-anbefalinger |
| PUT | `/api/v1/ai-recommendations/:id/status` | Oppdater status |

### Systemkonfigurasjon
| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET/POST/PUT/DELETE | `/api/v1/sites` | Multi-site styring |
| GET/POST/PUT/DELETE | `/api/v1/webhooks` | Webhook-konfigurasjon |
| GET | `/api/v1/webhooks/:id/deliveries` | Leveringslogg |
| GET/POST/PUT/DELETE | `/api/v1/api-keys` | API-nøkler |
| GET/POST/PUT/DELETE | `/api/v1/schedules` | Innholdstidsplaner |

---

## B. MarkedsføringsSenter-endepunkter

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

### Knowledge Base

| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/marketing/knowledge-base?category=best_practice` | Liste kunnskapsoppføringer |
| POST | `/api/v1/marketing/knowledge-base` | Legg til kunnskap fra Matrix |
| PUT | `/api/v1/marketing/knowledge-base/:id` | Oppdater kunnskap |

### AI Strategy Proposals

| Metode | Endepunkt | Beskrivelse |
|---|---|---|
| GET | `/api/v1/marketing/ai-proposals?status=proposed` | Liste AI-forslag |
| PUT | `/api/v1/marketing/ai-proposals/:id/review` | Godkjenn/avvis forslag |
| POST | `/api/v1/marketing/ai-proposals/:id/implement` | Konverter til eksperiment |

### Ad Spend Intake

**POST** `/api/v1/marketing/ad-spend`

Motta spend-data fra Matrix (enkelt eller batch).

Request:
```json
[
  {
    "platform": "meta",
    "campaignId": "camp_123",
    "campaignName": "Royal Tan - Sommer 2026",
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

## F. Datakatalog — Alle domener (85+ tabeller)

### 1. Brukere (`users`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | varchar | Primærnøkkel (UUID) |
| username | text | Brukernavn (unik) |
| email | text | E-post (unik) |
| password | text | bcrypt-hash |
| role | text | admin/superadmin |
| displayName | text | Visningsnavn |
| active | boolean | Aktiv? |
| lastLoginAt | timestamp | Siste innlogging |

### 2. Kunder & RFM (`customers`)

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
| subscriptionStatus | text | active/cancelled/on-hold |
| subscriptionDurationDays | integer | Abonnementets varighet |
| totalRenewals | integer | Antall fornyelser |
| nextPaymentDate | timestamp | Neste betaling |
| clv | integer | Beregnet CLV |

**API:** `GET /api/v1/data/customers`

### 3. Abonnementer (`subscriptions`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| wooSubscriptionId | text | WooCommerce sub ID (unik) |
| customerId | varchar | Kunde-ref |
| phone | text | Telefonnummer |
| status | text | active/cancelled/on-hold/expired/pending |
| startDate | timestamp | Startdato |
| endDate | timestamp | Sluttdato |
| cancelledDate | timestamp | Kansellert dato |
| nextPaymentDate | timestamp | Neste betaling |
| billingPeriod | text | month/year |
| billingInterval | integer | Intervall |
| totalRenewals | integer | Antall fornyelser |
| recurringAmount | integer | Beløp per fornyelse |
| relatedOrderIds | text[] | Tilknyttede ordrer |

### 4. Ordrer & Attribusjon (`orders`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | varchar | Primærnøkkel |
| wooOrderId | text | WooCommerce ordre-ID |
| firstName, lastName, email, phone | text | Kundeinformasjon |
| address, zipCode, city | text | Adresse |
| orderValue | integer | Beløp i NOK |
| status | text | pending/completed/cancelled/fraud_held/woo_failed |
| wooStatus | text | WooCommerce status |
| utmSource/Medium/Campaign/Term/Content | text | UTM-parametere |
| landingPage | text | Landingsside |
| sessionId, visitorId | text | Session-kobling |
| gclid, fbclid | text | Annonseklikk-IDer |
| fraudScore | integer | Fraud-score |
| fraudFlags | text | Fraud-flagg (JSON) |
| customerId | varchar | Kundekobling |

**API:** `GET /api/v1/orders`

### 5. Sessions & Atferd (`sessions`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | varchar | Primærnøkkel |
| visitorId | text | Besøkende-ID |
| utmSource/Medium/Campaign/Term/Content | text | UTM |
| referrer | text | Henviser |
| landingPage | text | Landingsside |
| device, browser, country | text | Enhet |
| trafficType | text | Trafikktype (ai_search/organic/social/paid/direct/referral) |
| firstSeen, lastSeen | timestamp | Tidspunkter |

### 6. Besøksprofiler (`visitor_profiles`)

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

### 7. Touchpoints (`touchpoints`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| sessionId | varchar | Session-ref |
| visitorId | text | Besøkende-ID |
| scrollDepthMax/Avg | integer | Scroll-dybde |
| timeOnPageMs | integer | Tid på side (ms) |
| ctaClickCount | integer | CTA-klikk |
| ctaClicks | text | CTA-klikk detaljer (JSON) |
| exitIntent | boolean | Exit intent registrert |
| exitIntentCount | integer | Antall exit intent |
| formInteractions | integer | Skjemainteraksjoner |
| deviceType | text | Enhetstype |

### 8. ML & Prediksjon

**Visitor Clusters** (`visitor_clusters`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| clusterId | integer | Kluster-ID |
| clusterName | text | Navn (f.eks. "Mobil-forskere") |
| centroid | real[] | Sentroid-vektor (14 dimensjoner) |
| size | integer | Antall besøkende |
| conversionRate | real | Konverteringsrate |
| avgConversionProbability | real | Gjennomsnittlig sannsynlighet |
| description | text | Klusterbeskrivelse |

**Dropout Profiles** (`dropout_profiles`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| visitorId | text | Besøkende-ID |
| sessionId | varchar | Session-ref |
| pagesVisited | text[] | Sider besøkt |
| pagesMissing | text[] | Sider som mangler (vs. konverterende brukere) |
| exitPage | text | Utgangsside |
| totalTimeMs | integer | Total tid (ms) |
| maxScrollDepth | integer | Maks scroll % |
| ctaClicks | text[] | CTA-klikk |
| exitIntentCount | integer | Exit intent |
| searchTerm | text | Søkeord (UTM term) |
| deviceType | text | Enhet |
| contentCategoriesViewed | text[] | Innholdskategorier sett |
| funnelStageReached | text | landing/product_view/content_deep/checkout_start/checkout_form |
| hypothesisCategory | text | sosial_bevis/pris_usikkerhet/troverdighet/resultat_tvil/praktisk_info/generell |
| hypothesisConfidence | real | Konfidens (0-1) |
| hypothesisReasoning | text | Forklaring |
| recommendedTreatment | text | Anbefalt retargeting-behandling |
| converted | boolean | Konvertert? |
| convertedAt | timestamp | Konverteringstidspunkt |
| convertedOrderId | varchar | Ordre-ref |
| returned | boolean | Kom tilbake? |
| returnedVia | text | google_ad/meta_ad/email/sms/organic |
| hypothesisConfirmed | boolean | Hypotese bekreftet? |
| treatmentDelivered | text | Behandling levert |

**Hypothesis Performance** (`hypothesis_performance`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| hypothesisCategory | text | Kategori |
| clusterId | integer | Kluster (null = global) |
| totalHypotheses | integer | Totalt antall |
| treatmentsDelivered | integer | Behandlinger levert |
| returned | integer | Returnerte |
| converted | integer | Konverterte |
| confirmed | integer | Hypotese bekreftet |
| returnRate | real | Returrate |
| conversionRate | real | Konverteringsrate |
| confirmationRate | real | Bekreftelsesrate |
| avgTimeToReturnHours | real | Snitt timer til retur |
| bestTreatment | text | Beste behandling |
| bestPlatform | text | Beste plattform |
| byDevice | jsonb | Per enhet |
| byChannel | jsonb | Per kanal |

**ML Model Versions** (`ml_model_versions`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| modelType | text | Modelltype (conversion) |
| version | integer | Versjon |
| accuracy | real | Nøyaktighet |
| samplesTrained | integer | Treningsdata |
| featureImportance | jsonb | Feature importance (14 features) |
| active | boolean | Aktiv |

**API:** `GET /api/v1/data/ml-predictions`

### 9. Annonser

**Ad Spend** (`ad_spend`):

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

**Ad Search Terms** (`ad_search_terms`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| searchTerm | text | Søkeord |
| campaignId/Name | text | Kampanje |
| matchType | text | Match-type |
| impressions/clicks/conversions/spend | integer | Metrikker |
| conversionRate | real | Konverteringsrate |

**Ad Level Performance** (`ad_level_performance`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| adId/adName | text | Annonse-ID/navn |
| campaignId/adGroupId | text | Hierarki |
| headline/description | text | Annonsetekst |
| spend/impressions/clicks/conversions | integer | Metrikker |
| cpa/roas | real | Beregnede KPIer |

**Ad Optimization Reports** (`ad_optimization_reports`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| platform | text | Plattform |
| period | text | Periode |
| recommendations | jsonb | AI-anbefalinger |
| performanceData | jsonb | Ytelsesdata |

**API:** `GET /api/v1/data/ads`

### 10. Annonseplattformer (`ad_platform_connections`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| platform | text | meta/google/tiktok |
| accountId/Name | text | Kontoinformasjon |
| accessToken/refreshToken | text | OAuth tokens |
| tokenExpiresAt | timestamp | Token-utløp |
| status | text | connected/disconnected |
| lastSyncAt | timestamp | Siste synk |
| lastSuccessfulSync | timestamp | Siste vellykkede synk |
| syncFrequency | text | Synkfrekvens |
| consecutiveErrors | integer | Feil på rad |

### 11. Ad Campaigns (Facebook Builder)

**Ad Campaigns** (`ad_campaigns`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| name | text | Kampanjenavn |
| status | text | draft/active/paused/completed |
| platform | text | meta/google |
| objective | text | conversions/traffic/awareness |
| dailyBudget/totalBudget | integer | Budsjett (NOK) |
| targeting | jsonb | Målgruppe |
| schedule | jsonb | Tidsplan |

**Ad Creatives** (`ad_creatives`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| campaignId | varchar | Kampanje-ref |
| name | text | Kreativnavn |
| framework | text | PAS/AIDA/before_after/social_proof/ugc/benefit_focused |
| headline/description/callToAction | text | Tekst |
| imageUrl | text | Bilde |

**Ad Creative Variants** (`ad_creative_variants`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| creativeId | varchar | Kreativ-ref |
| headline/primaryText/callToAction | text | Variant-tekst |
| utmContent | text | Unik UTM-kode |
| trackingUrl | text | Tracking-URL |

### 12. Innhold & SEO

**Articles** — se artikkel-CRUD i seksjon A. Inkluderer:
- SEO-felter: seoScore, readabilityScore, llmScore, seoDetails, llmDetails
- Strukturert data: faqSchema, shortAnswer, definitions, howToSteps, citations
- Intern/ekstern linking: articleInternalLinks, articleExternalLinks
- Review-system: reviewStatus, reviewToken, aiQualityScore
- Refresh-tracking: refreshedAt, refreshCount

**Page SEO** (`page_seo`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| path | text | URL-sti (unik) |
| title | text | Sidetittel |
| content | text | Sideinnhold (HTML) |
| metaTitle/Description | text | Meta-tagger |
| keywords | text | Nøkkelord |
| seoScore | integer | SEO-score |

**Keyword Rankings** (`keyword_rankings`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| keyword | text | Søkeord |
| position | integer | SERP-posisjon |
| previousPosition | integer | Forrige posisjon |
| searchVolume | integer | Søkevolum |
| url | text | Rankende URL |
| checkedAt | timestamp | Sjekket dato |

### 13. A/B-testing (`ab_tests`, `ab_test_impressions`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| name | text | Testnavn |
| page | text | Side |
| element | text | Element |
| variants | text | Varianter (JSON) |
| trafficSplit | integer | Trafikkdeling % |
| status | text | draft/running/completed |
| winnerVariant | text | Vinner |

### 14. Anmeldelser

**Product Reviews** (`product_reviews`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| name | text | Anmelderens navn |
| rating | integer | Vurdering (1-5) |
| title, content | text | Tittel og innhold |
| verified | boolean | Verifisert kjøp |
| status | text | pending/approved/rejected |

**Video Reviews** (`video_reviews`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| firstName, lastName | text | Navn |
| videoUrl | text | Video-URL |
| status | text | pending/approved/rejected |
| duration | integer | Varighet (sekunder) |

### 15. Forlatte handlekurver (`abandoned_carts`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| visitorId | text | Besøkende-ID |
| email, phone, firstName | text | Kontaktinfo |
| recoveryToken | text | Gjenopprettings-token |
| emailSentAt/smsSentAt | timestamp | Påminnelse sendt |
| recovered | boolean | Gjenopprettet? |
| convertedOrderId | text | Konvertert ordre-ID |

### 16. Fraud (`fraud_profiles`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| phone, email, ipAddress | text | Identifikatorer |
| addressHash | text | SHA-256 adresse-hash |
| riskType | text | Risikotype |
| severity | text | low/medium/high/critical |
| isActive | boolean | Aktiv |
| source | text | Kilde |
| wooOrderId | text | Ordre-ref |

### 17. Eksperimenter

**Marketing Experiments** (`marketing_experiments`):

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

**Experiment Results** (`experiment_results`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| experimentId | varchar | Eksperiment-ref |
| date | timestamp | Dato |
| landingPage | text | Landingsside |
| adType | text | Annonsetype |
| platform | text | Plattform |
| visits/conversions/spend/revenue | integer | Resultater |

**Experiment Insights** (`experiment_insights`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| experimentId | varchar | Eksperiment-ref |
| insightType | text | winner/loser/anomaly/opportunity/learning |
| title, description | text | Innsikt |
| confidence | real | Konfidens (0-1) |
| dataPoints | jsonb | Data |

### 18. AI Strategy Proposals (`ai_strategy_proposals`)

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

### 19. Kunnskapsbase (`marketing_knowledge_base`)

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

### 20. Produktøkonomi (`product_economics`)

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

### 21. AI Content Production Pipeline

**Content Plans** (`content_plans`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| month | integer | Måned (1-12) |
| year | integer | År |
| status | text | draft/pending_approval/approved/active/completed |
| totalArticles | integer | Antall artikler |
| approvedBy | varchar | Godkjent av |

**Content Plan Items** (`content_plan_items`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| planId | varchar | Plan-ref |
| searchPhrase | text | Søkefrase |
| categoryId | varchar | Kategori-ref |
| publishDate | timestamp | Publiseringsdato |
| status | text | planned/generating/generated/pending_review/approved/published/rejected |
| track | text | pillar/research |
| estimatedValue | integer | Estimert verdi |
| articleId | varchar | Artikkel-ref |

**Pipeline Settings** (`pipeline_settings`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| articlesPerWeek | integer | Artikler per uke |
| publishDays | text | JSON array av ukedager |
| categoryDistribution | text | JSON prosentfordeling |
| styleGuide | text | Redaksjonell stilguide |
| defaultTone/Length | text | Standardinnstillinger |
| generationHour | integer | Genereringstime |
| daysBeforePublish | integer | Dager før publisering |
| reviewerEmail/Name | text | Anmelder |
| pillarFrequency | text | Pillar-frekvens |
| researchFrequency | text | Research-frekvens |
| researchEnabled | boolean | Research aktivert |
| lastKeywordIndex | integer | Siste keyword-indeks |

### 22. AI Memory System

**AI Feedback Rules** (`ai_feedback_rules`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| rule | text | Komprimert instruksjon |
| sourceType | text | review_comment/rejection/edit/performance |
| sourceId | varchar | Kilde-ref |
| category | text | tone/structure/content/images/seo |
| weight | integer | Viktighet (1-10) |
| isActive | boolean | Aktiv |

**Review Comments** (`review_comments`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| articleId | varchar | Artikkel-ref |
| sectionIndex | integer | Seksjonsnummer |
| sectionType | text | h2/p/figure/blockquote |
| comment | text | Tilbakemelding |
| actionTaken | text | revised/ignored/manual_edit |

**Magic Links** (`magic_links`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| token | text | 64-tegn hex token (SHA-256 hashet) |
| userId | varchar | Bruker-ref |
| articleId | varchar | Artikkel-ref |
| expiresAt | timestamp | Utløp (72 timer) |
| usedAt | timestamp | Brukt dato |

### 23. Content Costs (`content_costs`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| articleId | varchar | Artikkel-ref |
| costType | text | ai_generation/ai_revision/stock_image/ai_image |
| amountTokens | integer | Claude tokens brukt |
| amountNok | integer | Kostnad i NOK |
| description | text | Hva ble gjort |

### 24. Auto-Tuning Log (`content_tuning_log`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| phase | text | cold_start/learning/optimizing |
| adjustmentType | text | length/category_distribution/tone |
| field | text | Felt som ble endret |
| oldValue/newValue | text | Gammel/ny verdi |
| reason | text | Begrunnelse |
| confidence | real | Konfidens |
| dataPoints | integer | Datapunkter |

### 25. Dashboard & System

**Dashboard Goals** (`dashboard_goals`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| metric | text | revenue/conversions/visitors/cr/cpa |
| targetValue | integer | Målverdi |
| period | text | daily/weekly/monthly |

**System Events** (`system_events`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| type | text | auto_tuning/error/info |
| title | text | Tittel |
| detail | text | Detaljer |
| severity | text | info/warning/error |

### 26. Kaptein AI Assistant

**AI Conversations** (`ai_conversations`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| userId | varchar | Bruker-ref |
| context | text | Kontekst-type |
| messages | jsonb | Meldingshistorikk |
| title | text | Samtaletittel |

**AI Reminders** (`ai_reminders`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| userId | varchar | Bruker-ref |
| message | text | Påminnelse |
| dueAt | timestamp | Forfallsdato |
| status | text | pending/completed/dismissed/snoozed |

**AI Context Snapshots** (`ai_context_snapshots`):

| Kolonne | Type | Beskrivelse |
|---|---|---|
| contextType | text | Kontekst-type |
| data | jsonb | Snapshot-data |
| version | integer | Versjon |

### 27. Exit Intent Chat (`exit_intent_chats`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| visitorId | text | Besøkende-ID |
| messages | jsonb | Chat-meldinger |
| outcome | text | closed/converted/continued |
| converted | boolean | Konvertert? |
| dropoutCategory | text | Dropout-kategori |

### 28. Marketing Research (`marketing_research_log`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| researchType | text | Forskningstype |
| query | text | Søk |
| results | jsonb | Resultater |
| source | text | Kilde |

### 29. Facebook Event Log (`fb_event_logs`)

| Kolonne | Type | Beskrivelse |
|---|---|---|
| eventName | text | PageView/Purchase/etc. |
| eventId | text | Unik hendelse-ID |
| success | boolean | Sendt OK? |
| paramCount | integer | Antall PII-parametere |
| hasEmail/hasPhone/hasFbp/etc. | boolean | Datakvalitet |

### 30. Additional Tables

- `article_versions` — Artikkelversjonshistorikk
- `article_seo_analysis` — SEO-analyseresultater
- `content_schedules` — Innholdstidsplaner
- `schedule_runs` — Kjøringslogg
- `content_proposals` — Innholdsforslag
- `article_templates` — Artikkelmaler
- `redirects` — URL-omdirigeringer
- `ai_audit_logs` — AI-bruk revisjon
- `newsletter_subscribers` — Nyhetsbrev-abonnenter
- `sites` — Multi-site konfig
- `api_keys` — API-nøkler (SHA-256 hashet)
- `webhooks` — Webhook-konfigurasjon
- `webhook_deliveries` — Webhook-leveringslogg
- `dashboard_settings` — Dashboard-innstillinger (JSONB)
- `audience_segments` — Målgruppesegmenter
- `audience_sync_runs` — Sync-kjøringer
- `audience_platform_connections` — Plattformtilkoblinger
- `structured_data` — Schema.org data
- `media_assets` — Mediefiler
- `media_renditions` — Mediaversjoner
- `media_usage` — Mediabruk
- `funnel_events` — Funnel-hendelser
- `conversions` — Konverteringer
- `customer_addresses` — Kundeadresser (hash)
- `ad_campaigns` — Annonsekampanjer
- `ad_creatives` — Annonsekreativer
- `ad_creative_variants` — Kreativvarianter
- `ad_performance_snapshots` — Ytelsessnapshots

---

## G. Nye systemer (lagt til etter mars 2025)

### G.1 Image Pipeline (Pexels + Object Storage)

Automatisk bildesøk og opplasting:
- Søker Pexels basert på artikkeltittel/nøkkelord
- Laster ned, laster opp til GCS Object Storage
- Oppretter `media_asset` post
- Kontekstuell bilder i artikkeltekst via `data-widget="contextual-image"` markup
- Trigger: `POST /api/media/generate-image`
- Krever: `PEXELS_API_KEY`

### G.2 Prediction Engine (TensorFlow.js)

ML-basert konverteringsprediksjon:
- 14-feature neural network (64→32→1, sigmoid)
- K-means visitor clustering (3-8 clusters, auto-optimized)
- Real-time visitor scoring: `POST /api/visitor/score`
- Model persistence til disk, warm-up ved startup
- Feature importance via permutation

### G.3 Hypothesis/Dropout Analyzer

Automatisk dropout-analyse:
- Bygger profil av konverterende brukere
- Klassifiserer avhopp i 6 kategorier
- Sporer behandlingslevering og returmønster
- Hypothesis loop closing ved konvertering
- Per-cluster ytelsesstatistikk

### G.4 Auto-Tuning Engine

Data-drevet pipeline-optimalisering:
- 3 faser: cold_start → learning → optimizing
- Justerer: artikkelengde, kategorifordeling, tone
- Basert på konverteringsdata per kategori og ordlengde
- Logger alle justeringer i `content_tuning_log`

### G.5 AI Memory System (3 lag)

Kontinuerlig AI-forbedring:
- **Lag 1**: Stilguide (permanent, admin-redigerbar)
- **Lag 2**: Episodisk feedback (voksende, fra review-kommentarer)
- **Lag 3**: Performance memory (data-drevet, fra topp-artikler)
- Alle lag injiseres i Claude-prompts

### G.6 Content Autopilot (Dual-Track)

Automatisk innholdsproduksjon:
- **Pillar track**: Round-robin gjennom konfigurerte keywords
- **Research track**: Auto-oppdaging via Claude + DataForSEO
- DB-persistent kjøretilstand
- Stuck-item recovery (30 min timeout)
- Email-notifikasjon for godkjenning

### G.7 Rank Tracking

SERP-posisjonsovervåking:
- Ukentlig DataForSEO SERP API-sjekk
- Lagres i `keyword_rankings` med posisjon, forrige posisjon, volum
- Trendindikator (opp/ned/stabil)
- Manuell "Sjekk nå": `POST /api/keyword-rankings/check-now`

### G.8 Keyword → Revenue Attribution

Søkeord til inntekt-kobling:
- Joine keyword rankings → articles → orders
- Viser posisjon, volum, trafikk, konverteringer, inntekt
- Endpoint: `GET /api/content-analytics/keyword-revenue`

### G.9 Auto Article Refresh

Automatisk oppdatering av svake artikler:
- Ukentlig identifisering (improvement score > 60)
- Claude genererer oppdatert innhold
- Setter status til draft/pending_review
- Sporer refreshedAt/refreshCount

### G.10 Data-Driven Keyword Prioritization

KPI-basert keyword-scoring:
- Scorer keywords etter historisk konverteringsdata
- Deprioriterer keywords allerede i topp 3
- `estimatedValue` på content plan items

### G.11 Content Health Dashboard

6 KPIer med vektet helsecore:
- SEO-score snitt, sterk SEO %, organisk trafikk %
- Konverterende keywords %, AI-søk synlighet %
- Publiserte artikler

### G.12 Facebook Ads Manager (Split-Screen Builder)

Split-screen annonsebygger:
- Venstre: redigerbare skjemaer
- Høyre: AI chat-assistent
- 6 copy frameworks (PAS/AIDA/etc.)
- Automatisk UTM-kode per variant
- Ytelsesmatching via `orders.utmContent`

### G.13 Marketing Experiments System

Full eksperiment-lifecycle:
- Opprettelse → Godkjenning → Aktivering → Daglige resultater → Avslutning
- AI-genererte innsikter (winner/loser/anomaly/opportunity)
- UTM-basert attribusjon
- Knowledge base-kobling

### G.14 AI Marketing Strategist

AI-drevet markedsføringsrådgiver:
- Analyserer ytelsesdata
- Genererer AI-forslag (`ai_strategy_proposals`)
- Godkjenningsflyt: foreslått → godkjent/avvist → implementert
- Knowledge base-bygging fra eksperimentresultater

### G.15 Kaptein AI Assistant

Proaktiv AI-assistent for admin:
- Kontekstbasert (bruker sanntidsdata fra dashboard)
- Påminnelser og oppfølging
- Daglige oppsummeringer
- Verktøybruk (kan utføre handlinger)

### G.16 WooCommerce Subscription Sync

Abonnementsynkronisering:
- Daglig sync kl 04:00 UTC
- Oppdaterer `subscriptions` og `customers` tabeller
- Webhook-handler for subscription.updated/created
- Stats: aktive/kansellerte, churn rate, snitt varighet

### G.17 Audience Segment Builder v2

Avansert segmentbygger:
- 5 feltgrupper (Order, Subscription, Customer, Behavior, AI/ML)
- Smart JOINs (lazy loading av tabeller)
- Lookalike-støtte (1-10% expansion)
- Value-based export (CLV for Meta/Google)
- 8 smarte segmentmaler

### G.18 Exit Intent Chat

AI-drevet exit-intent dialog:
- Trigger ved exit intent
- Claude-drevet samtale
- Kategoriserer dropout-årsak
- Sporer konverteringsutfall

---

## H. Beregnede felt og formler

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

### Fraud Score

Threshold: 31 poeng. Scoring:
- Blokkert kunde: +100
- Kjent svindeltelefon (høy/kritisk): +50
- Flagget e-post: +20
- Flagget IP: +25
- 3+ ordrer siste 24t: +30
- 2 ordrer siste 24t: +15
- Aktiv abonnent 30d: +20 / 60d: +15 / 90d: +10
- Samme adresse, annet navn: +40
- Gjentatte kanselleringer: +35
- VPN mistenkt: +15

---

## I. Multi-produkt

Matrix håndterer data fra flere produktsider ved å:

1. Bruke `productSlug` som skillenøkkel i eksperimenter og produktøkonomi
2. Bruke `sites`-tabellen for å registrere hver produktside
3. Ha separate API-nøkler per produktside
4. Motta webhooks med site-identifikator

---

## J. Sikkerhet

- **API-nøkler**: SHA-256 hashet, kun prefix lagret lesbart
- **Rate limiting**: 100 requests/minutt per API-nøkkel
- **HMAC-signerte webhooks**: SHA-256 signatur i `X-Webhook-Signature`
- **Permission-basert tilgang**: Granulære tillatelser per nøkkel
- **Nøkkelutløp**: Valgfri utløpsdato per API-nøkkel
- **Hemmeligheter maskert**: Secrets returneres aldri i klartekst via API
- **Session-basert admin-auth**: bcrypt (cost 12), secure cookies, session regeneration
- **Magic links**: crypto.randomBytes(32), SHA-256, 72t utløp, engangsbruk
- **Admin tracking exclusion**: Dobbeltlag (klient + server) forhindrer admin-datapolluting
- **CSP headers**: Streng Content-Security-Policy
- **PII hashing**: All Facebook/Google data SHA-256 hashet
