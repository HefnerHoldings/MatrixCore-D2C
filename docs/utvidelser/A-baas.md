# A. Backend-as-a-Service

## Status pr. mai 2026

**Levert (MVP-1 + MVP-2 + OAuth/webhooks — Task #2860):**
- Public REST `/api/v1/*` for orders/products/customers/inventory/webhooks med cursor-paginering, sparse fields, RFC 7807 og `Idempotency-Key`.
- API-nøkler (`mck_live_…`/`mck_test_…`) med scopes, rate-limit, request-audit (`baas_api_audit_log`).
- OAuth 2.0 authorization-code + PKCE + refresh-rotation (replay-detection revokerer hele chainet) + client_credentials + introspection + revocation. Alle grants/refresh/revoke skrives til `audit_logs` (`oauth_grant_code`, `oauth_token_issued`, `oauth_refresh_rotated`, `oauth_refresh_replay`, `oauth_token_revoked`).
- Webhook-subscriptions: tenant-CRUD på `/api/v1/webhooks`, HMAC-SHA256-signering (header `X-Matrixcore-Signature: t=…,v1=…`), retry 5m → 30m → 2h → 6h → 16h, dead-letter, replay, near-threshold-varsel. Admin-mutasjoner audit-loggføres (`baas_webhook_endpoint_created/_updated/_deleted`).
- Utvikler-konsoll i admin (`/admin/utvikler`): API-nøkler, OAuth-klienter, webhooks, leveranser, audit-tidslinje.
- OpenAPI 3.1 på `/api/v1/docs/openapi.json` (Scalar-viewer på `/api/v1/docs`) inkluderer OAuth-endepunktene, webhook-signaturformat og event-katalog.

**Gjenstår:** GraphQL-fasaden, WordPress-plugin, drop-in JS-bundle, mobile device-registry, anbefalingsmotor — tracked som egne tasks.

## Mål + verdi

Gjør MatrixCORE til et **API-først plattform** der enhver frontend (web, mobil-app, kiosk, POS, smart-TV, eller en SaaS-kundes eget system) kan bygges på vår backend. A er fundamentet alle de andre kategoriene (B–H) bygger oppå: PIM-syncen i C, channel-bridge i B, segment-push i H, søke-indekseren i G — alle er konsumenter av samme `/api/public/v1`. Verdi: én autoritativ kontrakt, én rate-limit-bro, én audit-strøm, én webhook-leveranse-motor — tenant slipper å gjette hvor data ligger eller hvordan vi versjonerer.

## Funksjoner

### A1. Public REST API (`/api/public/v1/*`)

Ressursorienterte ende­punkter. Førsteversjon dekker `orders`, `customers`, `products`, `subscriptions`, `inventory`, `articles`, `webhooks`, `events`. Krav:

- **Cursor-paginering**: `?cursor=<opaque>&limit=50` (max 200). Cursor er base64 av `(sort_key, id)` — stabile på `created_at desc, id desc`.
- **Filtre**: `?filter[status]=paid&filter[created_at][gte]=2026-01-01T00:00:00Z` parses av en felles `parseFilter`-helper som håndhever whitelistede operatorer pr. ressurs (`eq|in|gte|lte|like`).
- **Sparse fieldsets**: `?fields=id,total_minor,customer.id`.
- **Expand**: `?expand=customer,line_items.product` — server limiterer dybde til 2 og bredde til 5 relasjoner.
- **Feilformat**: RFC 7807 (`application/problem+json`). Felter: `type`, `title`, `status`, `detail`, `instance`, `request_id`, `errors[]` (Zod-issue-mapping).
- **Versjonering**: path-versjon (`/v1`, senere `/v2`). `Sunset`/`Deprecation`-headere når v1 trekkes.

### A2. GraphQL API (`/api/public/v1/graphql`)

Bygges på `graphql-yoga` (lett, kompatibel med Express, plugin-arkitektur). Krav:

- **Schema-first**: `server/api-public/graphql/schema.graphql` skrevet manuelt; resolvers genereres typesikkert via `@graphql-codegen` mot Drizzle-typer.
- **Persisted queries i prod**: klienten sender bare `?queryHash=<sha256>`. Tabell `baas_persisted_queries` (eksisterer). I `dev`/`test` aksepteres rå queries med `Yoga`-introspection på.
- **DataLoader pr. request** for `customer`, `product`, `brand`, `front` for å eliminere N+1.
- **Cost-budget**: max 1 000 felt-resolver-kall pr. query (telles av `@graphql-yoga/plugin-block-field-suggestions` + egen `cost-analysis`-plugin). Avvis med `420 Enhance Your Calm`.
- **Subscriptions** kjøres som SSE via `graphql-yoga`s built-in SSE-transport — samme bus som A3.

### A3. WebSocket / SSE-feed for sanntid (`/api/public/v1/realtime`)

To transporter, samme intern bus:

- **WebSocket** på `/api/public/v1/realtime/ws` med kanaler `orders`, `inventory`, `notifications`, `fraud` (jf. `BAAS_REALTIME_CHANNELS`). Auth via `Sec-WebSocket-Protocol: bearer,<token>`-handshake.
- **SSE** på `/api/public/v1/realtime/sse?channels=orders,inventory` for klienter uten WS.
- **Cross-process bro**: `paymentEventBus` (Postgres LISTEN/NOTIFY på kanalen `baas_realtime`) fanner ut til alle Node-instanser. Samme transport som `CACHE_TRANSPORT=postgres-notify`.
- **Per-tenant filter**: hver socket holder `tenantId + scopes`; dispatcher slipper bare igjennom events der `event.tenantId === socket.tenantId` OG nødvendig scope er innvilget.
- **Backpressure**: WS-buffer max 256 meldinger; full buffer ⇒ disconnect med `policy_violation`. Klient må reconnecte og evt. backfille via REST.

### A4. OAuth 2.0 for tredjeparts-apper

Bygger på `baas_oauth_clients`/`_authorizations`/`_tokens` (eksisterer). Egen implementasjon (vi har auth-laget) — ingen ekstern IdP.

- **Authorization Code + PKCE** for offentlige klienter (mobil/SPA).
- **Client Credentials** for server-til-server.
- **Refresh token rotation**: hver bruk ruller refresh-tokenet og setter `parent_token_id` på neste rad. Replay av et brukt refresh-token revoker hele kjeden + skriver `audit_logs` med `action=oauth_refresh_replay`.
- **Token-introspection**: `POST /api/public/v1/oauth/introspect` (RFC 7662) med basic-auth (klient-id + secret).
- **Scopes** (jf. `BAAS_SCOPES`): `orders:read|write`, `products:read|write`, `customers:read|write`, `inventory:read|write`, `webhooks:read|write`, samt nye `subscriptions:read|write`, `analytics:read`.
- **Tenant-eier ser tilkoblede apper** under `/admin/utvikler/oauth-apper` med "tilbakekall"-knapp.

### A5. Webhook-system for tenanter (utgående events)

Tabeller `baas_webhook_endpoints` og `baas_webhook_deliveries` (eksisterer). Mønster lånt fra `server/routes/webhooks/marketplace/bambuser` (HMAC-SHA256 over `${timestamp}.${body}` med `x-matrixcore-signature: t=<unix>,v1=<hex>`).

- **Event-typer**: hele `BAAS_EVENT_TYPES` + utvidelser (`subscription.cancelled`, `payment.failed`, `webhook.test`).
- **Tenant-konfig**: URL + secret + event-filter + `enabled`. `event_types: ['*']` = alt.
- **Retry-policy**: 1m, 5m, 30m, 2h, 12h, 24h (6 forsøk). Etter siste forsøk ⇒ `dead_letter`. 10 påfølgende `dead_letter` ⇒ `enabled=false` med `disabled_reason="auto_disabled_after_10_failures"`.
- **Dispatcher** kjøres som scheduler-job hvert 15. sek + reaktivt via `paymentEventBus.notify('baas_webhook_due')` når `nextRetryAt` er nær.
- **Replay-arkiv**: 30 dagers historikk; "send på nytt"-knapp i UI lager ny `baas_webhook_deliveries`-rad med samme `eventId` (men nytt `attempt`-sett, så unique-indeksen `(endpoint_id, event_id)` må re-vurderes — løsning: `replay`-rader skriver ny `eventId = original_event_id + ':replay-' + ts`).
- **Signering-dokument**: gjenbrukbar npm-pakke `@matrixcore/webhook-verify` (bygges senere).

### A6. Idempotency-keys på alle muterende endepunkter

Header `Idempotency-Key: <uuid>` påkrevd for `POST`/`PUT`/`PATCH`/`DELETE` på `/api/public/v1/*`.

- Server lagrer `(tenant_id, key, request_hash, response_status, response_body)` i `baas_idempotency_keys` (eksisterer) i 24t.
- Reuse med samme `request_hash` ⇒ replay cached response (med `Idempotency-Replayed: true`-header).
- Reuse med annet `request_hash` ⇒ `409 Conflict` med problem-detail `idempotency_key_reuse_conflict`.
- Mønster speiler `accounting_sync_log` fra Tripletex (Task #2376).

### A7. Rate-limit + kvoter

Sliding-window i Postgres (jf. `baas_rate_limit_counters`), med Postgres-NOTIFY-bro for cross-instance koordinering.

- **Per API-nøkkel**: `requests_per_minute` (default 600 — overstyres av `baas_api_keys.rate_limit_per_min`).
- **Per tenant-plan**: `tenants.plan` ⇒ `free=60/min, growth=600/min, scale=6000/min, enterprise=∞`.
- **Sliding window**: 10s-buckets (6 buckets pr. minutt) — `INSERT … ON CONFLICT … DO UPDATE SET count = count+1` i samme tx som request-handler. Sum over siste 60s = nåværende rate.
- **Headers**: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` (unix-sek). `429 Too Many Requests` med `Retry-After`.
- **Bro**: en lokal LRU-cache pr. node holder hot-keys; `pg_notify('baas_ratelimit_invalidate', api_key_id)` ved overskridelse triggrer flush hos andre noder.
- **Cleanup-job** sletter buckets eldre enn 5 min (kjøres i `server/scheduler/`).

### A8. Audit + observability

Tabell `baas_api_audit_log` (eksisterer). Hvert kall logges asynkront (fire-and-forget queue).

- Felter: `tenant_id`, `api_key_id`, `method`, `route`, `status`, `latency_ms`, `ip`, `user_agent`, `request_id`, `error_code`.
- Eksponert i admin-UI under `/admin/utvikler/api-aktivitet` (filter pr. nøkkel, status-spann, tidsvindu).
- Push til CDP (kategori H) via Reverse ETL — connector `audit_log → tenant_warehouse`.
- Metrikker: `baas_request_total{tenant,route,status}`, `baas_request_duration_seconds_bucket{...}` ekspanert via `/metrics` (Prometheus).

## Datamodell

Eksisterende tabeller i `shared/schema/baas.ts` dekker fundamentet. Nye tilføyelser (alle med `tenant_id`):

```ts
// shared/schema/baas.ts (utvidelser)

// Hver utstedte event som dispatcheres til 0..N webhook-endepunkter.
// Brukes som "single source of truth" for replay og for realtime-busen.
export const baasEventLog = pgTable("baas_event_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  organizationId: varchar("organization_id"),
  brandId: varchar("brand_id"),
  eventType: text("event_type").notNull(), // matcher BAAS_EVENT_TYPES
  resourceType: text("resource_type").notNull(), // order|customer|product|...
  resourceId: text("resource_id").notNull(),
  payload: jsonb("payload").notNull(),
  // Stable id som dispatcher bruker som dedupe-nøkkel pr. endpoint.
  dedupKey: text("dedup_key").notNull(),
  emittedAt: timestamp("emitted_at").defaultNow().notNull(),
}, (t) => [
  index("baas_event_log_tenant_idx").on(t.tenantId, t.emittedAt.desc()),
  index("baas_event_log_type_idx").on(t.eventType, t.emittedAt.desc()),
  uniqueIndex("baas_event_log_dedup_uq").on(t.tenantId, t.dedupKey),
]);

// Plan-kvoter (separat fra tenants.plan så vi kan endre uten migrasjon).
export const baasPlanQuotas = pgTable("baas_plan_quotas", {
  plan: text("plan").primaryKey(),
  rpmDefault: integer("rpm_default").notNull(),
  rpdDefault: integer("rpd_default").notNull(),
  webhookEndpointsMax: integer("webhook_endpoints_max").notNull(),
  oauthClientsMax: integer("oauth_clients_max").notNull(),
  // Pris pr. 1M extra requests, lagret i ØRE.
  overageRatePerMillionOre: integer("overage_rate_per_million_ore").notNull().default(0),
});

// Kvote-forbruk pr. tenant pr. dag (for fakturering av overage).
export const baasUsageDaily = pgTable("baas_usage_daily", {
  tenantId: varchar("tenant_id").notNull(),
  day: text("day").notNull(), // YYYY-MM-DD
  requestCount: integer("request_count").notNull().default(0),
  webhookDeliveryCount: integer("webhook_delivery_count").notNull().default(0),
  realtimeMessagesOut: integer("realtime_messages_out").notNull().default(0),
  computedOverageOre: integer("computed_overage_ore").notNull().default(0),
}, (t) => [
  uniqueIndex("baas_usage_daily_pk").on(t.tenantId, t.day),
]);

// Navngitte realtime-abonnementer (for SSE-resume-from-id).
export const baasRealtimeSubscriptions = pgTable("baas_realtime_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  apiKeyId: varchar("api_key_id"),
  oauthTokenId: varchar("oauth_token_id"),
  channels: text("channels").array().notNull(),
  lastEventId: varchar("last_event_id"),
  connectedAt: timestamp("connected_at").defaultNow().notNull(),
  disconnectedAt: timestamp("disconnected_at"),
}, (t) => [
  index("baas_realtime_sub_tenant_idx").on(t.tenantId),
]);
```

Eksisterende tabeller (allerede i skjemaet — destruktiv-drift-guard krever at de aldri lever utenfor Drizzle):

- `baas_api_keys` — tenant-scoped, prefix + hash, scopes, `rate_limit_per_min` override, `environment` (live|test).
- `baas_webhook_endpoints` / `_deliveries` — leveranse-historikk med retry-state og dedupe-unique på `(endpoint_id, event_id)`.
- `baas_api_audit_log` — strukturert trafikk-log.
- `baas_idempotency_keys` — PK `(tenant_id, key)`, 24t TTL.
- `baas_rate_limit_counters` — sliding-window buckets pr. `(api_key_id, window_start)`.
- `baas_oauth_clients` / `_authorizations` / `_tokens` — full OAuth-flyt med PKCE og refresh-rotation.
- `baas_persisted_queries` — `(tenant_id, hash)` ⇒ GraphQL-query-streng.

## Kode-arkitektur

```
server/api-public/
  index.ts                     # mounter alle subroutes på /api/public/v1
  middleware/
    auth-resolver.ts           # API-key ELLER OAuth bearer → AuthContext
    scope-check.ts             # håndhever scope-listen pr. endpoint
    rate-limit.ts              # sliding window (Postgres + LRU + NOTIFY)
    idempotency.ts             # før-handler hash + etter-handler cache
    request-id.ts              # X-Request-Id (uuid v7)
    problem-json.ts            # error-formatter (RFC 7807)
    audit-logger.ts            # async fire-and-forget til baas_api_audit_log
  routes/
    orders.ts
    customers.ts
    products.ts
    subscriptions.ts
    inventory.ts
    articles.ts
    webhooks.ts                # tenant CRUD på egne webhooks
    events.ts                  # GET /events (siste 100 fra baas_event_log)
  oauth/
    authorize.ts               # GET/POST /oauth/authorize
    token.ts                   # POST /oauth/token (alle grant_types)
    introspect.ts              # POST /oauth/introspect
    revoke.ts                  # POST /oauth/revoke
    pkce.ts                    # S256 verifier
    rotation.ts                # refresh-token rotation + replay-detection
  graphql/
    server.ts                  # graphql-yoga setup
    schema.graphql             # SDL
    resolvers/                 # ressurs-vise resolver-filer
    dataloaders.ts             # per-request loaders
    persisted.ts               # query-hash registry
    cost-analysis.ts           # query-kostnad
  realtime/
    ws.ts                      # WebSocket-server (samme http-server)
    sse.ts                     # SSE-handler
    bus.ts                     # paymentEventBus-bridge for baas_realtime
  openapi.ts                   # auto-generert spec fra Zod-schemas
  problem-types.ts             # canonical RFC-7807 type-URLs

