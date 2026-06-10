# H. Customer Data Platform (CDP)

## Status pr. mai 2026

**Levert:**
- Identity-graph + RFM/segmenter (eksisterende, urørt).
- **Customer-Hub utvidet kraftig** i mai 2026:
  - Sammenslåing av duplikat-kunder med to-stegs bekreftelse + Vitest-lås (#2386, #2421)
  - Notater med edit-locks og "endret av X"-konflikt-banner (#2419)
  - Inline-tidslinje-kommentarer med trådede svar + @-mention-varsler via `admin_notifications` (#2420)
  - Edit-locks + konflikt-banner også for tidslinje-kommentarer (#2429)
  - IDOR-vern: forfatter/superadmin krav på PATCH/DELETE av kommentar
  - "Redigert av X"-pille på kommentarer
- Kunde-aktivitetslog + tidslinje (eksisterende, utvidet).

**Gjenstår:**
- H1 Probabilistisk identity resolution (kun deterministisk merge i dag)
- H2 Formell event-stream med Track/Identify/Page/Group + JS-SDK + schema-registry
- H3 Predictive scoring utover RFM (churn, CLV, neste kjøp, beste kanal/tid)
- H4 Reverse-ETL utgående til Meta Custom Audiences, Google Customer Match, TikTok Custom Audiences, Klaviyo, Mailchimp, Brevo
- H5 Drag-drop segment-builder med live count
- H6 Personalization-API (entitlements + segments + predict)
- Event-explorer + replay til staging

## Mål + verdi

CDP-laget skal bli den autoritative kunde-graf-en for hele MatrixCORE: én profil pr. fysisk person på tvers av enhet, kanal og front, en append-only event-strøm som alle moduler kan abonnere på, og predictive scoring + audience-eksport som driver markedsføring, anbefalinger og personalisering. I dag har vi byggesteinene (`unified_profiles`, `cdp_events`, `cdp_segments`, `cdp_destinations`, `cdp_predictions`) men mangler probabilistisk merging, månedlig partisjonering, JS-SDK, drag-drop segment-bygger, og en moden destinasjons-flåte. Når H er ferrdig kan G (anbefalinger) og B (multi-channel salg) bygge direkte oppå profile-store + segments uten å spørre kjerne-databasen om kunde-fakta.

## Funksjoner

### H1. Identity resolution på tvers av kilder (probabilistisk + deterministisk)

- **Deterministisk merge** (allerede): match på normalisert e-post (lowercased, trimmed, gravatar-stripped) og E.164-telefon. Gir `confidence = 100`.
- **Probabilistisk merge** (nytt): kandidat-paring basert på match-score over et sett signaler:
  - Samme `device_id` + samme IP innen 24 t (vekt 30)
  - Samme `cookie_id` på tvers av sesjoner (vekt 20)
  - Samme leveringsadresse + etternavn (vekt 25)
  - Samme browser-fingerprint (UA + skjerm + språk) på samme front (vekt 15)
  - Samme login-id på en federated provider (vekt 40)
  - Cumulativ score ≥ 70 ⇒ auto-merge med `confidence = score`; 50–69 ⇒ legges i review-kø (`identity_merge_candidates`); < 50 ⇒ ignoreres.
- **Husholdnings-modell**: når to profiler deler adresse + IP men har distinkte e-poster ⇒ ikke merge, men `household_links`-rad opprettes så analytics kan rulle opp.
- **Konflikt-håndtering**: når en deterministisk merge kolliderer med eksisterende profil i annen tenant ⇒ avvis (tenant er hard isolasjon for identity, jf. `identity_links_tenant_unique_idx`).
- **Manuell merge/split** i Customer-Hub bygger på `identity_merge_log.snapshot` for full rollback.
- **Unified Customer Profile API** (`GET /api/admin/cdp/profiles/:id`) returnerer flatten profile + alle `identity_links` + computed_attributes + siste 50 events.

### H2. Event-stream-bibliotek (Segment-spec-kompatibel, append-only, månedlig partisjonering)

- Fire kjerne-typer: `track`, `identify`, `page`, `screen`, `group` (allerede definert i `CDP_EVENT_TYPES`).
- **JS-SDK** (`packages/cdp-sdk-js/`) med samme API-overflate som `analytics.js`:
  - `cdp.identify(userId, traits)`, `cdp.track(name, props)`, `cdp.page()`, `cdp.group(groupId, traits)`
  - Auto-batching (5 events / 2 s flush), retry med exponential backoff, `localStorage`-buffer ved offline.
  - Auto-context: page-url, referrer, UTM, screen, lang, library-version.
  - `anonymousId` persistert i `mc_aid`-cookie (1 års TTL, `SameSite=Lax`).
- **Server-side ingest**: `POST /api/public/v1/cdp/track` (auth via tenant-API-nøkkel ELLER public source-key fra `cdp_source_keys`).
- **Append-only månedlig partisjonering**: `cdp_events` blir partitioned table på `occurred_at` (range, 1 måned). Migration kjøres med `ALLOW_DESTRUCTIVE_DB_PUSH=1` og en pre-script som re-creates tabellen som partitioned parent. Ny partisjon opprettes idempotent av `cdp-partition-manager.ts` ved oppstart + nightly cron (3 måneder fram, 25 måneder backwards retention).
- **Schema-registry** (`cdp_event_schemas`): pr. (tenant, eventName, version) en Zod-baked JSON-schema. Soft-håndhevelse: ukjente keys logges, ikke avvises; nye event-typer auto-promoteres til `status='draft'` til admin godkjenner.
- **Event-replay**: `POST /api/admin/cdp/events/replay` tar et tidsvindu + filter og publiserer via intern `paymentEventBus`-buss (samme `CACHE_TRANSPORT=postgres-notify`) til staging-environment.
- **Idempotens på ingest**: `Idempotency-Key`-header på `/track` deduper på `(tenantId, key)` i 24 t (samme mønster som `accounting_sync_log`).

### H3. Predictive scoring (utover RFM)

- Bygger på eksisterende `cdp_predictions` + `cdp_model_artifacts`.
- **Modeller**:
  - `churn` — logreg, target = "ingen kjøp/login neste 30 d". Features: dager siden siste ordre, RFM-segment, antall åpnete e-poster siste 30 d, NPS, support-tickets siste 60 d.
  - `clv` — linreg, target = total øre neste 12 mnd. Features: snitt-ordrebeløp, frekvens, abo-status, AOV-trend.
  - `next_purchase` — softmax over top-N produktkategorier. Target = neste kategorisk kjøp innen 60 d.
  - `best_channel` — bandit (Thompson sampling, ikke ML), oppdateres ved hver kanalrespons.
  - `best_send_time` — histogram pr. kunde × time-of-day med Bayesian smoothing.
- **Trening**: nattlig `processCdpModelTraining`-jobb (allerede i `server/scheduler/cdp-jobs.ts`) trener pr. tenant hvis ≥ 500 modne samples. Ny artefakt skrives til `cdp_model_artifacts`, gammel `active=false` i samme tx.
- **Scoring**: `cdp_predictions` UPSERT pr. (profileId, model). Eksponert via `GET /api/public/v1/cdp/profiles/:id/predict?model=churn`.
- **Drift-overvåking**: `cdp_model_runs` får PSI-sjekk mot forrige run. PSI > 0.25 ⇒ admin-notification.
- **Explainability**: `feature_snapshot` lagres pr. prediksjon så support kan svare "hvorfor predikerte vi churn?".
- **Fallback**: hvis `cdp_model_artifacts` ikke har aktiv versjon for tenant ⇒ statistisk heuristikk (`stats-v1`) brukes.

### H4. Audience-eksport (Reverse ETL)

- En adapter pr. destinasjon (`server/services/cdp/destinations/`):
  - `meta-audiences.ts` — Meta Marketing API `/customaudiences/{id}/users`, SHA-256 hashed e-post + telefon, batch 10 000.
  - `google-customer-match.ts` — Google Ads API `OfflineUserDataJobService`, samme hash-krav.
  - `tiktok-audiences.ts` — TikTok Marketing API `/dmp/custom_audience/file/upload/`.
  - `klaviyo.ts` — Profiles API `/api/profile-import/`, lister via `/api/lists/{id}/relationships/profiles/`.
  - `mailchimp.ts` — Lists v3 `/lists/{id}/members`, MD5 av e-post som member-id.
  - `brevo.ts` — Contacts v3 `/contacts/lists/{listId}/contacts/add`.
  - `webhook.ts` — generisk POST med `X-MatrixCORE-Signature` HMAC.
- Alle adaptere implementerer felles `AudienceDestinationAdapter`-interface (se kode-arkitektur).
- **Sync-modus**:
  - `realtime` — segment-membership-endring publiserer event til `cdp-realtime-sync.ts` worker som debouncer pr. (destinasjon, profil) i 30 s.
  - `hourly` / `daily` — cron-styrt full-sync med diff mot forrige `cdp_destination_syncs`-rad.
  - `manual` — admin trykker "Send nå".
- **Suppression**: `respectSuppression=true` filtrerer mot `email_unsubscribes`, `sms_suppressions` og GDPR-slettede profiler før push.
- **Audit**: hver kjøring får én `cdp_destination_syncs`-rad med `members_total/sent/suppressed/failed` + `errors[]` (max 100 første).
- **Idempotens**: hver batch-request får `Idempotency-Key = sha256(syncId + batchIndex)`.

### H5. Drag-drop segment-builder

- React-komponent `<SegmentBuilder />` i `client/src/components/admin/cdp/SegmentBuilder.tsx`.
- Bruker `@dnd-kit/core` (allerede i prosjektet) for drag-drop av filter-blokker.
- Filter-typer:
  - **Trait**: `primaryEmail/firstName/by/postnr/...` med ops `eq | neq | contains | exists | not_exists`.
  - **Event**: `eventName` + ops `count_gte | count_lt | last_seen_within_days | last_seen_before_days`.
  - **Computed**: `rfmSegment | totalOrders | totalRevenueOre` med numeric/enum ops.
  - **Prediction**: `churn | clv | next_purchase` score-terskel.
  - **Membership**: "er medlem av segment X" (kompositt).
- **Live count**: hver gang treet endres ⇒ debounced (500 ms) `POST /api/admin/cdp/segments/preview` returnerer `count` + topp-5 traits + 10 sample-profiler. Backend kjører en LIMIT-1000 EXPLAIN-aktig planner-sjekk og avviser segmenter som vil scanne > 5M rader.
- **Boolean tre**: AND/OR/NOT-noder kan dra inn under hverandre, max nesting-dybde 5.
- **Lagre + aktivering**: `status: draft → active` og første full-build skjedules umiddelbart.

### H6. Personalization-API

- Lavt-latency lese-API mot front-storefront og marketing-flows:
  - `GET /api/storefront/v1/cdp/profile/me` — returnerer minimal profil (id, segments[], traits subset) basert på `mc_aid`-cookie eller `Authorization: Bearer <session>`.
  - `GET /api/storefront/v1/cdp/segments/me` — bare segment-id-liste (cachet i `SharedCache`, TTL 60 s, key `cdp:segments:<profileId>`).
  - `POST /api/storefront/v1/cdp/predict` — body `{ model, profileId? }` ⇒ score + outcome (publiseres bare hvis featuren er på i `frontCapabilities.pageCapabilities.cdp_predict`).
  - `POST /api/storefront/v1/cdp/track` (delegert til public ingest).
- Cache-invalidering ved segment-membership-endring via `SharedCache.invalidate("cdp:segments:" + profileId)` over `postgres-notify`.

## Datamodell

Kjerne-tabellene (`unified_profiles`, `identity_links`, `identity_merge_log`, `cdp_events`, `cdp_event_schemas`, `cdp_segments`, `cdp_segment_memberships`, `cdp_destinations`, `cdp_destination_syncs`, `cdp_predictions`, `cdp_model_runs`, `cdp_model_artifacts`, `cdp_model_accuracy_history`) ligger i `shared/schema/cdp.ts`. Følgende NYE tabeller foreslås for å lukke gjenstående funksjoner:

```ts
// shared/schema/cdp.ts (utvidelser)

// H1 — probabilistisk merge-kø
export const identityMergeCandidates = pgTable("identity_merge_candidates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  leftProfileId: varchar("left_profile_id").notNull(),
  rightProfileId: varchar("right_profile_id").notNull(),
  score: integer("score").notNull(), // 0..100
  signals: jsonb("signals").$type<Record<string, number>>().notNull(),
  status: text("status").notNull().default("pending"), // pending|accepted|rejected|expired
  reviewedByUserId: varchar("reviewed_by_user_id"),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("identity_merge_candidates_pair_uq").on(t.tenantId, t.leftProfileId, t.rightProfileId),
  index("identity_merge_candidates_status_idx").on(t.tenantId, t.status),
]);

// H1 — husholdnings-graf
export const householdLinks = pgTable("household_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  householdKey: varchar("household_key").notNull(), // sha256(adresse + postnr)
  profileId: varchar("profile_id").notNull(),
  linkedAt: timestamp("linked_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("household_links_uq").on(t.tenantId, t.householdKey, t.profileId),
  index("household_links_household_idx").on(t.tenantId, t.householdKey),
]);

// H2 — public ingest source-keys (per front / per integrasjon)
export const cdpSourceKeys = pgTable("cdp_source_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  publicKey: text("public_key").notNull(), // mc_pk_xxx
  secretHash: text("secret_hash"), // bcrypt(secret) — null for write-only public
  scopes: text("scopes").array().default(sql`'{track,identify,page}'::text[]`).notNull(),
  status: text("status").notNull().default("active"),
  lastUsedAt: timestamp("last_used_at"),
  createdByUserId: varchar("created_by_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("cdp_source_keys_public_uq").on(t.publicKey),
  index("cdp_source_keys_tenant_idx").on(t.tenantId),
]);

// H2 — idempotens for /track
export const cdpIngestIdempotency = pgTable("cdp_ingest_idempotency", {
  tenantId: varchar("tenant_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  eventId: varchar("event_id").notNull(),
  receivedAt: timestamp("received_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("cdp_ingest_idempotency_uq").on(t.tenantId, t.idempotencyKey),
  index("cdp_ingest_idempotency_received_idx").on(t.receivedAt),
]);

// H4 — realtime sync-kø (debounced membership delta)
export const cdpRealtimeSyncQueue = pgTable("cdp_realtime_sync_queue", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  destinationId: varchar("destination_id").notNull(),
  profileId: varchar("profile_id").notNull(),
  action: text("action").notNull(), // add|remove
  enqueuedAt: timestamp("enqueued_at").defaultNow().notNull(),
  processedAt: timestamp("processed_at"),
  attempts: integer("attempts").default(0).notNull(),
  lastError: text("last_error"),
}, (t) => [
  index("cdp_realtime_sync_queue_pending_idx").on(t.destinationId, t.processedAt),
  uniqueIndex("cdp_realtime_sync_queue_dedupe_uq").on(t.destinationId, t.profileId, t.action),
]);
```

**Kritiske invariants:**
- `cdp_events` MÅ være `PARTITION BY RANGE (occurred_at)` med månedlige partisjoner (`cdp_events_y2026m05`, ...). Drizzle-skjemaet beskriver parent-table; partisjoner opprettes idempotent av `cdp-partition-manager.ts` (ensure-only, men registrert som meta-rad i `cdp_partitions_registry` så destruktiv-drift-guard ikke flagger det).
- Alle tabellene har `tenant_id`. `identity_links_tenant_unique_idx` (allerede i koden) forhindrer cross-tenant-bleed.
- Pris-felter i `cdp_predictions.outcome.value` for CLV er ØRE — bruk `formatCurrency()`.

## Kode-arkitektur

```
server/services/cdp/
  ingest.ts                 # ingestEvent(), validateAgainstSchema()
  identity-resolver.ts      # resolveProfile(), mergeProfiles(), proposeProbabilistic()
  identity-probabilistic.ts # scoreCandidate(), enqueueCandidate()
  profile-store.ts          # getUnifiedProfile(), upsertTraits(), updateComputedAttributes()
  segments.ts               # buildSegment(), previewSegment(), recomputeMembership()
  segment-planner.ts        # estimateRowsScanned(), validateDefinition()
  predictions.ts            # scoreProfile(), trainModel(), evaluateMlAccuracy()
  reverse-etl.ts            # runSync(), runRealtimeDelta()
  partition-manager.ts      # ensureMonthlyPartitions(), pruneOldPartitions()
  source-keys.ts            # createSourceKey(), verifyKey()
  destinations/
    base.ts                 # AudienceDestinationAdapter interface
    meta-audiences.ts
    google-customer-match.ts
    tiktok-audiences.ts
    klaviyo.ts
    mailchimp.ts
    brevo.ts
    webhook.ts

server/routes/
  admin-cdp.ts              # /api/admin/cdp/*
  public-cdp.ts             # /api/public/v1/cdp/*
  storefront-cdp.ts         # /api/storefront/v1/cdp/*

server/scheduler/
  cdp-jobs.ts               # ensureCdpCronJobs() — hourly segment, daily train, nightly sync, partition rollover

client/src/pages/admin/cdp/
  ProfilSok.tsx             # /admin/innsikt/kunder
  ProfilDetalj.tsx          # /admin/innsikt/kunder/:id
  Segmenter.tsx             # /admin/innsikt/segmenter
  SegmentDetalj.tsx         # /admin/innsikt/segmenter/:id
  Destinasjoner.tsx         # /admin/innsikt/destinasjoner
  DestinasjonDetalj.tsx     # /admin/innsikt/destinasjoner/:id
  Prediksjoner.tsx          # /admin/innsikt/prediksjoner
  EventExplorer.tsx         # /admin/innsikt/event-explorer
  MergeKo.tsx               # /admin/innsikt/identity-merge

client/src/components/admin/cdp/
  SegmentBuilder.tsx        # drag-drop dnd-kit
  FilterBlokk.tsx
  LiveCountPanel.tsx
  DestinasjonAdapterForm.tsx
  ModellHelseKort.tsx
  EventTimeline.tsx

packages/cdp-sdk-js/
  src/index.ts              # cdp.identify/track/page/group
  src/transport.ts          # batch + retry
  src/storage.ts            # localStorage buffer
```

**Kjerne-signaturer:**

```ts
// server/services/cdp/ingest.ts
export interface IngestPayload {
  type: CdpEventType;
  eventName: string;
  anonymousId?: string | null;
  profileId?: string | null;
  identifiers?: Partial<Record<IdentityLinkType, string>>;
  properties?: Record<string, unknown>;
  context?: Record<string, unknown>;
  occurredAt?: string;
}
export interface IngestResult { eventId: string; profileId: string | null; deduped: boolean }
export async function ingestEvent(
  tenantId: string,
  frontId: string | null,
  payload: IngestPayload,
  idempotencyKey?: string,
): Promise<IngestResult>;

// server/services/cdp/identity-resolver.ts
export async function resolveProfile(
  tenantId: string,
  identifiers: Partial<Record<IdentityLinkType, string>>,
): Promise<UnifiedProfile>;
export async function mergeProfiles(
  survivingId: string,
  mergedId: string,
  reason: string,
  source: "auto:email" | "auto:phone" | "auto:probabilistic" | "manual",
  actorUserId: string | null,
): Promise<UnifiedProfile>;
export async function proposeProbabilistic(
  tenantId: string,
  windowHours?: number,
): Promise<{ inspected: number; enqueued: number }>;

// server/services/cdp/segments.ts
export interface SegmentDefinition {
  op: "and" | "or" | "not";
  filters: Array<SegmentFilter | SegmentDefinition>;
}
export type SegmentFilter =
  | { kind: "trait"; key: string; op: "eq" | "neq" | "contains" | "exists" | "not_exists"; value?: string }
  | { kind: "event"; eventName: string; op: "count_gte" | "count_lt" | "last_within_days" | "last_before_days"; value: number; withinDays?: number }
  | { kind: "computed"; key: string; op: "eq" | "gt" | "lt"; value: number | string }
  | { kind: "prediction"; model: CdpPredictionModel; op: "gt" | "lt"; value: number }
  | { kind: "membership"; segmentId: string };
export async function previewSegment(
  tenantId: string,
  definition: SegmentDefinition,
  limit?: number,
): Promise<{ count: number; sampleProfileIds: string[]; topTraits: Array<{ key: string; value: string; count: number }> }>;
export async function recomputeMembership(segmentId: string): Promise<{ added: number; removed: number; total: number }>;

// server/services/cdp/destinations/base.ts
export interface AudienceDestinationAdapter {
  type: CdpDestinationType;
  validateSettings(settings: Record<string, unknown>): { ok: boolean; errors?: string[] };
  testConnection(dest: CdpDestination): Promise<{ ok: boolean; message?: string }>;
  pushBatch(dest: CdpDestination, members: ResolvedMember[], action: "add" | "remove"): Promise<{ accepted: number; rejected: number; errors: Array<Record<string, unknown>> }>;
}
export interface ResolvedMember {
  profileId: string;
  email?: string;        // SHA-256 i adapter, ikke her
  phoneE164?: string;
  externalId?: string;
  traits: Record<string, unknown>;
}

// server/services/cdp/predictions.ts
export async function scoreProfile(
  tenantId: string,
  profileId: string,
  model: CdpPredictionModel,
): Promise<CdpPrediction>;
export async function trainModel(
  tenantId: string,
  model: CdpPredictionModel,
): Promise<{ artifactId: string | null; reason: "ok" | "insufficient_data" | "no_change" }>;
```

## API-endepunkter

### Public ingest (krever tenant-API-nøkkel eller `mc_pk_*` source-key)

| Metode | Path | Request | Response |
|---|---|---|---|
| POST | `/api/public/v1/cdp/track` | `{ type, eventName, anonymousId?, profileId?, identifiers?, properties?, context?, occurredAt? }` + `Idempotency-Key` | `{ eventId, profileId, deduped }` |
| POST | `/api/public/v1/cdp/identify` | `{ identifiers, traits }` | `{ profileId, version }` |
| POST | `/api/public/v1/cdp/page` | `{ anonymousId, name, properties }` | `{ eventId }` |
| POST | `/api/public/v1/cdp/group` | `{ profileId, groupId, traits }` | `{ ok }` |
| POST | `/api/public/v1/cdp/batch` | `{ events: IngestPayload[] }` (max 100) | `{ accepted, rejected, errors[] }` |

### Storefront (per-front, `mc_aid`-cookie eller session-token)

| Metode | Path | Request | Response |
|---|---|---|---|
| GET | `/api/storefront/v1/cdp/profile/me` | — | `{ profileId, segments: string[], traits: { firstName?, primaryEmail?: masked } }` |
| GET | `/api/storefront/v1/cdp/segments/me` | — | `{ segments: string[] }` |
| POST | `/api/storefront/v1/cdp/predict` | `{ model: "churn"\|"clv"\|"next_purchase" }` | `{ score, outcome, modelVersion, computedAt }` |
| POST | `/api/storefront/v1/cdp/track` | (delegerer til public ingest) | `{ eventId }` |

### Admin (`/api/admin/cdp/*`, krever `requireAdmin` + `req.tenantContext`)

| Metode | Path | Request | Response |
|---|---|---|---|
| GET | `/api/admin/cdp/profiles?q=...` | query: e-post/telefon/navn | `{ profiles: UnifiedProfile[], total }` |
| GET | `/api/admin/cdp/profiles/:id` | — | `{ profile, identityLinks[], events[50], predictions[], segments[] }` |
| POST | `/api/admin/cdp/profiles/merge` | `{ survivingId, mergedId, reason }` | `{ profile }` |
| POST | `/api/admin/cdp/profiles/:id/split` | `{ mergeLogId }` | `{ restored: UnifiedProfile }` |
| GET | `/api/admin/cdp/identity-merge-candidates` | `?status=pending` | `{ candidates[] }` |
| POST | `/api/admin/cdp/identity-merge-candidates/:id/decide` | `{ decision: "accept"\|"reject" }` | `{ ok }` |
| GET | `/api/admin/cdp/segments` | — | `{ segments[] }` |
| POST | `/api/admin/cdp/segments` | `InsertCdpSegment` | `{ segment }` |
| POST | `/api/admin/cdp/segments/preview` | `{ definition }` | `{ count, sampleProfileIds[], topTraits[] }` |
| GET | `/api/admin/cdp/segments/:id/members?cursor=` | — | `{ members[], nextCursor }` |
| POST | `/api/admin/cdp/segments/:id/rebuild` | — | `{ added, removed, total }` |
| GET | `/api/admin/cdp/destinations` | — | `{ destinations[] }` (uten `credentials`) |
| POST | `/api/admin/cdp/destinations` | `InsertCdpDestination` | `{ destination }` |
| POST | `/api/admin/cdp/destinations/:id/test` | — | `{ ok, message }` |
| POST | `/api/admin/cdp/destinations/:id/sync` | `{ trigger: "manual" }` | `{ syncId }` |
| GET | `/api/admin/cdp/destinations/:id/syncs` | — | `{ syncs: CdpDestinationSync[] }` |
| GET | `/api/admin/cdp/event-schemas` | — | `{ schemas[] }` |
| PUT | `/api/admin/cdp/event-schemas/:eventName` | `{ schemaJson, status }` | `{ schema }` |
| GET | `/api/admin/cdp/events?eventName=&from=&to=&profileId=` | — | `{ events[], nextCursor }` |
| POST | `/api/admin/cdp/events/replay` | `{ from, to, filter, targetEnvironment: "staging" }` | `{ jobId }` |
| GET | `/api/admin/cdp/predictions/:model/health` | — | `{ runs[], accuracyHistory[] }` |
| POST | `/api/admin/cdp/predictions/:model/train` | — | `{ artifactId, reason }` |
| GET | `/api/admin/cdp/source-keys` | — | `{ keys[] }` (secret bare ved create) |
| POST | `/api/admin/cdp/source-keys` | `{ name, frontId?, scopes[] }` | `{ publicKey, secret }` |

Alle muterende endepunkter krever `Idempotency-Key` (samme mønster som BaaS / Tripletex). Permissions: tenant_owner / org_admin har full tilgang; `operator` kan se profil + segmenter; `read_only` kun GET.

## UI-overflater

Alt under `.admin-nerve-scope`, route-prefix `/admin/innsikt/`. Bruker shadcn/ui + TanStack Query + wouter.

- **`/admin/innsikt/kunder`** — `client/src/pages/admin/cdp/ProfilSok.tsx`. Søkefelt (e-post/tlf/navn), filter (segment, churn-band, RFM), tabell med 25 pr. side, kolonner: Navn, E-post, Siste handling, Total ordre, CLV (formatCurrency), Churn%, Segments-pills.
- **`/admin/innsikt/kunder/:id`** — `ProfilDetalj.tsx`. Tre kolonner: (1) profil-header med identity-links + manual-merge/split, (2) tidslinje (events + ordrer + tickets) — gjenbruker `EventTimeline.tsx`, (3) sidepanel: predictions-kort, segment-membership, computed_attributes, raw traits JSON-viewer.
- **`/admin/innsikt/identity-merge`** — `MergeKo.tsx`. Liste over `identity_merge_candidates` med side-by-side diff-visning (left vs right profil), score-breakdown pr. signal, godkjenn/avvis-knapp.
- **`/admin/innsikt/segmenter`** — `Segmenter.tsx`. Liste + "Nytt segment". Hver rad viser member_count, sist bygget, brukt av (flows/destinasjoner).
- **`/admin/innsikt/segmenter/:id`** — `SegmentDetalj.tsx`. Drag-drop `<SegmentBuilder />` (venstre 2/3), `<LiveCountPanel />` (høyre 1/3) som viser count + topp-5 traits + 10 sample-profiler. Knapper: "Lagre", "Bygg på nytt", "Push til destinasjon".
- **`/admin/innsikt/destinasjoner`** — `Destinasjoner.tsx`. Kort-grid pr. destinasjon: type-ikon, navn, segment, status (active/paused/error), siste sync-tidspunkt + medlemmer sendt.
- **`/admin/innsikt/destinasjoner/:id`** — `DestinasjonDetalj.tsx`. Konfig-form (`DestinasjonAdapterForm.tsx` med adapter-spesifikke felter), test-knapp, sync-historikk-tabell, manuell sync-trigger.
- **`/admin/innsikt/prediksjoner`** — `Prediksjoner.tsx`. Pr. modell ett `<ModellHelseKort />` med accuracy-graf (siste 30 d), drift-PSI, scored-count, "Tren nå"-knapp.
- **`/admin/innsikt/event-explorer`** — `EventExplorer.tsx`. Live-stream (websocket `/ws/orb-realtime` med ny channel `cdp:events`), filter på eventName/profileId/from/to, JSON-detaljvisning, "Replay til staging"-knapp.

## Avhengigheter

**Kryss-kategori:**
- **A. BaaS** — public ingest deler API-key-modell og rate-limiting med BaaS-laget.
- **G. Søk + anbefalinger** — anbefalingsmotoren leser `unified_profiles.computedAttributes` + `cdp_predictions` for ranking.
- **B. Multi-channel salg** — audience-eksport pusher segmenter til Meta/Google/TikTok ad-platforms (deler `ad_platform_connections`-credentials).
- **F. Membership** — content-progress-events postes via `/track`.
- **Eksisterende identity-graph** + `customers`/`subscriptions`/`orders` — backfill-jobb speiler RFM + customer-traits inn i `unified_profiles.computedAttributes`.

**Tekniske eksterne:**
- `@dnd-kit/core` (segment-builder, allerede i prosjektet).
- `xxhash-wasm` for raskt anonymousId-fingerprint-hash.
- `bcrypt` (eksisterende) for source-key-secret-hash.
- Node `crypto.subtle` for SHA-256 PII-hash før Meta/Google.
- Meta Marketing API v19+, Google Ads API v17+, TikTok Marketing API v1.3, Klaviyo `revision: 2024-10-15`, Mailchimp v3, Brevo v3.
- `pg-cron` ELLER eksisterende `server/scheduler` — vi velger sistnevnte for å holde stack-en homogen.

## Sprint 0

### S0-1. Månedlig partisjonering av `cdp_events` (3 d)

- Migrer `cdp_events` til `PARTITION BY RANGE (occurred_at)`. Pre-script kopierer rader til ny parent.
- Skriv `server/services/cdp/partition-manager.ts` med `ensureMonthlyPartitions(monthsAhead=3)` + `pruneOldPartitions(retentionMonths=25)`.
- Registrer partisjons-meta i ny `cdp_partitions_registry` Drizzle-tabell (destruktiv-drift-guard).
- Akseptanse:
  1. `cdp_events` er partitioned parent, og `\d+ cdp_events` viser månedlige child-tabeller.
  2. Boot-script oppretter kommende 3 måneder idempotent.
  3. Eksisterende `INSERT`-paths fungerer uendret (route via parent).
  4. `npm run db:check-drift` kjører grønt.
- Filer: `shared/schema/cdp.ts`, `server/services/cdp/partition-manager.ts`, `server/index.ts`, `migrations/`.

### S0-2. JS-SDK MVP (`packages/cdp-sdk-js`) (3 d)

- Ny workspace-pakke. `cdp.identify/track/page/group` + auto-batching + `mc_aid`-cookie.
- Bundle som UMD + ESM via `tsup`. Storefront-server injecter `<script src="/sdk/cdp.js">` per feature-flag.
- Akseptanse:
  1. Pakke bygger og publiseres internt under `/public/sdk/cdp.js`.
  2. `cdp.track("test")` på Ditt Produkt-storefront landet i `cdp_events` med riktig `tenantId`/`frontId`.
  3. Offline-queue tester: events buffres når `navigator.onLine === false` og flushes ved reconnect.
  4. Idempotency-Key sendes pr. batch.
- Filer: `packages/cdp-sdk-js/`, `server/storefront-server.ts`, `server/routes/public-cdp.ts`.

### S0-3. Public ingest-route + source-keys (2 d)

- `server/routes/public-cdp.ts` med `POST /track|identify|page|group|batch`.
- `cdp_source_keys`-tabell + `verifyKey()`-middleware.
- Idempotens-tabell `cdp_ingest_idempotency` med 24 t TTL-cleanup-jobb.
- Akseptanse:
  1. Ukjent key → 401. Korrekt key → 202 + eventId.
  2. Dobbel POST med samme `Idempotency-Key` returnerer samme eventId.
  3. Rate-limit: 1000 req/min pr. key (returner 429 over).
  4. Tenant-isolasjon verifisert: key A kan ikke skrive til tenant B.
- Filer: `server/routes/public-cdp.ts`, `server/services/cdp/source-keys.ts`, `server/services/cdp/ingest.ts`, `shared/schema/cdp.ts`.

### S0-4. Probabilistisk identity-resolver (kandidat-kø) (3 d)

- Implementer `proposeProbabilistic()` + `scoreCandidate()`.
- Nattlig cron i `cdp-jobs.ts` som scanner siste 24 t events og foreslår par.
- Akseptanse:
  1. Tabell `identity_merge_candidates` opprettet via Drizzle.
  2. Cron kjører idempotent og dedup-er via uniqueIndex.
  3. Score ≥ 70 ⇒ auto-merge (skriv til `identity_merge_log` med `source='auto:probabilistic'`).
  4. Admin kan se kø + accept/reject.
- Filer: `shared/schema/cdp.ts`, `server/services/cdp/identity-probabilistic.ts`, `server/scheduler/cdp-jobs.ts`, `client/src/pages/admin/cdp/MergeKo.tsx`.

### S0-5. Segment-preview-endpoint + planner-guard (2 d)

- `POST /api/admin/cdp/segments/preview` med `previewSegment()` og `estimateRowsScanned()`.
- Avvis segmenter som vil scanne > 5M rader (`{ error: "segment_too_broad", estimatedRows }`).
- Akseptanse:
  1. Preview returnerer count + 10 sample + topp-5 traits innen 1.5 s P95.
  2. Bredt segment (`{ trait: exists primaryEmail }`) avvises med tydelig melding.
  3. Definisjon-validering avviser nesting > 5 dyp.
  4. `tenantContext` filtrerer scope automatisk.
- Filer: `server/services/cdp/segments.ts`, `server/services/cdp/segment-planner.ts`, `server/routes/admin-cdp.ts`.

### S0-6. Drag-drop segment-builder (3 d)

- `client/src/components/admin/cdp/SegmentBuilder.tsx` med `@dnd-kit/core`.
- Live-count via TanStack Query + `useDebouncedValue` (500 ms).
- Akseptanse:
  1. Bruker kan dra trait/event/computed/prediction-blokker inn i AND/OR/NOT-tre.
  2. Live count oppdateres innen 1 s etter siste edit.
  3. Lagre/oppdatering kaller `POST/PUT /segments` og scheduler første rebuild.
  4. UI sjekket i Ditt Produkt-tenant + Ditt Selskap-tenant uten cross-leak.
- Filer: `client/src/pages/admin/cdp/SegmentDetalj.tsx`, `client/src/components/admin/cdp/SegmentBuilder.tsx`, `client/src/components/admin/cdp/FilterBlokk.tsx`, `client/src/components/admin/cdp/LiveCountPanel.tsx`.

### S0-7. Meta + Google reverse-ETL adapters (3 d)

- `meta-audiences.ts` + `google-customer-match.ts` mot `AudienceDestinationAdapter`.
- SHA-256 PII-hashing i adapter-laget. Batch 10 000.
- `cdp_destination_syncs` skrives pr. kjøring.
- Akseptanse:
  1. `POST /destinations/:id/test` returnerer `{ ok }` med ekte token.
  2. Manuell sync mot Meta sandbox-audience legger > 0 medlemmer.
  3. Suppression-liste filtrerer (telles i `members_suppressed`).
  4. Idempotency: re-kjøring av samme sync-batch dobbel-skriver ikke.
- Filer: `server/services/cdp/destinations/{base,meta-audiences,google-customer-match}.ts`, `server/services/cdp/reverse-etl.ts`, `server/routes/admin-cdp.ts`.

### S0-8. Personalization-API skeleton (2 d)

- `server/routes/storefront-cdp.ts` med `/profile/me`, `/segments/me`, `/predict`.
- `SharedCache`-keys: `cdp:segments:<profileId>` (TTL 60 s) + invalidering ved membership-endring (postgres-notify).
- Akseptanse:
  1. Storefront kan kalle `/segments/me` med session-cookie og få aktive segment-id-er innen 80 ms P95.
  2. Cache-hit-rate > 90 % etter warm-up.
  3. Feature-flag `cdp_predict` styrer 404 vs 200.
  4. Cross-tenant lekkasje testet og avvist.
- Filer: `server/routes/storefront-cdp.ts`, `server/cache/shared-cache.ts`, `shared/contracts/storefront-v1.ts`.

## Milepæler

| Milepæl | Innhold | Estimat |
|---|---|---|
| **MVP** (S0 fullført) | Partitioned event-stream + JS-SDK + public ingest + probabilistisk merge-kø + segment-preview + drag-drop builder + Meta/Google reverse-ETL + personalization-API | 5 uker |
| **V1** | Klaviyo + Mailchimp + Brevo + TikTok-adaptere; realtime delta-sync; event-explorer med live-stream; Unified Profile API utvidet; merge/split-UI | 4 uker |
| **V2** | Predictive scoring (churn + CLV + next_purchase) GA inkl. trening, drift-overvåking, accuracy-history, "Tren nå"-knapp; best_channel + best_send_time; webhook-destinasjon + signed payloads | 4 uker |
| **V3** | Husholdnings-graf; replay-til-staging; schema-registry-håndhevelse (hard reject for ukjente keys i `status='locked'`); ClickHouse-tier (write-through fra `cdp_events`); audit + GDPR DSR helpers | 4 uker |

## Risiko + åpne valg

1. **Partisjonerings-migrasjon på live `cdp_events`** — ALTER TABLE for å gjøre eksisterende tabell partitioned er ikke trivielt i Postgres. **Tiltak**: kopier rows til ny `cdp_events_partitioned`, swap navn i én transaksjon, kjør i lavtrafikk-vindu med `ALLOW_DESTRUCTIVE_DB_PUSH=1`. **Fallback**: hold flat tabell + cron-pruning til volumet rettferdiggjør migreringen.
2. **Probabilistisk merge → falsk positiv** — feil merge kan eksponere e-post mellom kunder. **Tiltak**: terskel 70 + manuell review-kø for 50–69. Logg alle auto-merger med `feature_snapshot` for full rollback. Probabilistisk er **opt-in pr. tenant** via `tenant_settings.cdp_probabilistic_enabled`.
3. **GDPR-sletting** — DSR må slette profil + alle events + suppression-liste + queued realtime sync-rows + remote audience-pushes (Meta/Google har egne delete-API-er). **Tiltak**: en `purgeProfile(profileId)`-funksjon som transactionally sletter alt + skriver `gdpr_deletions`-rad + scheduler "send delete to destinations"-jobb.
4. **PII-hashing-feil** — å sende råe e-poster til Meta/Google bryter ToS og GDPR. **Tiltak**: hashing skjer alltid i adapter-laget, aldri i `ResolvedMember` (typen har `email` som klartekst, men `pushBatch` MÅ hashe). Lint-regel + integration-test verifiserer ingen utgående HTTP inneholder klartekst-e-post.
5. **Skalering forbi 100M events** — Postgres B-tree-indexer på `cdp_events_profile_occurred_idx` blir trege > 1 TB. **Tiltak**: design partisjonering riktig fra start; planlegg ClickHouse-skygge i V3 (write-through med `cdp_events_clickhouse_buffer`-kø).
6. **Source-key-lekkasje fra storefront** — `mc_pk_*` ligger i HTML / browser, kan misbrukes. **Tiltak**: keys er kun `track/identify/page/group`-scopet (ingen lese-tilgang). Rate-limit pr. key + per-IP. Ingen secret følger med public key (secret kreves bare for server-side keys).
7. **Segment-builder DoS** — bruker kan lage definisjon som scanner alle events. **Tiltak**: planner-guard (S0-5) med 5M-rad-tak; preview-endpoint cacher i 30 s pr. (tenant, definition-hash) for å unngå spam.
8. **Cross-tenant identity-bleed** — to tenanter med samme e-post må aldri merges. **Tiltak**: `identity_links_tenant_unique_idx` (allerede), pluss invariant-test: `mergeProfiles` rejecter hvis `survivingProfile.tenantId !== mergedProfile.tenantId`.
9. **Realtime delta-sync hammer Meta API** — for hver memberhip-endring kan vi bli rate-limited. **Tiltak**: 30 s debounce pr. (destinasjon, profil) i `cdp_realtime_sync_queue` + per-destinasjon token-bucket (Meta tillater ~200 req/s).

## Performance / skaleringsbudsjett

**Latens-mål:**

| Endpoint | P50 | P95 | P99 |
|---|---|---|---|
| `POST /api/public/v1/cdp/track` (single) | 25 ms | 80 ms | 200 ms |
| `POST /api/public/v1/cdp/batch` (100 events) | 80 ms | 250 ms | 600 ms |
| `GET /api/storefront/v1/cdp/segments/me` (warm cache) | 15 ms | 80 ms | 150 ms |
| `GET /api/storefront/v1/cdp/segments/me` (cold) | 60 ms | 180 ms | 400 ms |
| `POST /api/admin/cdp/segments/preview` | 400 ms | 1.5 s | 3 s |
| `POST /api/admin/cdp/segments/:id/rebuild` (1M profiles) | 30 s | 90 s | 180 s |
| `POST /api/admin/cdp/destinations/:id/sync` (50k members → Meta) | 12 s | 30 s | 60 s |

**Throughput:**
- Ingest: 2 000 events/s sustained pr. node (3-node cluster ⇒ 6 000/s peak), 20 000/s burst med batch.
- Realtime sync-kø: 500 deltas/s pr. destinasjon (Meta-token-bucket).
- Daily training: 50 tenants × 5 modeller = 250 model-runs/natt, < 4 t total via paralellisering (8 workers).

**Lagrings-vekst-prognose** (Hefner Holdings + 20 SaaS-tenants):

| Tabell | Rader / dag | Bytes / rad | Vekst / mnd | Vekst / år | Strategi |
|---|---|---|---|---|---|
| `cdp_events` | 5M | ~700 | ~100 GB | ~1.2 TB | Månedlig partisjon, 25 mnd retention, tier til ClickHouse i V3 |
| `cdp_segment_memberships` | 30M (rebuilt daily, men opphav er ~3M aktive) | ~80 | ~7 GB | ~85 GB | Truncate + insert pr. rebuild, INDEX på (segmentId, profileId) |
| `cdp_predictions` | 100k UPSERT/dag | ~600 | ~2 GB | ~25 GB | UPSERT på (profileId, model) ⇒ flat, ingen vekst-eksplosjon |
| `cdp_destination_syncs` | 1k | ~1500 | ~45 MB | ~550 MB | 12 mnd retention, månedlig prune-jobb |
| `cdp_realtime_sync_queue` | < 100k aktiv | ~250 | < 1 GB live | n/a | TTL 7 d på processed_at IS NOT NULL |
| `cdp_ingest_idempotency` | 5M | ~150 | ~22 GB live | n/a | 24 t TTL hard-prune |
| `unified_profiles` | +5k/dag | ~1200 | ~180 MB | ~2.2 GB | Vokser linjært med kunde-base, ikke event-volum |
| `identity_links` | +15k/dag | ~200 | ~90 MB | ~1.1 GB | Lavt volum, OK |
| `cdp_model_artifacts` | < 100/år | ~50 KB | ~5 MB | ~50 MB | Hold alle, brukes til rollback |
| `identity_merge_candidates` | +500/dag | ~400 | ~6 MB | ~75 MB | 30 d auto-expire på `pending` |

**Ressurs-tak:**
- Postgres-instans (cdp-dedikert read-replika i V2): 32 vCPU / 128 GB RAM / 4 TB NVMe.
- Worker-pool (cdp-jobs): 8 Node.js-workere, hver 2 vCPU / 2 GB.
- ClickHouse (V3): 3-node cluster, 16 vCPU / 64 GB / 8 TB hver — write-through fra `cdp_events` via Kafka eller `pg_kafka_fdw`-bro.

**Cache-budsjett (`SharedCache` over `postgres-notify`):**
- `cdp:segments:<profileId>` — 5M keys × 200 bytes = ~1 GB (process-local LRU, evict ved 80 % heap).
- `cdp:profile:<id>` (V1) — TTL 30 s, samme størrelses-orden.
- Invalidering propageres via `LISTEN cache_invalidate` ⇒ < 100 ms cross-process konsistens.
