# 13 — Behavioral Fraud- og Pattern-motor (portabel)

Arkitektur- og research-rapport for matrixCORE, Invoyo og andre eiendommer.
Sist oppdatert: 29. april 2026.
Status: forslag — ingen kode skrevet i denne tasken.

---

## 0. Sammendrag (TL;DR)

matrixCORE har allerede et solid grunnfundament: regelbasert fraud-engine (`server/fraud-engine.ts:30` med `FRAUD_THRESHOLD = 31` og 14+ signaler), identitetsgraf med vektede mutasjons-signaler (`server/services/identity-graph.ts:28`), tracking-firewall i tre bånd 0–60 / 61–90 / 91+ (`server/services/tracking-dispatcher.ts:218`), checkout-pipeline (`server/services/checkout-pipeline.ts:38–39`), TF.js konverteringsmodell (`server/prediction-engine.ts:248`), RFM-segmentering, dropout-analyzer og frontend-tracking (sessions/page_views/touchpoints/visitor_profiles).

Det vi mangler — og som denne rapporten arkitekterer — er:

1. Et **dedikert behavioral feature store** som binder sesjons-atferd, fingerprint, identitetsgraf og ordre-historikk til én profil per visitor/customer.
2. En **lærende komponent** (regel + supervised + unsupervised) som overgår den statiske vekttabellen og kan oppdage nye mønstre.
3. **Signatur-format** for delbare "gjenkjennelsestegn" som matrixCORE eksporterer til Invoyo og andre checkouts uten å lekke PII.
4. **Ekstern sjekk-API** (`POST /v1/check`, `POST /v1/feedback`, `GET /v1/signature/:id`) som tar inn et minimalistisk signal-bundle og returnerer `risk_band` + `should_hold` + `signature_matches`.
5. **Lærings-loop** der admin-merking, refusjoner og chargebacks tilbakefører ground truth, både fra matrixCORE og fra eksterne tenants.
6. **Tenant-aware datalag** (`tenant_registry`, `tenant_id` på alle nye tabeller) slik at samme motor kjører multi-property fra dag én.

Rapporten leverer 15 seksjoner — én per krav i task-brevet — og avsluttes med 5 konkrete oppfølgings-tasks som kan opprettes nesten ordrett.

---

## 1. Nåtilstand-kartlegging

### 1.1 Datamodell — det vi har i dag

| Tabell | Fil | Hva den lagrer | Relevans |
|---|---|---|---|
| `sessions` | `shared/schema/core.ts:164` | visitorId, UTM, referrer, landing, device, browser, country, firstSeen/lastSeen | Inntak — basis-sesjon |
| `page_views` | `shared/schema/core.ts:195` | sessionId, url, title, duration, trafficType | Inntak — sidesyn med varighet |
| `funnel_events` | `shared/schema/core.ts:297` | step, page, UTM | Step-progresjon i checkout |
| `touchpoints` | `shared/schema/core.ts:371` | scrollDepthMax/Avg, timeOnPageMs, ctaClicks | Adferd per side |
| `conversions` | `shared/schema/core.ts:220` | orderId, value, UTM, landing | Outcome |
| `visitor_profiles` | `shared/schema/orders.ts:553` | screen/viewport, gpu, plugins, IP-geo, vpnSuspected, ua-parse | Enhet-fingeravtrykk |
| `orders` | `shared/schema/orders.ts:310` | identitet, fraudScore, fraudFlags, identityMutationFlags, trackingGateStatus, verificationStatus | Ordre + score-felt |
| `order_fingerprints` | `shared/schema/checkout.ts:313` | canvasHash, audioHash, webglVendor, submitTimeMs, honeypotFilled, dnt | Bevisbyrde per ordre |
| `checkout_attempts` | `shared/schema/checkout.ts:283` | attemptKind, IP, phone, outcome | Rate-limit / honeypot-logg |
| `identity_nodes` | `shared/schema/checkout.ts:89` | kind ∈ {phone,email,address,name}, normalizedValue, isFlagged | Identitetsgraf-noder |
| `identity_edges` | `shared/schema/checkout.ts:118` | nodeAId, nodeBId, orderId, customerId | Identitetsgraf-kanter |
| `identity_mutation_log` | `shared/schema/checkout.ts:145` | mutationKind, weight | Score-historikk per mutasjon |
| `phone_blacklist` | `shared/schema/checkout.ts:422` | phone, source, reason, isActive | Manuell + auto-utvidet liste |
| `pending_tracking_queue` | `shared/schema/checkout.ts:367` | eventKind, payload, status, originalEventTime | Tracking-firewall holdingkø |
| `discarded_tracking_log` | `shared/schema/checkout.ts:398` | reason, rejectedBy | Audit av forkastede events |
| `fraud_profiles` | `shared/schema/orders.ts:501` | risk_type, severity, ip/email/phone/addressHash | Eldre fraud-flagg-tabell |
| `customers` | `shared/schema/orders.ts:6` | clv, isBlocked, repeat-purchase | Kundens normal-tilstand |
| `abandoned_carts` | `shared/schema/orders.ts:612` | recoveryToken, recovered/At | Dropout-tilstand |

### 1.2 Services — det vi har i dag

| Komponent | Fil | Funksjon |
|---|---|---|
| Fraud-engine (regelbasert) | `server/fraud-engine.ts:83` (`runFraudCheck`) | 14+ signaler, score 0–100+, terskel 31, address-hash, normalisert telefon/e-post |
| Identity graph | `server/services/identity-graph.ts:28` (`MUTATION_WEIGHTS`) | 10 vektede mutasjons-typer (15–100 poeng), node/edge-skriv |
| Checkout-pipeline | `server/services/checkout-pipeline.ts:38–39` (`FINAL_BLOCK_SCORE = 91`, `REVIEW_BAND_MIN = 61`) | 14-trinns sekvens fra honeypot → ordre + tracking-gate |
| Tracking-firewall | `server/services/tracking-dispatcher.ts:218` (`gateStatusForScore`) | Bånd-mapping → `approved` / `pending_review` / `rejected` |
| Customer intelligence | `server/customer-intelligence.ts` | RFM-aggregat, segment-tildeling |
| RFM-engine | `server/rfm-engine.ts` | Recency/Frequency/Monetary-bucketing |
| Dropout-analyzer | `server/dropout-analyzer.ts` | Hypotese-klassifisering av forlatte sesjoner |
| Prediction engine | `server/prediction-engine.ts:248` (`trainConversionModel`), `:174` (`discoverVisitorClusters`) | TF.js dense net (14 features → sigmoid) + ml-kmeans |
| Tracking-routes | `server/routes/tracking.ts` | Inntak av sessions/page_views/funnel/touchpoints/visitor_profiles |
| Frontend tracking | `client/src/hooks/useAnalytics.ts`, `client/src/hooks/useEnhancedTracking.ts`, `client/src/lib/visitor.ts`, `client/src/lib/fbTracking.ts` | visitorId-utstedelse, page-track, CTA, exit-intent, fingerprint-innsamling |

### 1.3 Scheduler-jobber

`server/scheduler/ecommerce-jobs.ts`:
- `processDropoutAnalysis` (kl. 01 UTC+1, `:35`) — `batchAnalyzeDropouts` + `recomputeHypothesisPerformance`.
- `processModelRetraining` (søndag kl. 03, `:306`) — `trainConversionModel` + `discoverVisitorClusters`.
- `processExpiredCheckouts`, `processAbandonedCartsJob`, `processConversionRetry` — drift-rensing.

### 1.4 Eksisterende fraud-design-doc

`docs/architecture/fraud-detection-behavior-research.md` — research-notat (333 linjer) som dekker industriens signal-taksonomi, lag A/B/C-modellen, scoring-bånd, og en tidlig roadmap. Denne rapporten bygger videre på det notatet.

`docs/architecture/07-fraud-and-identity.md` (73 linjer) og `docs/architecture/08-fraud-cross-front.md` (48 linjer) beskriver dagens identitetsgraf og cross-front-håndtering.

`docs/architecture/08-tracking-firewall.md` (86 linjer) er kontrakten for hva tracking-firewall lover utad.

### 1.5 Vi har / vi mangler

**Vi har** (sterke):
- Inntak av sesjon, sidesyn, funnel, touchpoints, fingerprint, visitor-profil.
- Regelbasert score med klare bånd (0–60/61–90/91+) og hold-mekanikk på tracking-events.
- Identitetsgraf med normalisering, mutasjons-vekter og blacklist.
- TF-modell som trener på historiske visitor-features (men kun for konverterings-prediksjon, ikke fraud).
- Manuell admin-merking (`fraudReviewed` på `orders`).