server/services/
  baas/
    event-emitter.ts           # emitBaasEvent({tenantId, type, ...})
    webhook-dispatcher.ts      # cron + reactive worker
    webhook-signing.ts         # HMAC-SHA256, samme format som bambuser
    idempotency-store.ts       # get/put + GC
    rate-limiter.ts            # sliding-window logikk
    plan-quota.ts              # plan ⇒ kvote-resolver
    usage-aggregator.ts        # daglig roll-up til baas_usage_daily

shared/schema/
  baas.ts                      # eksisterende + nye tabeller fra Datamodell
  baas-events.ts               # event-payload Zod-skjemaer pr. eventType

shared/contracts/
  public-v1.ts                 # Zod-kontrakt for /api/public/v1 (analogt til storefront-v1.ts)

client/src/pages/admin/
  utvikler/
    ApiNokler.tsx              # /admin/utvikler/api-nokler
    OAuthApper.tsx             # /admin/utvikler/oauth-apper
    Webhooks.tsx               # /admin/utvikler/webhooks
    WebhookLeveranser.tsx      # /admin/utvikler/webhooks/:id/leveranser
    ApiAktivitet.tsx           # /admin/utvikler/api-aktivitet
    ApiDok.tsx                 # /admin/utvikler/api-dok (Scalar-viewer)
    EventKatalog.tsx           # /admin/utvikler/event-katalog

client/src/components/admin/utvikler/
  ApiKeyCreateDialog.tsx
  ScopeChecklist.tsx
  WebhookTestSender.tsx
  DeliveryReplayButton.tsx
  RateLimitChart.tsx
  OAuthSecretRotateDialog.tsx
```

Kjerne-funksjons-signaturer:

```ts
// server/api-public/middleware/auth-resolver.ts
export interface PublicAuthContext {
  tenantId: string;
  organizationId: string | null;
  apiKeyId: string | null;       // satt for API-key-auth
  oauthTokenId: string | null;   // satt for OAuth-auth
  userId: string | null;         // satt for authorization_code-grant
  scopes: BaasScope[];
  environment: "live" | "test";
  plan: string;
  rateLimitOverridePerMin: number | null;
}

export function resolvePublicAuth(req: Request): Promise<PublicAuthContext | null>;
export function requireScopes(...scopes: BaasScope[]): RequestHandler;

// server/services/baas/event-emitter.ts
export interface EmitBaasEventInput {
  tenantId: string;
  organizationId?: string | null;
  brandId?: string | null;
  type: BaasEventType;
  resourceType: string;
  resourceId: string;
  payload: unknown;
  dedupKey?: string;
}
export function emitBaasEvent(input: EmitBaasEventInput): Promise<{ eventId: string }>;