**Vi mangler** (løses i denne motoren):
- Adferdssignaler **i checkout-skjemaet**: paste vs. tasting, dwell/flight-time, mus/touch-rytme, felt-fokus-rekkefølge, korrigeringer. Vi måler bare `submitTimeMs` (`order_fingerprints.submitTimeMs`).
- Et **behavioral feature store** som persisterer per-sesjon adferdsmetrikker (kun råe events lagres i dag).
- En **profil per visitor/customer** som binder atferd + identitet + ordre-historikk + label.
- En **supervised fraud-modell** trent på chargeback/refund-ground truth (eksisterende TF-modell scorer kun konvertering).
- En **unsupervised anomaly-komponent** som fanger nye mønstre uten labels.
- En **delbar signatur-format** (hash-bundle av gjenkjennelsestegn) som kan eksporteres til andre eiendommer.
- En **multi-tenant arkitektur**: alle tabeller er i dag implisitt single-tenant. `tenant_id` mangler.
- En **ekstern sjekk-API** med per-tenant API-nøkkel og rate-limit.
- En **callback-protokoll** som lar Invoyo og andre tenants melde utfall (purchase/refund) tilbake til motoren.
- **Cross-property stitching** — vi stitcher i dag innenfor matrixCORE (samme `visitor_id`), men ikke på tvers av eiendommer.
- **Drift-overvåkning**: ingen alerts hvis score-distribusjonen skifter eller en feature dør.

---

## 2. Industri-research