// server/services/baas/webhook-dispatcher.ts
export function enqueueDeliveriesForEvent(eventId: string): Promise<number>;
export function processDueDeliveries(maxBatch?: number): Promise<{ delivered: number; failed: number }>;
export function replayDelivery(deliveryId: string): Promise<{ newDeliveryId: string }>;

// server/services/baas/webhook-signing.ts
export function signWebhookBody(secret: string, timestampUnix: number, body: string): string;
export function verifyWebhookSignature(secret: string, header: string, body: string, toleranceSec?: number): boolean;

// server/services/baas/idempotency-store.ts
export function lookupIdempotent(tenantId: string, key: string, requestHash: string):
  Promise<{ status: number; body: unknown | null } | { conflict: true } | null>;
export function saveIdempotent(tenantId: string, key: string, requestHash: string, status: number, body: unknown): Promise<void>;

// server/services/baas/rate-limiter.ts
export function checkAndIncrementRate(apiKeyId: string, perMinLimit: number):
  Promise<{ allowed: boolean; remaining: number; resetAt: Date }>;

// server/api-public/realtime/bus.ts
export interface RealtimeMessage {
  channel: BaasRealtimeChannel;
  tenantId: string;
  eventType: BaasEventType;
  payload: unknown;
  emittedAt: string;
  eventId: string;
}
export function publishToBus(msg: RealtimeMessage): Promise<void>;
export function subscribeBus(handler: (msg: RealtimeMessage) => void): () => void;
```

Adapter-grensesnitt for tenant-installerte hendelses-håndterere (egen "Apps"-arkitektur kommer i V3, men vi designer kontrakten nå):

```ts
// server/services/baas/app-adapter.ts
export interface BaasAppAdapter {
  readonly id: string;
  readonly version: string;
  onEvent(ctx: { tenantId: string; event: BaasEventType }, payload: unknown): Promise<void>;
  healthCheck(): Promise<{ ok: boolean; details?: string }>;
}
```

## API-endepunkter

### Public — `/api/public/v1/*`

| Metode | Path | Scope | Skisse |
|---|---|---|---|
| `GET` | `/orders` | `orders:read` | Query: `cursor?, limit?, filter[*], expand?, fields?` → `{data: Order[], next_cursor: string\|null}` |
| `GET` | `/orders/:id` | `orders:read` | → `Order` (m/ optional expand) |
| `POST` | `/orders` | `orders:write` | Body: `CreateOrderInput` (Zod). Header: `Idempotency-Key`. → `Order` |
| `POST` | `/orders/:id/refunds` | `orders:write` | Body: `{amount_minor, reason, line_ids?}`. Idempotent. → `Refund` |
| `GET` | `/customers` | `customers:read` | Cursor + filter. → `{data: Customer[], next_cursor}` |
| `POST` | `/customers` | `customers:write` | Idempotent. → `Customer` |
| `PATCH` | `/customers/:id` | `customers:write` | Idempotent. → `Customer` |
| `GET` | `/products` | `products:read` | → produktliste |
| `PATCH` | `/inventory/:sku` | `inventory:write` | Body: `{delta?, absolute?}`. Idempotent. → `InventoryRow` |
| `GET` | `/subscriptions` | `subscriptions:read` | → liste |
| `POST` | `/subscriptions/:id/cancel` | `subscriptions:write` | Idempotent. |
| `GET` | `/events` | `events:read` (alias for `webhooks:read`) | Siste 100 events fra `baas_event_log`. |
| `GET` | `/webhooks` | `webhooks:read` | Tenantens egne endpoints. |
| `POST` | `/webhooks` | `webhooks:write` | `{url, secret?, event_types[]}` → endpoint (server kan generere secret). |
| `POST` | `/webhooks/:id/test` | `webhooks:write` | Sender en `webhook.test`-event til endepunktet. |
| `DELETE` | `/webhooks/:id` | `webhooks:write` | Idempotent. |
| `POST` | `/oauth/authorize` | n/a | Authorization-code-flow start (PKCE påkrevd for public). |
| `POST` | `/oauth/token` | n/a | Grant types: `authorization_code`, `refresh_token`, `client_credentials`. |
| `POST` | `/oauth/introspect` | n/a (basic-auth) | RFC 7662. |
| `POST` | `/oauth/revoke` | n/a | RFC 7009. |
| `GET` | `/realtime/sse` | scope pr. kanal | Query: `channels=orders,inventory&last_event_id=...` |
| `GET` | `/realtime/ws` | scope pr. kanal | WebSocket upgrade. |
| `POST` | `/graphql` | scope pr. felt | Body: `{queryHash}` (prod) eller `{query, variables}` (dev). |
| `GET` | `/openapi.json` | n/a (public) | Auto-generert OpenAPI 3.1. |

Alle `POST/PUT/PATCH/DELETE` krever `Idempotency-Key`. Alle responses har `X-Request-Id`, `X-RateLimit-*`.

### Admin — `/api/admin/utvikler/*`

| Metode | Path | Beskrivelse |
|---|---|---|
| `GET` | `/api/admin/utvikler/api-keys` | List tenantens nøkler (uten secret). |
| `POST` | `/api/admin/utvikler/api-keys` | `{name, scopes[], rateLimitPerMin?, environment, expiresAt?}`. Returnerer rå-token EN GANG. |
| `DELETE` | `/api/admin/utvikler/api-keys/:id` | Revoker (sett `revoked_at`). |
| `GET` | `/api/admin/utvikler/oauth-clients` | List klienter. |
| `POST` | `/api/admin/utvikler/oauth-clients` | Opprett (`type`, `redirect_uris[]`, `scopes[]`). |
| `POST` | `/api/admin/utvikler/oauth-clients/:id/rotate-secret` | Roter secret. |
| `DELETE` | `/api/admin/utvikler/oauth-clients/:id` | Revoker + revoker alle tokens. |
| `GET` | `/api/admin/utvikler/webhooks` | List endepunkter + sist-leveranse-status. |
| `POST` | `/api/admin/utvikler/webhooks` | Opprett. |
| `PATCH` | `/api/admin/utvikler/webhooks/:id` | Endre URL/events/enabled. |
| `GET` | `/api/admin/utvikler/webhooks/:id/deliveries` | Paginert leveranse-historikk. |
| `POST` | `/api/admin/utvikler/webhooks/deliveries/:id/replay` | Re-send. |
| `GET` | `/api/admin/utvikler/api-activity` | Filtrert audit-log. |
| `GET` | `/api/admin/utvikler/usage` | Daglig forbruk + overage. |
| `GET` | `/api/admin/utvikler/event-catalog` | Statisk katalog over `BAAS_EVENT_TYPES` + payload-skjema. |

Alle admin-routes går gjennom `tenantScopeMiddleware` og krever `tenant_owner`/`org_admin`/`platform_super_admin` for write, `operator`+ for read.

## UI-overflater

Alle sider er scopet under `.admin-nerve-scope` og rute­mønster `/admin/utvikler/<side>`.

- **`/admin/utvikler/api-nokler`** (`client/src/pages/admin/utvikler/ApiNokler.tsx`)
  Tabell over `baas_api_keys`: navn, prefix, scopes (chips), `environment`-badge, `last_used_at`, status. "Opprett nøkkel"-knapp åpner `ApiKeyCreateDialog` med scope-checklist (`ScopeChecklist`), rate-limit-override-felt og en "kopier én gang"-modal etter create.

- **`/admin/utvikler/oauth-apper`** (`OAuthApper.tsx`)
  Liste over `baas_oauth_clients`. Per rad: type (public/confidential), redirect-URIer, scopes, antall aktive tokens. "Roter secret"-knapp (`OAuthSecretRotateDialog`) som invaliderer gammelt secret etter 24t grace-periode.

- **`/admin/utvikler/webhooks`** (`Webhooks.tsx`)
  Liste over endepunkter: URL, event-filter (chips), `enabled`-toggle, `consecutive_failures`-badge. "Test"-knapp (`WebhookTestSender`) sender `webhook.test`-event og viser respons inline. "Rediger" åpner side-drawer.

- **`/admin/utvikler/webhooks/:id/leveranser`** (`WebhookLeveranser.tsx`)
  Paginert tabell over `baas_webhook_deliveries`: tidsstempel, event-type, status (pending/delivered/failed/dead_letter), HTTP-status, attempt. Klikk rad ⇒ drawer med full payload + response-body. "Send på nytt"-knapp (`DeliveryReplayButton`).

- **`/admin/utvikler/api-aktivitet`** (`ApiAktivitet.tsx`)
  Tre paneler: (1) tidslinje-graf av `requests/min` siste 24t (`RateLimitChart`), (2) topp-routes-tabell, (3) feil-rate pr. status-kode. Filter pr. nøkkel + tidsspann.

- **`/admin/utvikler/event-katalog`** (`EventKatalog.tsx`)
  Statisk side: én rad pr. `BaasEventType` med beskrivelse, payload-skjema (rendret fra Zod), eksempel-JSON, "kopier som curl"-knapp.

- **`/admin/utvikler/api-dok`** (`ApiDok.tsx`)
  Embedded Scalar-viewer som peker på `/api/public/v1/openapi.json`. "Last ned spec"-knapp.

NerveShell-menyen får ny seksjon "Utvikler" (mellom "System" og bunnen) med ikon-id `code` — synlig for `tenant_owner`, `org_admin`, `platform_super_admin`.

## Avhengigheter

**Kryss-kategori:**

- Multi-tenant-fundament (`shared/schema/multi-tenant.ts`, `tenantScopeMiddleware`) er på plass — A bruker det direkte.
- `paymentEventBus` (Postgres LISTEN/NOTIFY) brukes som realtime-bro — krever `CACHE_TRANSPORT=postgres-notify` i prod.
- Audit (`server/audit.ts`) og `audit_logs` brukes til security-events (token-revoke, secret-rotate, OAuth-replay).
- C (PIM/DAM) og B (multi-channel) blir første store konsumenter — koordiner event-typer (`product.*`, `inventory.*`).
- H (CDP) konsumerer `baas_api_audit_log` som Reverse-ETL-kilde.

**Tekniske eksterne (npm):**

- `graphql-yoga` + `graphql` — GraphQL-server.
- `@graphql-tools/schema`, `@graphql-codegen/cli`, `@graphql-codegen/typescript-resolvers`.
- `ws` (allerede inn) — WebSocket.
- `zod-to-openapi` — auto-spec fra Zod.
- `@scalar/express-api-reference` — embedded API-doc-viewer.
- `p-retry` — retry-helper for webhook-dispatcher.
- `nanoid` — request-id (eller uuid v7).

Ingen ekstern OAuth-IdP, ingen Redis (Postgres-NOTIFY dekker MVP–V2-volum).

## Sprint 0

Konkrete oppgaver, hver 1–3 dager, gjennomført i rekkefølge.

### Task A0.1 — Skjema-utvidelser + `tenant_id`-validering på eksisterende BaaS-tabeller

**Beskrivelse:** Legg til `baas_event_log`, `baas_plan_quotas`, `baas_usage_daily`, `baas_realtime_subscriptions` i `shared/schema/baas.ts`. Sjekk at alle eksisterende `baas_*`-tabeller har FK fra `tenant_id` til `tenants.id` (legg til der det mangler — i dag står de som rene `varchar`).

**Akseptanse:**
- Nye tabeller i Drizzle med indexes som beskrevet over.
- `npm run db:check-drift` returnerer exit 0.
- `npm run db:push -- --force` applikerer kun additive endringer.
- `tenant_id` i alle `baas_*`-tabeller har FK til `tenants(id)` med `ON DELETE CASCADE`.

**Filer:** `shared/schema/baas.ts`, `migrations/` (genereres).

### Task A0.2 — `server/api-public/index.ts` + auth-resolver + RFC 7807

**Beskrivelse:** Sett opp Express-router under `/api/public/v1`. Implementer `auth-resolver.ts` som leser `Authorization: Bearer mck_live_…` (API-key) eller `Bearer <oauth_access_token>` og returnerer `PublicAuthContext`. Implementer `problem-json.ts` som mapper feil til RFC 7807.

**Akseptanse:**
- `GET /api/public/v1/health` returnerer 200 uten auth.
- Forespørsel uten/med ugyldig auth ⇒ 401 problem-json med `type: tag:matrixcore.app,2026:errors/unauthorized`.
- API-key validering bruker `crypto.timingSafeEqual` mot `key_hash`.
- `last_used_at` oppdateres async (ikke i request-pathen).

**Filer:** `server/api-public/index.ts`, `server/api-public/middleware/auth-resolver.ts`, `server/api-public/middleware/problem-json.ts`, `server/api-public/problem-types.ts`, `server/index.ts` (mount).

### Task A0.3 — Idempotency-middleware + sliding-window rate-limit

**Beskrivelse:** Implementer `idempotency.ts` (lookup → cache → save). Implementer `rate-limit.ts` med 6×10s buckets i `baas_rate_limit_counters` + LRU-cache + `pg_notify('baas_ratelimit_invalidate', ...)`. GC-job for begge i `server/scheduler/`.

**Akseptanse:**
- `POST /api/public/v1/_test/idempotent` med samme `Idempotency-Key` + body returnerer cached respons (med `Idempotency-Replayed: true`).
- Samme key + annet body ⇒ 409 `idempotency_key_reuse_conflict`.
- 601. request innen 60s med default-plan-nøkkel ⇒ 429 + korrekt `Retry-After`.
- GC sletter buckets eldre enn 5 min og idempotency-keys eldre enn 24t.

**Filer:** `server/api-public/middleware/idempotency.ts`, `server/api-public/middleware/rate-limit.ts`, `server/services/baas/idempotency-store.ts`, `server/services/baas/rate-limiter.ts`, `server/scheduler/baas-gc.ts`.

### Task A0.4 — REST: `/orders`, `/customers`, `/products` (read + write)

**Beskrivelse:** Implementer disse seks ressursene med cursor-paginering, `expand`, `fields`, filter-helper. Lag `shared/contracts/public-v1.ts` med Zod-skjemaer (gjenbruk fra `storefront-v1.ts` der mulig).

**Akseptanse:**
- Listene returnerer `{data, next_cursor}` med stabil cursor.
- `expand=customer` på `/orders` lager max 1 ekstra DB-roundtrip pr. side (DataLoader-pattern).
- Skriv-endepunkter respekterer scope (`*:write`) og krever idempotency-key.
- `tenant_id`-filter er hardkodet i alle queries via `req.tenantContext.tenantId`.

**Filer:** `server/api-public/routes/{orders,customers,products}.ts`, `shared/contracts/public-v1.ts`.

### Task A0.5 — Webhook-dispatcher + signering + admin-CRUD

**Beskrivelse:** Implementer `event-emitter.ts` (skriver `baas_event_log` + fan-out til `baas_webhook_deliveries`). Implementer `webhook-dispatcher.ts` (15s cron + reaktiv via `pg_notify`). Implementer `webhook-signing.ts` etter bambuser-mønsteret. Bygg admin-CRUD og `Webhooks.tsx`-side.

**Akseptanse:**
- Test-event triggrer faktisk HTTP-POST til endepunkt med korrekt `x-matrixcore-signature: t=…,v1=…`.
- Feilet leveranse retries i 1m/5m/30m/2h/12h/24h og ender som `dead_letter`.
- 10 påfølgende `dead_letter` ⇒ `enabled=false` + `disabled_reason` satt.
- "Send på nytt" lager ny rad og leverer.

**Filer:** `server/services/baas/event-emitter.ts`, `server/services/baas/webhook-dispatcher.ts`, `server/services/baas/webhook-signing.ts`, `server/scheduler/baas-webhook-tick.ts`, `server/routes/admin-utvikler-webhooks.ts`, `client/src/pages/admin/utvikler/Webhooks.tsx`, `client/src/pages/admin/utvikler/WebhookLeveranser.tsx`.

### Task A0.6 — Admin: API-nøkler-side

**Beskrivelse:** Bygg `/admin/utvikler/api-nokler` med opprett/list/revoker. "Opprett"-modal viser rå-token én gang. Scope-checklist deler komponent (`ScopeChecklist`) med OAuth-app-siden (kommer i V1).

**Akseptanse:**
- Tenant-owner kan opprette en nøkkel og bruke den umiddelbart mot `/api/public/v1/products`.
- Revoker setter `revoked_at` og påfølgende kall returnerer 401.
- Liste viser aldri rå-key, kun `key_prefix`.
- Audit-event `api_key_created` / `api_key_revoked` skrives.

**Filer:** `client/src/pages/admin/utvikler/ApiNokler.tsx`, `client/src/components/admin/utvikler/ApiKeyCreateDialog.tsx`, `client/src/components/admin/utvikler/ScopeChecklist.tsx`, `server/routes/admin-utvikler-keys.ts`.

### Task A0.7 — Audit-logger + `api-aktivitet`-side

**Beskrivelse:** Implementer async `audit-logger.ts` (queue + batched insert hvert 2. sek). Bygg admin-side med tidslinje-graf (`RateLimitChart`), topp-routes-tabell og feil-rate-panel.

**Akseptanse:**
- 1000 requests/min belaster Express-pipelinen med <2 ms p95-overhead.
- Audit-radene har `request_id` som matcher `X-Request-Id` på responsen.
- Filter pr. tidsspann + nøkkel fungerer.
- Tom state vises pent når tenanten ikke har trafikk.

**Filer:** `server/api-public/middleware/audit-logger.ts`, `server/api-public/middleware/request-id.ts`, `client/src/pages/admin/utvikler/ApiAktivitet.tsx`, `client/src/components/admin/utvikler/RateLimitChart.tsx`.

### Task A0.8 — OpenAPI-generator + Scalar-viewer

**Beskrivelse:** Bruk `zod-to-openapi` til å bygge `/api/public/v1/openapi.json` fra `shared/contracts/public-v1.ts`. Bygg `/admin/utvikler/api-dok` som embedder Scalar.

**Akseptanse:**
- Spec validerer mot OpenAPI 3.1 JSON Schema.
- Hver route i routes-mappen har en `summary` + `description` + scope-tag.
- Scalar-viewer kan kjøre "Try it out" mot live API med en valgt nøkkel.
- "Last ned spec"-knapp returnerer `application/yaml` og `application/json`.

**Filer:** `server/api-public/openapi.ts`, `client/src/pages/admin/utvikler/ApiDok.tsx`.

## Milepæler

| Milepæl | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Sprint 0 ferdig: REST for orders/customers/products + API-keys + idempotency + rate-limit + audit-UI | 3 uker |
| **MVP-2** | Webhook-dispatcher + signering + admin-UI for endepunkter og leveranser + replay | 1.5 uker |
| **MVP-3** | OpenAPI + Scalar + event-katalog-side + plan-kvoter + daglig usage-aggregator | 1 uke |
| **V1** | OAuth 2.0: authorize/token/introspect/revoke + PKCE + refresh-rotation + admin-UI for OAuth-apper | 2 uker |
| **V1.1** | Realtime: SSE + WebSocket + `paymentEventBus`-bro + reconnect/backfill via `last_event_id` | 1.5 uker |
| **V1.2** | Subscriptions/inventory/articles-routes + `*.cancel` mutasjoner + `inventory.adjusted`-emitter på faktiske endringer | 1 uke |
| **V2** | GraphQL via graphql-yoga + persisted queries + DataLoader + cost-analysis + admin-side for query-registry | 2.5 uker |
| **V2.1** | Usage-basert overage-fakturering (kobler `baas_usage_daily.computed_overage_ore` til invoice-engine) | 1 uke |
| **V3** | "Apps"-arkitektur (tenant kan installere ferdig-bygde adaptere som lytter på event-bus) + marketplace-skall | 3 uker |

Sum til V2: ~13 uker. V3 kan kjøre parallelt med kategori B/F.

## Risiko + åpne valg

1. **Postgres som rate-limit-store skalerer ikke ubegrenset.** Sliding-window med 10s-buckets gir ~6 INSERTs/min/nøkkel — ved 10 000 aktive nøkler og høyt volum blir det betydelig write-trykk. *Tiltak:* mål faktisk last i V1.1; fallback til Redis hvis P95 på `checkAndIncrementRate` overstiger 5 ms. Plan-flagg `BAAS_RATELIMIT_BACKEND=redis` forberedes i interfacet allerede nå.

2. **OAuth refresh-replay-deteksjon krever atomicitet.** Hvis to forespørsler bruker samme refresh-token samtidig kan vi feilaktig revoker hele kjeden. *Tiltak:* `SELECT … FOR UPDATE` på `baas_oauth_tokens` rad-en innenfor en transaksjon før vi markerer den brukt og lager neste rad.

3. **Webhook-leveranser kan blokkere event-loop ved trege mottakere.** *Tiltak:* `Promise.race` med 10s timeout per leveranse, max 20 parallelle leveranser per worker (semafor i `webhook-dispatcher.ts`). Ved konstant 5xx fra ett endpoint, exponential cool-down per (tenant, endpoint) for å unngå ressurs-sult.

4. **GraphQL kost-analyse er notorisk vanskelig.** En "billig" query kan eksplodere med expand. *Tiltak:* persisted-queries-only i prod (ingen ad-hoc), depth-limit 6, complexity-limit 1000, fail-closed ved usikkerhet. Manuell review-kø for nye persisted queries i admin før de aktiveres.

5. **Idempotency-key-replay-sikkerhet.** Hvis vi serverer cached respons uten å sjekke at den nye request kommer fra SAMME tenant/nøkkel, lekker vi data. *Tiltak:* PK i `baas_idempotency_keys` er `(tenant_id, key)` — aldri global. Tilleggssjekk: `request_hash` inkluderer `api_key_id`.

6. **WebSocket-skalering på tvers av Node-instanser.** Ved deploy med 4+ instanser må alle få samme event. *Tiltak:* `paymentEventBus` (Postgres LISTEN/NOTIFY) brukes som bro; payload begrenset til 8KB (Postgres NOTIFY-grense), større events sendes som `event_id` + lookup mot `baas_event_log`.

7. **API-versjonering når v2 introduseres.** Path-versjon (`/v1`, `/v2`) er enklest, men dobler vedlikehold. *Tiltak:* feature-flag-basert "soft v2" i v1 (`X-Matrixcore-Beta: <feature>`-header) for evaluering, full v2-path først når 80%+ av tenants har migrert.

8. **Plan-kvoter må håndheves konsistent på tvers av rate-limit, webhook-volum og realtime-meldinger.** *Tiltak:* sentral `plan-quota.ts`-resolver med 60s cache; alle håndhevings-punkter (rate-limiter, dispatcher, realtime-bus) leser fra samme funksjon.

## Performance/skaleringsbudsjett

**Latens-mål for `/api/public/v1/*` (cold path, ekskl. nettverk):**

| Endpoint-klasse | P50 | P95 | P99 |
|---|---|---|---|
| `GET /:resource/:id` (single-row) | <15 ms | <60 ms | <150 ms |
| `GET /:resource` (list, no expand) | <30 ms | <120 ms | <300 ms |
| `GET /:resource?expand=…` | <50 ms | <200 ms | <500 ms |
| `POST /:resource` (write + idempotency) | <80 ms | <250 ms | <600 ms |
| `POST /graphql` (persisted, depth ≤4) | <60 ms | <250 ms | <600 ms |
| Webhook-leveranse (vår side, ekskl. mottaker) | <50 ms | <200 ms | <500 ms |
| Realtime fan-out (publish → første WS-flush) | <100 ms | <300 ms | <800 ms |

**Throughput pr. node (Replit deploy, single Postgres):**

- REST: 800 req/s sustained, 2000 req/s burst (15s).
- Webhook-leveranser: 200 deliveries/s pr. dispatcher-worker (2 workers default).
- Realtime: 5 000 samtidige WS-tilkoblinger, 50 msg/s pr. tenant.

**Lagrings-vekst-prognose** (10 aktive tenants, gjennomsnittlig 50 req/s i snitt):

| Tabell | Rad-vekst/dag | Rad-vekst/år | Diskforbruk/år | Retention |
|---|---|---|---|---|
| `baas_api_audit_log` | ~4.3M | ~1.6 mrd | ~600 GB | 90 d (rolling delete) ⇒ ~150 GB live |
| `baas_event_log` | ~200k | ~73M | ~80 GB | 30 d ⇒ ~7 GB live |
| `baas_webhook_deliveries` | ~200k × 2 endpoints = ~400k | ~146M | ~120 GB | 30 d ⇒ ~12 GB live |
| `baas_idempotency_keys` | ~1M (writes) | n/a | ~3 GB peak | 24t TTL |
| `baas_rate_limit_counters` | ~150k buckets/min × 5 min retention = ~750k peak | n/a | <100 MB | 5 min TTL |
| `baas_usage_daily` | 10 (1/tenant) | 3 650 | <10 MB | uendelig |

**Rolling-delete-jobs** kjøres daglig kl. 03:15 UTC i `server/scheduler/baas-gc.ts`. Partisjonering pr. måned vurderes når `baas_api_audit_log` overstiger 100M rader.

**Capacity-headroom:** ved 5x trafikk-økning (250 req/s/tenant snitt) holder design fortsatt så lenge rate-limit flyttes til Redis og audit-log partisjoneres. Ingen større arkitektur-refaktor påkrevd.