### 2.1 Stripe Radar
- Bygd på en stor delt graf av enheter, kort, kunder og adresser på tvers av Stripes hele kundebase. Hver Stripe-merchant nyter av signaler fra alle andre merchants — uten at PII deles.
- Radar bruker en **gradient-boosted classifier** trent på historiske chargebacks/disputes som ground truth.
- Eksponerer `risk_score` (0–100) og `risk_level` (`normal`, `elevated`, `highest`) til merchant via API.
- Egen "Radar for Fraud Teams" lar merchants legge til **rules** (regelbasert lag) på toppen av modellen.
- Feedback-loop: merchant kan markere transaksjoner som `fraudulent` eller `not_fraudulent`, det blir treningsdata.
- Kilder: [stripe.com/radar](https://stripe.com/radar), Stripe-blogg "How we built Radar".

### 2.2 Sift (Sift Science)
- Bredere "Digital Trust & Safety"-plattform — fraud, abuse, account takeover.
- Bruker en hybrid-modell: regelbasert + supervised ML (deep learning) + entity-graf.
- Produkter eksponerer `Sift Score` (0–100) per bruker per event.
- Sterk på **device fingerprinting** og **velocity**: samme enhet brukt på flere kontoer, samme adresse til flere navn.
- Multi-tenant: kunder bidrar med signaler til en delt graf, men ser bare egne data.
- Feedback via "Decisions API" (`accept`, `block`, `flag for review`).
- Kilder: [sift.com](https://sift.com), Sift Engineering Blog.

### 2.3 Forter
- Spesialisert på e-handel pre-auth fraud. Garanterer chargebacks (forsikring-modell).
- Kjernen er **identity intelligence**: graf av personer, betalingsmidler, leveringsadresser.
- Modell bytte fra regelbasert til ML rundt 2018, nå hovedsakelig supervised med konstant retrening.
- Ingen offentlig score eksponert — Forter returnerer `approve` / `decline` med en grunngivelse.
- Cross-merchant signal-deling: hvis en bruker var fraud hos en Forter-kunde, flagges hen hos andre.
- Kilder: [forter.com](https://forter.com).

### 2.4 Riskified
- Veldig likt Forter — chargeback-garanti, supervised ML, cross-merchant graf.
- Sterkt på **adresse-validering** (USPS/internasjonal) og **enhet-konsistens**.
- API: `POST /api/v3/checkout/create` returnerer `status: approved|declined` + reason-koder.

### 2.5 Adyen RevenueProtect
- Innebygd i Adyens betalingsplattform, bruker hele Adyens transaksjonsvolum som treningsdata.
- Hybrid: regelbygger + ML-score (deres "RevenueAccelerate"-modell).
- Eksponerer `riskScore` per transaksjon og lar merchant sette regler.

### 2.6 SEON
- Tyngre på **digital footprint enrichment**: e-postens alder, tilknyttede sosiale kontoer, telefon-operatør, IP-anrikning.
- Modell: regelbasert + en ML-komponent ("AI Threshold") som lærer per-merchant.
- API: `POST /SeonRestService/fraud-api/v2.0` returnerer score + 50+ enrichment-felter.
- Multi-tenant ved at hver merchant har egen treningsmodell, ikke delt graf.

### 2.7 Industri-konsensus

| Tema | Konsensus |
|---|---|
| Modell-arkitektur | **Hybrid** — regler for harde block + supervised ML for gråsone + (av og til) unsupervised for nye mønstre. |
| Mest prediktive signaler | **Velocity** (samme enhet/IP/adresse på kort tid), **device-fingerprint reuse**, **e-post alder/historikk**, **tasting/paste-mønster**, **identitets-mutasjoner** på tvers av ordre. |
| Feedback-loop | Manuell merking + automatisk fra refunds/chargebacks; 6–12 mnd vindu; månedlig retrening. |
| Drift-overvåkning | Score-distribusjon, recall på senere-bekreftet fraud, andel `pending_review` per dag. |
| Multi-tenant | To skoler: (a) **delt graf** (Stripe, Sift, Forter, Riskified) — sterkere signaler, krever PII-hashing og strenge avtaler; (b) **per-tenant modell** (SEON) — enklere personvern, svakere på new-merchant cold-start. |
| Signatur-deling | Hashes (sha256 av normaliserte verdier) deles, råverdier holdes hos eier. |

**Vår plan:** Vi velger hybrid-modell + delt-graf-prinsipp for matrixCORE-eide eiendommer (matrixCORE + Invoyo) og per-tenant-modell for eksterne kunder, med tydelig samtykke-grense.

---

## 3. Portabilitets-prinsipper

### 3.1 To lag, klart skille

```
+--------------------------------------------------+
|                MatrixCORE / Invoyo / X           |
|  (adapter — kjenner skjema, kjører som modul)    |
+--------------------------------------------------+
                       ⇅ stabile event-kontrakter (JSON)
+--------------------------------------------------+
|        Behavioral Engine Core (motor-kjernen)    |
|  - signal ingest                                 |
|  - feature store                                 |
|  - scoring (regler + ML)                         |
|  - signature ledger                              |
|  - feedback loop                                 |
|                                                  |
|  Vet INGENTING om matrixCORE-spesifikke tabeller |
+--------------------------------------------------+
```

Motor-kjernen jobber kun mot egne tabeller (alle prefiksert `behav_`) og en stabil `tenant_id`. Adapteren oversetter mellom matrixCORE-skjema og motor-kontraktene.

### 3.2 Stabile event-kontrakter

Tre event-typer inn i motoren — alle **versjonerte** (`schema_version: "1.0"`) og **tenant-merket**:

```jsonc
// behavior.event.v1
{
  "tenant_id": "matrixcore",
  "visitor_id": "rt_v_abc123",
  "session_id": "sess_xyz",
  "event_kind": "field_typing" | "field_paste" | "mouse_move" |
                "scroll" | "page_view" | "form_focus" | "form_blur" |
                "submit_attempt",
  "occurred_at": "2026-04-29T10:00:00Z",
  "context": { "page": "/checkout", "field": "email", "..." },
  "metrics": { "dwell_ms": 120, "flight_ms": 80, "..." }
}
```

```jsonc
// identity.snapshot.v1
{
  "tenant_id": "matrixcore",
  "visitor_id": "rt_v_abc123",
  "snapshot_at": "2026-04-29T10:01:00Z",
  "fingerprint": { "canvas_hash": "...", "audio_hash": "...", ... },
  "ip": "1.2.3.4",
  "ua": "Mozilla/...",
  "contact_hashes": {
    "email_sha256": "...",
    "phone_sha256": "...",
    "address_sha256": "..."
  }
}
```

```jsonc
// outcome.feedback.v1
{
  "tenant_id": "matrixcore",
  "reference_id": "ord_123",          // ordre-ID hos tenant
  "label": "confirmed_fraud" | "confirmed_safe" |
           "refunded" | "chargeback" | "cancelled",
  "labeled_at": "2026-05-15T14:00:00Z",
  "labeled_by": "admin:bjorn" | "auto:chargeback_webhook"
}
```

### 3.3 Versjonerte API-er

Alle eksterne endepunkter under `/v1/` (`POST /v1/check`, `POST /v1/feedback`, `GET /v1/signature/:id`). Brytende endringer går til `/v2/`. Ikke-brytende endringer (nye valgfrie felter) går i samme versjon med `schema_version`-bump i payload.

### 3.4 Fra modul til tjeneste uten omskriving

I dag: motoren kjøres som intern modul i matrixCORE-prosessen. Adapteren importerer `behaviorEngine.check(input)` direkte.

I morgen (når Invoyo er klar): motoren eksponeres som HTTP-tjeneste. Samme `check()`-funksjon — men adapteren går via `fetch('https://engine.matrixcore.no/v1/check', ...)`. Ingen kodeendring i kjernen — kun deploy-config.

### 3.5 Tenant-id på all data

Alle nye tabeller får `tenant_id` som første kolonne, med composite-index `(tenant_id, ...)`. Eksisterende tabeller utvides via migrasjon — i første runde defaultes alt til `'matrixcore'`. Se §5 for detaljer.

---

## 4. Arkitektur-design — fem lag

```
                ┌─────────────────────────────────┐
                │  Lag 5: Ekstern sjekk-API       │
                │  POST /v1/check                  │
                │  POST /v1/feedback               │
                │  GET  /v1/signature/:id          │
                └────────────┬────────────────────┘
                             │
┌────────────────────────────┴───────────────────────────────┐
│  Lag 4: Admin-innsikt + lærings-loop                       │
│  - merke-UI, signatur-utforsker, drift-dashboard           │
│  - retrenings-scheduler, pattern-promotion                 │
└────────────────────────────┬───────────────────────────────┘
                             │
┌────────────────────────────┴───────────────────────────────┐
│  Lag 3: Pattern discovery + scoring                        │
│  - regel-evaluator (utvider eksisterende fraud-engine)     │
│  - supervised classifier (XGBoost)                         │
│  - unsupervised anomaly (isolation forest)                 │
│  - signatur-matcher                                        │
└────────────────────────────┬───────────────────────────────┘
                             │
┌────────────────────────────┴───────────────────────────────┐
│  Lag 2: Behavioral profile / feature store                 │
│  - behavioral_session_metrics (per sesjon)                 │
│  - behavioral_profiles (per visitor/customer)              │
│  - behavioral_signatures (gjenkjennelsestegn)              │
└────────────────────────────┬───────────────────────────────┘
                             │
┌────────────────────────────┴───────────────────────────────┐
│  Lag 1: Sporings-berikning + signal-inntak                 │
│  - utvidet JS-SDK (paste/dwell/flight/mouse-rytme)         │
│  - eksisterende sessions/page_views/touchpoints (gjenbruk) │
│  - ny signal_event_buffer (rå-events før aggregering)      │
└────────────────────────────────────────────────────────────┘
```

### 4.1 Lag 1 — Sporings-berikning og signal-inntak

**Gjenbruk:** `sessions`, `page_views`, `funnel_events`, `touchpoints`, `visitor_profiles`, `order_fingerprints`, `client/src/hooks/useAnalytics.ts`, `server/routes/tracking.ts`.

**Nytt:**
- `signal_event_buffer`-tabell (per-event ring-buffer, kun siste 7 dager).
- Utvidelse av JS-SDK med `behaviorTracker`-modul (`client/src/lib/behaviorTracker.ts`) som samler dwell/flight/paste/mouse uten å sende per-keystroke (sampling/aggregering på klient før POST).
- Nytt endepunkt `POST /api/tracking/behavior` med batch-payload (rate-limit 1 req/sek/visitor).

**Avveining:** Vi kan **enten** sende rå-events (kraftig analyse, mer båndbredde) **eller** aggregere på klient (`average_dwell_ms`, `paste_count`, `correction_count`). Vi velger **aggregering på klient med 1 batch ved page-blur eller form-submit**, og rå-events kun for høy-risiko felter (kortnummer, kontaktinfo).

### 4.2 Lag 2 — Behavioral profile / feature store

**Tre nivåer:**
1. `behavioral_session_metrics` — én rad per sesjon, oppdateres ved batch-inntak.
2. `behavioral_profiles` — én rad per (`tenant_id`, `visitor_id`), aggregert over tid.
3. `behavioral_signatures` — gjenkjennelsestegn (signatur-bundle); flere per profil mulig.

**Datapipeline:**
- Hver `signal_event_buffer`-batch tilfører delta til `behavioral_session_metrics` (online).
- Når sesjon avsluttes (timeout 30 min eller eksplisitt `submit_attempt`), aggregeres til `behavioral_profiles`.
- Når en signatur-kandidat oppdages (se §10), opprettes/oppdateres rad i `behavioral_signatures`.

### 4.3 Lag 3 — Pattern discovery + scoring

Tre parallelle scorere kombineres til én `composite_score`:

```
composite = w_rules * rule_score
          + w_supervised * model_score
          + w_anomaly * anomaly_score
          + w_signature * signature_match_score
```

Vekter (`w_*`) tunes per tenant og lagres i `tenant_registry.scoring_weights`. Defaults: 0.40 / 0.35 / 0.10 / 0.15.

**Regel-laget** utvider eksisterende `runFraudCheck` (`server/fraud-engine.ts:83`) til å lese behavioral-features fra profile.

**Supervised laget** (XGBoost) trener månedlig på alle merkede ordre med `composite_label ∈ {fraud, safe}`. Output: sannsynlighet 0–1, skaleres til 0–100.

**Unsupervised laget** (isolation forest) trener ukentlig på trygge ordre kun. Score = avstand fra trygg-fordelingen.

**Signatur-matcher** slår opp visitorens fingerprint + adferd mot `behavioral_signatures` for tenanten + delte (cross-tenant) signaturer. Treff gir vektet score.

### 4.4 Lag 4 — Admin-innsikt og lærings-loop

**Dashboards (utvidelse av eksisterende admin):**
- `/admin/fraud/profiles` — søkbar liste av profiler med score-breakdown.
- `/admin/fraud/signatures` — utforsker av aktive signaturer + treff-statistikk.
- `/admin/fraud/drift` — score-distribusjons-graf siste 90 dager + recall mot senere chargebacks.
- `/admin/fraud/labels` — kø av ordre som trenger merking.

**Scheduler-jobber (utvidelse av `server/scheduler/ecommerce-jobs.ts`):**
- `processBehavioralSessionAggregation` (hver 5. min) — batch-aggregering av `signal_event_buffer` → `behavioral_session_metrics`.
- `processBehavioralProfileRebuild` (hver natt) — re-aggreger profiler.
- `processFraudModelRetraining` (månedlig, første søndag i måneden) — XGBoost-trening.
- `processAnomalyModelRetraining` (ukentlig) — isolation forest-trening.
- `processSignaturePromotion` (daglig) — kandidat-signaturer som har holdt seg 14 dager med ≥80 % presisjon promoveres til `active`.
- `processDriftAlerts` (hver time) — varsle hvis score-distribusjon skifter > 2σ.

### 4.5 Lag 5 — Ekstern sjekk-API for Invoyo og andre

Tre endepunkter (full spec i §11). Auth via `X-Engine-Tenant-Id` + `X-Engine-Api-Key` (sha256-prefix-hash i DB). Rate-limit per tenant. SLA: p95 < 200 ms for `POST /v1/check`.

---

## 5. Datamodell-tillegg

Skrives i samme stil som `shared/schema/checkout.ts`. **Implementeres ikke** i denne tasken — kun spesifisert.

### 5.1 Nye tabeller (alle med `tenant_id`)

```ts
// shared/schema/behavioral.ts (ny fil)

export const tenantRegistry = pgTable("tenant_registry", {
  id: varchar("id").primaryKey(), // f.eks. "matrixcore", "invoyo", "demo_partner"
  displayName: text("display_name").notNull(),
  apiKeyHash: text("api_key_hash").notNull(), // sha256 av API-nøkkel
  scoringWeights: jsonb("scoring_weights").default(sql`'{}'::jsonb`),
  shareSignaturesIn: boolean("share_signatures_in").default(true),
  shareSignaturesOut: boolean("share_signatures_out").default(true),
  rateLimitPerMin: integer("rate_limit_per_min").default(120),
  retentionDays: integer("retention_days").default(180),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
```

```ts
export const signalEventBuffer = pgTable("signal_event_buffer", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  visitorId: text("visitor_id").notNull(),
  sessionId: varchar("session_id"),
  eventKind: text("event_kind").notNull(),
  context: jsonb("context").default(sql`'{}'::jsonb`),
  metrics: jsonb("metrics").default(sql`'{}'::jsonb`),
  occurredAt: timestamp("occurred_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("signal_event_buffer_tenant_visitor_idx").on(table.tenantId, table.visitorId),
  index("signal_event_buffer_session_idx").on(table.sessionId),
  index("signal_event_buffer_kind_idx").on(table.eventKind),
  index("signal_event_buffer_occurred_idx").on(table.occurredAt),
]);
// Partisjoneres etter dato; rader > 7 dager slettes av cron.
```

```ts
export const behavioralSessionMetrics = pgTable("behavioral_session_metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  sessionId: varchar("session_id").notNull(),
  visitorId: text("visitor_id").notNull(),
  // Hastighet
  totalDurationMs: integer("total_duration_ms"),
  pageViewCount: integer("page_view_count"),
  productPageCount: integer("product_page_count"),
  timeToCheckoutMs: integer("time_to_checkout_ms"),
  // Adferd
  avgDwellTimeMs: integer("avg_dwell_time_ms"),       // tastetrykk hold-tid
  avgFlightTimeMs: integer("avg_flight_time_ms"),     // mellom-tast-tid
  pasteEventCount: integer("paste_event_count"),
  fieldCorrectionCount: integer("field_correction_count"),
  scrollEventCount: integer("scroll_event_count"),
  scrollDepthMaxPct: integer("scroll_depth_max_pct"),
  mouseMovePoints: integer("mouse_move_points"),
  mouseLinearityScore: integer("mouse_linearity_score"), // 0–100, høy = bot-aktig
  // Form
  formFocusOrderHash: text("form_focus_order_hash"), // sha256 av rekkefølge
  formAbandonCount: integer("form_abandon_count"),
  honeypotFilled: boolean("honeypot_filled").default(false),
  submitTimeMs: integer("submit_time_ms"),
  // Botness
  webdriverDetected: boolean("webdriver_detected").default(false),
  headlessSignals: text("headless_signals").array().default(sql`'{}'::text[]`),
  // Outcome
  resultedInOrderId: varchar("resulted_in_order_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("behav_session_metrics_tenant_session_uq").on(table.tenantId, table.sessionId),
  index("behav_session_metrics_visitor_idx").on(table.tenantId, table.visitorId),
]);
```

```ts
export const behavioralProfiles = pgTable("behavioral_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  visitorId: text("visitor_id").notNull(),
  customerId: varchar("customer_id"),                // null hvis ikke identifisert
  firstSeenAt: timestamp("first_seen_at").notNull(),
  lastSeenAt: timestamp("last_seen_at").notNull(),
  sessionCount: integer("session_count").default(0),
  orderCount: integer("order_count").default(0),
  // Aggregerte adferdstrekk (median/snitt på tvers av sesjoner)
  medianDwellMs: integer("median_dwell_ms"),
  medianFlightMs: integer("median_flight_ms"),
  pasteRatio: integer("paste_ratio"),                // 0–100 %
  correctionRatio: integer("correction_ratio"),
  mouseLinearityMedian: integer("mouse_linearity_median"),
  preferredFingerprintIds: text("preferred_fingerprint_ids").array().default(sql`'{}'::text[]`),
  preferredIps: text("preferred_ips").array().default(sql`'{}'::text[]`),
  // Score-snapshot
  lastCompositeScore: integer("last_composite_score"),
  lastScoreAt: timestamp("last_score_at"),
  // Identitet (kobling til eksisterende identity-graf)
  identityNodeIds: text("identity_node_ids").array().default(sql`'{}'::text[]`),
  // Etiketter
  manualLabel: text("manual_label"),                 // 'confirmed_fraud' | 'trusted' | null
  labelSource: text("label_source"),                 // 'admin' | 'auto_chargeback' | etc.
  labeledAt: timestamp("labeled_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("behav_profiles_tenant_visitor_uq").on(table.tenantId, table.visitorId),
  index("behav_profiles_customer_idx").on(table.tenantId, table.customerId),
  index("behav_profiles_label_idx").on(table.manualLabel),
]);
```

```ts
export const behavioralSignatures = pgTable("behavioral_signatures", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),         // 'shared' for cross-tenant
  signatureHash: text("signature_hash").notNull(),  // sha256 av canonical bundle
  schemaVersion: text("schema_version").default("1.0").notNull(),
  // Bundle-felter (se §10 for full spec)
  fingerprintHashes: text("fingerprint_hashes").array().default(sql`'{}'::text[]`),
  ipPrefixes: text("ip_prefixes").array().default(sql`'{}'::text[]`), // /24 maskert
  contactHashes: text("contact_hashes").array().default(sql`'{}'::text[]`), // sha256
  behaviorBucket: jsonb("behavior_bucket").default(sql`'{}'::jsonb`),
  // Status
  status: text("status").default("candidate").notNull(), // 'candidate' | 'active' | 'retired'
  observationCount: integer("observation_count").default(0),
  fraudHitCount: integer("fraud_hit_count").default(0),
  precision: integer("precision"),                   // 0–100, oppdateres av promotion-job
  promotedAt: timestamp("promoted_at"),
  retiredAt: timestamp("retired_at"),
  // Sharing
  isShareable: boolean("is_shareable").default(false),
  sharedAt: timestamp("shared_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("behav_signatures_tenant_hash_uq").on(table.tenantId, table.signatureHash),
  index("behav_signatures_status_idx").on(table.status),
  index("behav_signatures_shareable_idx").on(table.isShareable),
]);
```

```ts
export const patternDefinitions = pgTable("pattern_definitions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),         // 'shared' tillatt
  patternKey: text("pattern_key").notNull(),        // 'card_testing_v1', 'address_farm_v1', ...
  description: text("description").notNull(),
  ruleDsl: jsonb("rule_dsl").notNull(),             // se §4.3 for DSL
  weight: integer("weight").notNull(),
  isActive: boolean("is_active").default(true),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("pattern_def_tenant_key_uq").on(table.tenantId, table.patternKey),
]);
```

```ts
export const analystLabels = pgTable("analyst_labels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  referenceKind: text("reference_kind").notNull(), // 'order' | 'profile' | 'signature'
  referenceId: varchar("reference_id").notNull(),
  label: text("label").notNull(),                  // 'confirmed_fraud' | 'confirmed_safe' | ...
  reason: text("reason"),
  labeledBy: text("labeled_by").notNull(),
  labeledAt: timestamp("labeled_at").defaultNow().notNull(),
}, (table) => [
  index("analyst_labels_tenant_ref_idx").on(table.tenantId, table.referenceKind, table.referenceId),
  index("analyst_labels_label_idx").on(table.label),
]);
```

```ts
export const modelRuns = pgTable("model_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),         // 'shared' for cross-tenant modeller
  modelKind: text("model_kind").notNull(),          // 'xgboost_fraud' | 'isolation_forest_anomaly'
  version: integer("version").notNull(),
  trainedOnFrom: timestamp("trained_on_from"),
  trainedOnTo: timestamp("trained_on_to"),
  rowCount: integer("row_count"),
  positiveCount: integer("positive_count"),         // antall fraud-eksempler
  metrics: jsonb("metrics").default(sql`'{}'::jsonb`), // precision/recall/auc per terskel
  artifactPath: text("artifact_path"),              // f.eks. /tmp/models/xgb_v17.json
  status: text("status").default("training"),       // 'training' | 'active' | 'rolled_back'
  promotedAt: timestamp("promoted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("model_runs_tenant_kind_version_uq").on(table.tenantId, table.modelKind, table.version),
  index("model_runs_status_idx").on(table.status),
]);
```

```ts
export const signatureLookups = pgTable("signature_lookups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),         // tenanten som spurte
  signatureId: varchar("signature_id").notNull(),
  matchKind: text("match_kind").notNull(),          // 'exact_hash' | 'fuzzy_fingerprint' | 'ip_overlap'
  matchScore: integer("match_score"),               // 0–100 hvor sterkt treff
  visitorId: text("visitor_id"),
  resultedInRiskBand: text("resulted_in_risk_band"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("signature_lookups_tenant_idx").on(table.tenantId),
  index("signature_lookups_signature_idx").on(table.signatureId),
  index("signature_lookups_created_idx").on(table.createdAt),
]);
```

### 5.2 Eksisterende tabeller som må utvides

| Tabell | Tillegg | Begrunnelse |
|---|---|---|
| `orders` (`shared/schema/orders.ts:310`) | `tenantId varchar` (default `'matrixcore'`), `compositeFraudScore integer`, `signatureMatchIds varchar[]` | Multi-tenant + score-eksponering |
| `identity_nodes` (`shared/schema/checkout.ts:89`) | `tenantId varchar` | Multi-tenant identitetsgraf |
| `identity_edges` (`shared/schema/checkout.ts:118`) | `tenantId varchar` | Samme |
| `identity_mutation_log` (`shared/schema/checkout.ts:145`) | `tenantId varchar` | Samme |
| `phone_blacklist` (`shared/schema/checkout.ts:422`) | `tenantId varchar` | Per-tenant + delt liste |
| `fraud_profiles` (`shared/schema/orders.ts:501`) | `tenantId varchar` | Migrasjon-vei (planlegges utfaset til fordel for `behavioral_profiles`) |
| `sessions` (`shared/schema/core.ts:164`) | `tenantId varchar` | Inntak-tagging |
| `visitor_profiles` (`shared/schema/orders.ts:553`) | `tenantId varchar` | Samme |
| `order_fingerprints` (`shared/schema/checkout.ts:313`) | `tenantId varchar` | Samme |

Migrasjons-strategi: legg til kolonne nullable, backfill `'matrixcore'`, sett NOT NULL, bygg composite-index `(tenant_id, ...)`.

---

## 6. Sporings-tillegg (frontend)

### 6.1 Nye signaler vi vil samle

| Signal | Hvordan måle | Bot-/svindel-relevans |
|---|---|---|
| **dwell_time** (per tast) | `keydown` → `keyup` Δt | Robotisk presisjon (alle 50 ms) = kritisk flagg |
| **flight_time** (mellom taster) | `keyup_n` → `keydown_{n+1}` Δt | For konsistente intervaller = bot |
| **paste_count per felt** | `paste`-event-listener | Hele identiteten via clipboard = høy risiko |
| **field_correction_count** | `Backspace`/`Delete` i felt | Mennesker korrigerer; bots gjør ikke |
| **field_focus_order_hash** | sha256 av `focus`-rekkefølgen | Avvik fra DOM-rekkefølge = mistenkelig |
| **mouse_linearity** | varians i Δx/Δy | Perfekt rette linjer = bot |
| **scroll_burst_count** | scrollDelta > 1000px på <100ms | Page Down-spam = bot |
| **time_to_first_interaction** | page-load → første event | < 200 ms = bot |
| **idle_period_ms (max)** | tid mellom siste og første event | Veldig kort total = hastverk |
| **viewport_change_count** | `resize` / `orientationchange` | Mennesker vrir mobil; bots gjør ikke |
| **submit_attempt_count** | `submit`-events før suksess | Mange feil = enten menneske eller card-testing |

### 6.2 Klient-arkitektur — minimere båndbredde

Ny modul: `client/src/lib/behaviorTracker.ts`. Designprinsipper:

1. **Aggregér på klient.** Ikke send per-keystroke. Hold en in-memory bøtte per felt og send aggregert ved `blur` eller `submit`.
2. **Sample for høy-frekvente events.** `mousemove` samples 1/sek + sampling av 10 punkter per sample.
3. **Batch ved page-blur eller submit.** Ett HTTP-request per sesjons-segment.
4. **Robust mot DNT.** Hvis `navigator.doNotTrack === '1'` eller cookies avslått → kun anonymiserte sesjons-aggregater, ingen visitor-id.
5. **Gracefully degrade.** Hvis serveren returnerer 4xx/5xx, drop events i stedet for å re-køe (vi har allerede `order_fingerprints` som backup ved checkout).

### 6.3 Drop-in-snippet for Invoyo og andre eiendommer

```html
<!-- Plasseres i <head> på checkout-siden -->
<script async
  src="https://engine.matrixcore.no/sdk/v1/behav.js"
  data-tenant-id="invoyo"
  data-api-key="pk_invoyo_..."></script>
```

SDK-en initialiserer:
- `visitorId` (cookie `eng_v_id`, 365 d).
- `behaviorTracker` (samme modul som matrixCORE bruker, men med tenant-id).
- Eksponerer `window.MatrixEngine.check({ contactHashes })` som checkout-skjemaet kan kalle før submit.

---

## 7. Cross-device og cross-property stitching

### 7.1 Innenfor én tenant (matrixCORE → matrixCORE)

Vi har allerede `visitor_id` per nettleser (cookie). Stitching utvides til:

**Algoritme `stitchAnonymousProfiles(visitorIdA, visitorIdB)`:**

1. Hent siste 30 dagers `behavioral_session_metrics` for begge.
2. Beregn likhets-score (0–100):
   - `+30` hvis fingerprint-hash matcher (canvas + audio + webgl).
   - `+25` hvis IP-prefix /24 overlapper på ≥3 sesjoner.
   - `+15` hvis tidssone + språk + screen-resolution alle matcher.
   - `+15` hvis adferds-fingeravtrykk (median dwell + flight + linearity ± 10 %) matcher.
   - `+15` hvis tidsmønster (sesjons-timer-på-dagen) overlapper > 60 %.
3. Hvis ≥ 70 → opprett `analyst_labels`-rad med `referenceKind='profile_merge_candidate'`. Promoter til faktisk merge automatisk hvis ≥ 90.
4. Merge: `behavioral_profiles.B.identityNodeIds += A.identityNodeIds`, sett `B.previousVisitorIds += [A.visitorId]`, behold A som tombstone.

### 7.2 På tvers av tenants (matrixCORE ⇄ Invoyo)

Krever:
- Begge tenants har `tenant_registry.shareSignaturesIn = true` og `shareSignaturesOut = true`.
- Eksplisitt samtykke i hver tenants checkout-flyt ("Vi sjekker mot felles svindel-database").

**Algoritme `crossTenantSignatureMatch(visitorBundle, tenantId)`:**

1. Beregn signatur-hash av `visitorBundle.fingerprintHashes + ipPrefixes + contactHashes` (sha256 av canonical-sorterte felter).
2. Slå opp i `behavioral_signatures WHERE tenant_id IN ('shared', $tenantId) AND status = 'active'`.
3. Match-typer:
   - **exact_hash** — hele bundle-hash matcher → score 100.
   - **fuzzy_fingerprint** — ≥2 av 3 fingerprint-hash matcher → score 70.
   - **contact_hash** — hash av e-post eller telefon matcher → score 60.
   - **ip_overlap** — kun IP-prefix matcher → score 30.
4. Returner høyeste score + signatur-id.
5. Logg i `signature_lookups` for audit.

### 7.3 Personvern-grenser

- Bare hash-er deles på tvers — aldri råverdier (e-post, telefon, navn, adresse).
- IP maskeres til /24 (IPv4) eller /64 (IPv6) før hashing.
- Signaturen har en TTL fra `tenantRegistry.retentionDays` (default 180 d).
- Hver cross-tenant-oppslag krever en gyldig API-nøkkel og er rate-limited.

---

## 8. Modell-valg

### 8.1 Anbefaling: Hybrid med tre lag

| Lag | Modell | Hvorfor |
|---|---|---|
| **A. Regelbasert (utvidet)** | Eksisterende `runFraudCheck` + `pattern_definitions` DSL | Forklarbart, raskt, fanger kjente mønstre, kan blokke umiddelbart |
| **B. Supervised** | XGBoost (`@xgboost/node`) eller TF.js dense net | Best presisjon når vi har labels; håndterer ikke-lineære features |
| **C. Unsupervised** | Isolation Forest (eks. `isolation-forest` npm) | Fanger nye mønstre uten labels; trenes kun på trygge ordre |

### 8.2 Hvorfor XGBoost (ikke kun TF)

Vi har allerede TF.js-stack (`server/prediction-engine.ts:277`), så TF kunne vært naturlig. Men:
- **Datamengden.** Vi har sannsynligvis < 10 000 ordre per måned i starten. XGBoost dominerer på små/medium tabulær data; nevrale nett trenger mer data.
- **Forklarbart.** XGBoost gir feature-importance per prediksjon (SHAP). Kritisk for admin-merking og GDPR-dokumentasjon.
- **Raskt å trene.** Sekunder-minutter, ikke timer.
- **Kompatibelt.** XGBoost-modeller serialiseres som JSON og kan distribueres til andre tenants.

### 8.3 Cold start-problem (skjev klassefordeling)

Trygge ordre er ~99 % i starten. Tre teknikker:
1. **Class weights** i XGBoost (`scale_pos_weight = neg/pos`).
2. **SMOTE-aktig oversampling** — generer syntetiske svindel-eksempler ved å permutere features av kjente svindel-ordre.
3. **Anomaly-laget kompenserer** — isolation forest trenger kun trygge eksempler og fanger outliers.

### 8.4 Hvordan modellen håndterer at trygge er overrepresentert

- Vi setter en **minimum precision-terskel** (eks. 0.85) før modellen får påvirke `composite_score`. Under terskel → `w_supervised = 0`.
- Modellens score brukes som **ett av fire** signaler — aldri alene-blokkerende. Regel-laget forblir hovedautoritet.
- Score-bånd (61/91) holdes; modellen flytter ordre opp eller ned innen båndene.

### 8.5 Versjonering

Hver trening produserer en `model_runs`-rad. Ny versjon kjøres skygge-mode i 7 dager (scorer parallelt uten å påvirke gate-status). Hvis skygge-recall ≥ produksjons-recall → promoter ved at scheduler oppdaterer `status = 'active'`.

---

## 9. Treningsdata og labeling

### 9.1 Ground truth-kilder

| Label | Kilde | Hvor sterk |
|---|---|---|
| `confirmed_fraud` | Manuell admin-merking + chargeback-webhooks fra PSP | Sterkest |
| `chargeback` | Stripe/Vipps/Klarna webhooks → automatisk inn i `analyst_labels` | Sterkest |
| `refunded` | `orders.status = 'refunded'` (eller Woo-status) — svak indikasjon | Svak (kan være kunderefusjon, ikke fraud) |
| `cancelled+blocked` | `orders.status='cancelled'` + `customers.isBlocked=true` | Sterk |
| `confirmed_safe` | `orders.status='completed'` + ingen retur etter 60 d + ≥1 repeat-purchase | Sterkest |
| `auto_safe` | `orders.status='completed'` + ingen retur etter 30 d | Middels (default for trygg-data) |

### 9.2 Hvor labels lagres

`analyst_labels`-tabell (se §5.1). Én rad per label-event. `behavioral_profiles.manualLabel` holder siste label for raskt oppslag.

### 9.3 Labeling-UI

Ny side: `/admin/fraud/labels` — kø-vis av:
- Ordre i `pending_review`-bånd som ikke er merket.
- Profiler som signature-matcher en `candidate`-signatur.
- Random sample av `confirmed_safe` for kvalitetssikring.

For hver: knapper `Confirm fraud` / `Confirm safe` / `Skip`. Lagrer til `analyst_labels`.

### 9.4 Hvordan eksterne tenants bidrar uten å eksponere PII

Tenants kaller `POST /v1/feedback` med kun:
- `tenant_id`
- `reference_id` (deres ordre-ID, ugjennomsiktig for oss)
- `label`
- `labeled_at`

Motoren slår opp `signature_lookups`-historikk for `(tenant_id, reference_id)`-paret og oppdaterer signaturens `fraud_hit_count` og `precision`. PII forlater aldri tenanten.

---

## 10. Signatur-format og delbarhet

### 10.1 Canonical JSON-form

```jsonc
// behavioral_signature.v1.json
{
  "schema_version": "1.0",
  "signature_id": "sig_abc123",
  "tenant_id": "shared",
  "fingerprint_hashes": [
    "sha256:canvas:8a3f...",
    "sha256:audio:2d11...",
    "sha256:webgl:5e7c..."
  ],
  "ip_prefixes": [
    "sha256:1.2.3.0/24:af9b...",
    "sha256:5.6.7.0/24:c103..."
  ],
  "contact_hashes": [
    "sha256:email_normalized:bc88...",
    "sha256:phone_e164:4490..."
  ],
  "behavior_bucket": {
    "median_dwell_bucket": "fast_50_80ms",      // diskretisert
    "median_flight_bucket": "very_fast_<60ms",
    "paste_ratio_bucket": "high_>50pct",
    "mouse_linearity_bucket": "linear_>80",
    "submit_time_bucket": "very_fast_<3s"
  },
  "internal_only": {
    "raw_visitor_ids": ["rt_v_abc", "rt_v_def"],
    "raw_session_ids": ["sess_xyz"],
    "raw_order_ids": ["ord_111"],
    "raw_metrics": { "median_dwell_ms": 62, "median_flight_ms": 41 }
  },
  "metadata": {
    "observation_count": 14,
    "fraud_hit_count": 11,
    "precision": 79,
    "first_observed_at": "2026-04-01T10:00:00Z",
    "last_observed_at": "2026-04-28T18:30:00Z",
    "status": "active"
  }
}
```

### 10.2 Hva som er `shareable` vs. `internal_only`

| Felt | Shareable | Begrunnelse |
|---|---|---|
| `fingerprint_hashes` | Ja | Allerede hashet, ingen PII |
| `ip_prefixes` | Ja | /24-maskert + hashet |
| `contact_hashes` | Ja | Hashet (sha256 med statisk salt — `ENGINE_HASH_SALT` env) |
| `behavior_bucket` | Ja | Diskretisert til bøtter, ingen rå-tidsverdier |
| `metadata` | Ja | Kun aggregat |
| `internal_only.*` | Nei | Rå IDs og rå-metrikker holdes hos eier-tenanten |

### 10.3 Versjonering

- `schema_version` på alle signaturer.
- Brytende endring → bump major (`2.0`), motoren støtter to siste majors samtidig i 90 dager.
- Ikke-brytende → nye valgfrie felter, samme major.

### 10.4 Signatur-matching

Tre nivåer (brukes av `signatureMatch()` i scoring-laget):

1. **Exact hash** — `sha256(canonical_json(shareable_fields)) === stored.signature_hash`. Score 100.
2. **Fuzzy fingerprint** — ≥ 2 av 3 fingerprint-hashes matcher AND ≥ 1 IP-prefix matcher. Score 70.
3. **Behavioral-only** — kun `behavior_bucket` matcher 4 av 5. Score 40 (svak — krever annet signal i tillegg).

Vekting i `composite_score`: `signature_match_score = max(match.score)` av topp-3 treff.

---

## 11. Ekstern sjekk-API (for Invoyo og andre checkouts)

### 11.1 Auth-modell

- Hver tenant får en API-nøkkel ved registrering: `pk_<tenant>_<random32>`.
- Sha256-hash lagres i `tenant_registry.api_key_hash`.
- Klient sender `X-Engine-Tenant-Id` + `X-Engine-Api-Key` headere.
- Roter ved å generere ny nøkkel; gammel forblir gyldig i 30 dager (warning-logg).

### 11.2 Rate-limiting

- Per-tenant: konfigurerbar i `tenant_registry.rate_limit_per_min` (default 120).
- Per-visitor (innen tenant): hard-cap 30 / min (anti-bot).
- Returnerer 429 med `Retry-After`-header.

### 11.3 SLA

| Endepunkt | p50 | p95 | p99 |
|---|---|---|---|
| `POST /v1/check` | < 50 ms | < 200 ms | < 500 ms |
| `POST /v1/feedback` | < 30 ms | < 100 ms | < 300 ms |
| `GET /v1/signature/:id` | < 30 ms | < 100 ms | < 300 ms |

### 11.4 Endepunkter

#### `POST /v1/check`

Request:
```jsonc
{
  "schema_version": "1.0",
  "visitor_id": "eng_v_abc123",
  "session_id": "eng_s_xyz",
  "fingerprint": {
    "canvas_hash": "...", "audio_hash": "...", "webgl_vendor": "...",
    "screen_width": 1920, "screen_height": 1080, "timezone": "Europe/Oslo",
    "language": "nb-NO", "do_not_track": false
  },
  "ip": "1.2.3.4",
  "ua": "Mozilla/5.0...",
  "contact_hashes": {
    "email_sha256": "bc88...",
    "phone_sha256": "4490...",
    "address_sha256": "0a17..."
  },
  "behavior_metrics": {
    "median_dwell_ms": 62,
    "median_flight_ms": 41,
    "paste_count": 4,
    "correction_count": 0,
    "submit_time_ms": 1800,
    "mouse_linearity": 92
  },
  "context": {
    "amount": 79900,
    "currency": "NOK",
    "payment_method": "invoice"
  }
}
```

Response (200):
```jsonc
{
  "schema_version": "1.0",
  "engine_version": "2026.04.0",
  "risk_band": "approved" | "pending_review" | "rejected",
  "composite_score": 24,
  "should_hold": false,
  "score_breakdown": {
    "rule_score": 10,
    "supervised_score": 18,
    "anomaly_score": 5,
    "signature_match_score": 60
  },
  "signature_matches": [
    { "signature_id": "sig_abc123", "match_kind": "fuzzy_fingerprint", "match_score": 70 }
  ],
  "recommended_payment_methods": ["vipps", "card", "klarna"],
  "recommended_actions": ["allow"] | ["step_up_sms"] | ["block_invoice", "allow_prepaid"],
  "request_id": "req_..."
}
```

Error (4xx/5xx): `{ "error": { "code": "...", "message": "..." } }`. Koder: `auth_failed`, `rate_limited`, `invalid_payload`, `tenant_inactive`, `engine_unavailable`.

#### `POST /v1/feedback`

```jsonc
{
  "schema_version": "1.0",
  "reference_id": "invoyo_ord_777",
  "label": "confirmed_fraud" | "confirmed_safe" | "refunded" | "chargeback" | "cancelled",
  "labeled_at": "2026-05-15T14:00:00Z",
  "labeled_by": "invoyo_admin:lars",
  "request_id_hint": "req_..." // valgfritt — link til opprinnelig check
}
```

Response: `{ "ok": true, "stored_label_id": "lbl_..." }`.

#### `GET /v1/signature/:id`

Returnerer `behavioral_signature.v1.json` (kun shareable-felter) hvis tenant har lov. Brukes av Invoyo for å vise admin "denne signaturen har 11/14 fraud-hits hos delt motor".

### 11.5 Webhook tilbake til tenant (valgfritt)

Hvis tenant registrerer webhook-URL:
- `POST <tenant_webhook>` med `signature_promoted`-event når en signatur tenant er eksponert mot promoteres til `active`.

### 11.6 Drop-in JS-snippet for tenant

```html
<script async src="https://engine.matrixcore.no/sdk/v1/behav.js"
        data-tenant-id="invoyo" data-api-key="pk_invoyo_..."></script>
<script>
  // På checkout-submit:
  const result = await window.MatrixEngine.check({
    contactHashes: {
      email_sha256: await sha256(form.email.value),
      phone_sha256: await sha256(normalizePhone(form.phone.value)),
    },
    context: { amount: 79900, currency: "NOK", payment_method: "invoice" }
  });
  if (result.should_hold) {
    // vis SMS-step-up eller blokkér faktura
  }
</script>
```

---

## 12. Lærings-loop og drift

### 12.1 Re-treningsfrekvens

| Modell | Frekvens | Cron |
|---|---|---|
| XGBoost (supervised) | Månedlig (første søndag kl. 03 UTC+1) | `processFraudModelRetraining` |
| Isolation forest (anomaly) | Ukentlig (søndag kl. 04) | `processAnomalyModelRetraining` |
| Signature promotion | Daglig (kl. 02) | `processSignaturePromotion` |
| Drift-alerts | Per time | `processDriftAlerts` |

### 12.2 Score-distribusjons-skift

`processDriftAlerts`:
- Beregn fraktiler (p50, p90, p99) av `composite_score` siste 24 t per tenant.
- Sammenlign mot 30-dagers rullerende baseline.
- Hvis |Δp90| > 2σ av historisk varians → varsle admin (e-post + admin-notifikasjon).

### 12.3 Hvordan motoren vet at en feature er svekket

Hver `model_runs`-rad lagrer **per-feature SHAP-importance**. Hvis en feature faller > 50 % i to konsekutive runs, varsle. Vanlige årsaker: ny browser-versjon endrer canvas-hash, en frontend-deploy slo av et signal.

### 12.4 Fra `candidate` til `active` signatur

`processSignaturePromotion`:
- Velg signaturer med `status='candidate'` AND `created_at < now() - 14 days`.
- Beregn `precision = fraud_hit_count / observation_count`.
- Hvis `precision >= 0.80` AND `observation_count >= 10` → `status='active'`, `promotedAt=now()`.
- Hvis `precision < 0.30` AND `observation_count >= 20` → `status='retired'`.
- Mellom: bli som `candidate`.

`processSignaturePromotion` kjører også **rotbestemt retirement** — signaturer med `last_observed_at < now() - 90 d` retires automatisk.

### 12.5 Skygge-mode for nye modeller

Ny `model_runs`-rad starter med `status='shadow'`. Scorer parallelt (resultat lagres i `model_runs.metrics.shadow_eval`). Etter 7 d:
- Hvis skygge-recall ≥ aktiv-recall × 0.95 OG presisjon ≥ aktiv-presisjon × 0.95 → promoter (`status='active'`, gammel modell → `'rolled_back'`).
- Hvis dårligere → behold gammel, varsle for manuell undersøkelse.

---

## 13. Integrasjonspunkter internt

### 13.1 I `server/services/checkout-pipeline.ts`

Mellom trinn 7 (basis-fraud-score) og trinn 8 (SMS-verifiserings-policy), legg inn:

```ts
// Trinn 7.5 — Behavioral engine (ny)
const behavResult = await behaviorEngine.check({
  tenantId: 'matrixcore',
  visitorId: payload.visitorId,
  sessionId: sessionIdFromCtx,
  fingerprint: payload.fingerprint,
  contactHashes: hashContacts(payload),
  behaviorMetrics: await loadSessionMetrics(sessionId),
  context: { amount: payload.orderAmount, paymentMethod: payload.paymentMethod }
});
totalScore = combineScores(totalScore, behavResult);
flags.push(...behavResult.flags);
```

`combineScores` kjører den vektede aggregasjonen fra §4.3. Identitetsgraf-laget (trinn 5) og basis-fraud (trinn 7) forblir uendret — motoren leverer bare ETT signal til.

### 13.2 I `server/fraud-engine.ts`

`runFraudCheck` får en valgfri parameter `behavioralProfile?: BehavioralProfile`. Hvis satt, leser den `medianDwellMs`, `pasteRatio`, `mouseLinearityMedian` osv. og legger til som ekstra signaler i sin score. Eksisterende kall som ikke sender profil får uendret oppførsel.

### 13.3 Tracking-firewall

`server/services/tracking-dispatcher.ts:218` — `gateStatusForScore` tar nå `compositeScore` (som inkluderer behavioral-bidrag). Bånd-grensene 61/91 holdes uendret. **Tenant-aware utvidelse:** funksjonen får `tenantId`-parameter så hver tenant kan ha egne grenser via `tenant_registry.scoring_weights.bands`.

### 13.4 Identity graph

`server/services/identity-graph.ts:28` (`MUTATION_WEIGHTS`) — uendret som tabell, men en ny mutasjons-type `behavioral_profile_mismatch` legges til. Den triggers når en kjent customer plutselig viser drastisk endret atferds-profil (eks. paste-ratio fra 5 % → 95 %), tegn på account takeover.

### 13.5 Scheduler

I `server/scheduler/ecommerce-jobs.ts` — legg til alle nye jobber fra §4.4 og §12.1. Eksisterende `processModelRetraining` (`:306`) blir **ikke** brukt for fraud-modellen — fraud får egne jobber slik at konverterings-modellen og fraud-modellen kan ha forskjellig kadens.

### 13.6 Admin-routes

Eksisterende `server/routes/admin.ts` (eller egen `server/routes/admin-fraud.ts`) eksponerer:
- `GET /api/admin/fraud/profiles?q=...`
- `GET /api/admin/fraud/profiles/:id`
- `POST /api/admin/fraud/profiles/:id/label`
- `GET /api/admin/fraud/signatures`
- `GET /api/admin/fraud/drift`

---

## 14. Personvern, GDPR og samtykke

### 14.1 Hva vi har lov til (norsk personopplysningslov + GDPR)

| Data | Per visitor (anonym) | Per customer (identifisert) |
|---|---|---|
| IP (full) | Berettiget interesse, 30 d | Berettiget interesse, 90 d |
| IP (/24-prefix) | 180 d | 180 d |
| Fingerprint-hashes | 180 d | 365 d |
| Adferds-metrikker (aggregert) | 90 d | 365 d |
| Adferds-events (rå) | 7 d (`signal_event_buffer`) | 7 d |
| Kontakt-hashes (sha256) | Krever samtykke (cookie-banner) | OK med kjøps-grunnlag |
| Kontakt-rå (e-post, tlf) | **Aldri** uten kjøp/samtykke | OK (kjøps-grunnlag) |
| Manuell label | 365 d | 365 d |
| Signaturer (delte) | 180 d (TTL i `tenant_registry.retentionDays`) | Samme |

### 14.2 Samtykke-flyt

- Cookie-banner i checkout: "Vi sjekker mot vår fraud-motor for å beskytte deg og oss."
- Hvis kunde sier nei → behavior-engine kjøres på reduserte signaler (ingen fingerprint, ingen adferd, kun IP-velocity og blacklist). Score-bånd justeres opp (kunde får oftere step-up SMS).
- Cross-tenant deling krever **eksplisitt samtykke** med tydelig formulering: "Vi deler en hashet svindel-signatur med samarbeidende butikker."

### 14.3 Saksmappe-eksport (`server/services/billing/case-file.ts`)

Utvides til å inkludere:
- Behavioral profile snapshot på ordre-tidspunktet.
- Signature-treff på ordre-tidspunktet (med `signature_id` og `match_kind`).
- Rå adferds-metrikker (`avg_dwell`, `paste_count`, ...) — anonymiserte hvis ordren har "right to be forgotten"-merking.
- Audit-spor: alle `signature_lookups` for ordrens visitor_id.

### 14.4 Cross-tenant: hva må hashes / krever samtykke

Alt som forlater motoren mot annen tenant **må være hashet** før eksport:
- E-post: `sha256(normalizeEmail(value) + ENGINE_HASH_SALT)`.
- Telefon: `sha256(toE164(value) + ENGINE_HASH_SALT)`.
- Adresse: `sha256(normalizeAddress(value) + ENGINE_HASH_SALT)`.
- IP: maskeres til /24, deretter `sha256(prefix + ENGINE_HASH_SALT)`.

`ENGINE_HASH_SALT` er en server-side hemmelighet (env), aldri eksponert. Forhindrer rainbow-table-angrep mot delte hashes.

### 14.5 Retten til å bli glemt

Når en customer ber om sletting:
1. Slett rå-data (`customer`, `orders.email`, `orders.phone`) — eksisterende rutine.
2. Slett `behavioral_profiles`-rad for visitor_id-er knyttet til customer.
3. Slett `analyst_labels` for relaterte ordre.
4. Markér `behavioral_signatures` med `internal_only.raw_*` som inneholder customerens IDs som `forgetfulness_pending`. En egen jobb `processForgetfulnessPropagation`:
   - Fjerner customer-spesifikke rå-felter fra `internal_only`.
   - **Beholder** den hashede signaturen (den er anonymisert pr. design — sletting ville bryte fraud-beskyttelsen for andre kunder).
   - Logger dette i et `forgetfulness_audit_log` så tilsynsmyndighet kan verifisere.
5. Cross-tenant: send `DELETE /v1/signature/:id`-callback til alle tenants som har konsumert signaturen, slik at de også kan slette sin lokale referanse (men signaturens hashede form forblir i delt ledger så lenge den treffer faktiske svindel-mønstre).

Juridisk vurdering: hashet, ikke-reverserbar signatur som kun beskriver et atferdsmønster (ikke en identifiserbar person) faller utenfor PII per Datatilsynets retningslinjer for pseudonymiserte data — men dokumenteres i personvernerklæringen.

---

## 15. Roadmap — 5 oppfølgings-tasks

Tasks er nummerert F1–F5 (F = Fraud Engine). Estimater er grov-grovt antall arbeidsdager for én utvikler.

### F1 — Datamodell + tenant_registry (foundation)

- **Estimat:** 2–3 dager.
- **Dependencies:** ingen.
- **Hva:** Implementer alle nye tabeller fra §5.1 i `shared/schema/behavioral.ts`. Migrér eksisterende tabeller med `tenant_id` (default `'matrixcore'`). Seed `tenant_registry`-rad for matrixCORE.
- **Done looks like:** Tabellene finnes i schema og er pushet til DB via `db:push`. `tenant_registry` har én rad. Ingen ny logikk — bare tabeller.
- **Out of scope:** Inntak, scoring, API.
- **Filer:** `shared/schema/behavioral.ts` (ny), `shared/schema/checkout.ts`, `shared/schema/orders.ts`, `shared/schema/core.ts` (utvidelser), `shared/schema/index.ts` (re-eksport).

### F2 — Behavioral signal-inntak (frontend + backend)

- **Estimat:** 4–5 dager.
- **Dependencies:** F1.
- **Hva:** Bygg `client/src/lib/behaviorTracker.ts` som samler dwell/flight/paste/mouse-rytme. Nytt endepunkt `POST /api/tracking/behavior` skriver til `signal_event_buffer`. Scheduler-jobb `processBehavioralSessionAggregation` aggregerer til `behavioral_session_metrics` hvert 5. min. Aktiver SDK-en på checkout-side i matrixCORE.
- **Done looks like:** Etter et besøk på `/checkout` finnes en rad i `behavioral_session_metrics` med dwell/flight/paste/mouse-tall. Drop-in-snippet for andre eiendommer dokumenteres.
- **Out of scope:** Scoring, signaturer, ekstern API.
- **Filer:** `client/src/lib/behaviorTracker.ts` (ny), `client/src/hooks/useEnhancedTracking.ts` (utvidelse), `server/routes/tracking.ts` (nytt endepunkt), `server/services/behavioral-aggregator.ts` (ny), `server/scheduler/ecommerce-jobs.ts` (ny jobb).

### F3 — Behavioral profiles + regel-utvidelse + signaturer (intern motor)

- **Estimat:** 5–7 dager.
- **Dependencies:** F1, F2.
- **Hva:** Bygg `server/services/behavior-engine/` med moduler `profileBuilder.ts`, `ruleEvaluator.ts`, `signatureMatcher.ts`, `composite.ts`. Plug inn i `checkout-pipeline.ts` på trinn 7.5 (se §13.1). `processSignaturePromotion`-job. Admin-side `/admin/fraud/profiles` og `/admin/fraud/signatures`.
- **Done looks like:** Hver ny ordre får en `behavioral_profile`-rad og en `composite_score` som er kombinasjonen av regel-engine + behavioral-features. Admin kan se profilene og merke fraud/safe.
- **Out of scope:** ML-modeller (kommer i F4), ekstern API (F5).
- **Filer:** `server/services/behavior-engine/*` (ny mappe), `server/services/checkout-pipeline.ts`, `server/fraud-engine.ts` (utvidelse), `server/routes/admin-fraud.ts` (ny), `client/src/pages/admin/fraud/*` (nye sider).

### F4 — Supervised XGBoost + unsupervised isolation forest

- **Estimat:** 4–6 dager.
- **Dependencies:** F3 (trenger labels og features).
- **Hva:** Installer `xgboost` (eller bruk TF.js dense alternativ) og `isolation-forest`. Bygg `server/services/behavior-engine/trainer.ts` som henter merket data, trener begge modeller, lagrer artefakt på disk + rad i `model_runs`. Scheduler-jobber `processFraudModelRetraining` (månedlig) + `processAnomalyModelRetraining` (ukentlig). Skygge-mode for nye versjoner. SHAP-feature-importance lagres per kjøring.
- **Done looks like:** En aktiv `model_runs`-rad finnes. `composite_score` inkluderer faktiske ML-bidrag. Drift-dashboard viser score-fordeling.
- **Out of scope:** Ekstern API.
- **Filer:** `server/services/behavior-engine/trainer.ts` (ny), `server/services/behavior-engine/inference.ts` (ny), `server/scheduler/ecommerce-jobs.ts`, `client/src/pages/admin/fraud/drift.tsx` (ny).

### F5 — Ekstern sjekk-API + JS-SDK + Invoyo-pilot

- **Estimat:** 5–7 dager.
- **Dependencies:** F1, F3 (F4 anbefalt, ikke kritisk — ekstern API kan kjøre med kun regel + signatur).
- **Hva:** Eksponer `POST /v1/check`, `POST /v1/feedback`, `GET /v1/signature/:id` (se §11). Auth-middleware (`X-Engine-Tenant-Id` + `X-Engine-Api-Key`). Rate-limit. Bygg JS-SDK (`public/sdk/v1/behav.js`) som Invoyo dropper inn. Onboarde Invoyo som første ekstern tenant (egen `tenant_registry`-rad).
- **Done looks like:** Invoyo kan kalle `/v1/check` fra sin checkout-frontend, får tilbake `risk_band` og bruker det. Feedback fra Invoyo (purchase + chargeback) berikker motoren tilbake. Signatur-treff cross-tenant fungerer.
- **Out of scope:** Onboarding av andre eksterne kunder enn Invoyo.
- **Filer:** `server/routes/engine-api.ts` (ny), `server/middleware/engine-auth.ts` (ny), `public/sdk/v1/behav.js` (ny), `docs/api/behavioral-engine-v1.md` (ny — kunde-dokumentasjon).

### Avhengighets-graf og parallellisering

```
F1 (foundation) ──┬──> F2 (signal-inntak) ──┬──> F3 (motor + admin) ──┬──> F4 (ML)
                  │                          │                         │
                  └──────────────────────────┴─────────────────────────┴──> F5 (ekstern API)
```

- **Sekvensielt:** F1 → F2 → F3.
- **Parallelt:** F4 og F5 kan starte etter F3. F5 trenger ikke vente på F4 (motoren leverer regel + signatur før ML ankommer).
- **Forutsetning for ekstern bruk i Invoyo:** F1 + F2 + F3 + F5. F4 er en kvalitets-løft, ikke et must.

### Total tidsramme

5–7 uker for én utvikler, 3–4 uker hvis F4 og F5 parallelliseres etter F3.

---

## Kilder

- Stripe Radar — [stripe.com/radar](https://stripe.com/radar), Stripe Engineering Blog ("How we built Radar to use machine learning").
- Sift — [sift.com](https://sift.com), Sift Engineering Blog.
- Forter — [forter.com](https://forter.com).
- Riskified — [riskified.com](https://riskified.com).
- Adyen RevenueProtect — [adyen.com/risk-management](https://www.adyen.com/risk-management).
- SEON — [seon.io](https://seon.io), SEON developer docs.
- BioCatch — [biocatch.com](https://biocatch.com) (behavioral biometrics).
- DataDome — [datadome.co](https://datadome.co) (bot-deteksjon).
- Norsk personopplysningslov + Datatilsynets veiledning om pseudonymisering.
- Eksisterende intern dokumentasjon: `docs/architecture/fraud-detection-behavior-research.md`, `docs/architecture/07-fraud-and-identity.md`, `docs/architecture/08-fraud-cross-front.md`, `docs/architecture/08-tracking-firewall.md`.
