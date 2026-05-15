# A. Backend-as-a-Service

## Status pr. mai 2026

**Levert:** Ingenting av denne kategorien er bygd ennå. Intern `/api/storefront/v1`-kontrakt finnes (decoupled storefront), men det er ikke et per-tenant public API.

**Gjenstår:** Hele kategorien. Anbefalt start: MVP-1 (REST + API-nøkler + idempotency).

## Mål + verdi
Gjør MatrixCORE til et **API-først plattform** der enhver frontend (web, mobil-app, kiosk, POS, smart-TV, eller en SaaS-kundes eget system) kan bygges på vår backend. Åpner spillet for både egne nye flater og for SaaS-kunder som vil integrere oss inn i sitt økosystem.

## Funksjoner

### A1. Public REST API
- `/api/v1/*` med ressursorienterte endepunkter (`/orders`, `/customers`, `/products`, `/subscriptions`, `/inventory`, `/articles`).
- Konsistent paginering (cursor-basert, `?cursor=...&limit=...`).
- Filtre: `?filter[status]=paid&filter[created_at][gte]=2026-01-01`.
- Sparse fieldsets: `?fields=id,total,customer_id`.
- Expanding: `?expand=customer,line_items.product`.
- Standard feilformat (RFC 7807 Problem Details).

### A2. GraphQL API
- `/api/v1/graphql` for klienter som vil hente vilkårlige felter i ett kall.
- Persisted queries for produksjonsklienter (cap på query-kompleksitet).
- Schema generert fra Drizzle-schemas + Zod-kontrakter.
- DataLoader-mønster for å unngå N+1.

### A3. WebSocket / SSE-feed for sanntid
- `/api/v1/realtime` (WebSocket) med kanaler: `orders`, `inventory`, `notifications`, `fraud`.
- Server-Sent Events fallback for klienter som ikke kan kjøre WS.
- Cross-process via `paymentEventBus` + Postgres LISTEN/NOTIFY (vi har dette).

### A4. OAuth 2.0 for tredjeparts-apper
- Authorization Code + PKCE for offentlige klienter.
- Client Credentials for server-til-server.
- Scopes: `orders:read`, `orders:write`, `customers:read`, `inventory:write`, ...
- Token-introspection-endepunkt.
- Refresh token rotation.
- Tenant-eier kan se og revokere tilkoblede apper.

### A5. Webhook-system for tenanter (utgående events)
- Event-bus for: `order.created`, `order.paid`, `order.refunded`, `inventory.low`, `customer.created`, `subscription.renewed`, `fraud.flagged`, ...
- Tenanten konfigurerer URL + secret + event-filter i admin.
- Auto-retry med exponential backoff (1m, 5m, 30m, 2h, 12h).
- Signering: `X-Matrixcore-Signature: hmac-sha256=...` + `X-Matrixcore-Timestamp`.
- Replay-arkiv (siste 30 dager) med "send på nytt"-knapp.

### A6. Idempotency-keys på alle muterende endepunkter
- Header `Idempotency-Key: <uuid>` påkrevd for `POST`, `PUT`, `PATCH`, `DELETE`.
- Server lagrer (key, request_hash, response) i 24 timer.
- Reuse av key med samme body = cached response. Reuse med annet body = `409`.

### A7. Rate-limit + kvoter
- Per API-nøkkel: requests/minutt + requests/dag.
- Per tenant-plan: bruker MatrixCORE-pricing-plan (free, growth, scale, enterprise).
- Headers: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`.
- `429 Too Many Requests` med `Retry-After`.

### A8. Audit + observability
- Hvert API-kall logges (tenant_id, api_key_id, route, status, latency_ms).
- Tilgjengelig i admin under "API-aktivitet".
- Eksportert til tenantens eget data-warehouse via Reverse ETL (se H. CDP).

## Verktøy + tredjeparts-tjenester
- **Express** (har) for HTTP-laget.
- **`graphql-yoga`** eller **Apollo Server** for GraphQL.
- **`ws`** (har) for WebSocket.
- **`@node-oauth/oauth2-server`** eller egen implementasjon (vi har auth-laget).
- **`zod-to-openapi`** for å auto-generere OpenAPI 3.1 spec fra Zod-schemas.
- **Redoc / Scalar** for selvbetjent API-dokumentasjon.
- **`p-retry`** + intern køsystem for webhook-leveranser.
- **`@upstash/ratelimit`** eller egen Postgres-basert rate-limiter (vi har shared cache med Postgres-NOTIFY).

## Backend vi setter opp selv
- `server/api-public/` — egen Express-router, frikoblet fra admin-routes.
- `server/api-public/oauth/` — OAuth2-flow, token-utstedelse, introspection.
- `server/api-public/middleware/` — auth-resolver, scope-check, rate-limit, idempotency.
- `server/services/webhook-dispatcher.ts` — kø + retry + signering.
- `server/services/api-audit.ts` — strukturert logging av API-trafikk.
- `server/api-public/openapi.ts` — auto-genererer OpenAPI fra Zod.
- `server/api-public/graphql/schema.ts` — GraphQL-schema fra Drizzle.

## Datamodell-skisse (nye tabeller)

```ts
// shared/schema/api-public.ts
api_keys (id, tenant_id, name, key_hash, scopes[], created_by, created_at, last_used_at, revoked_at)
oauth_clients (id, tenant_id, client_id, client_secret_hash, name, redirect_uris[], scopes[], type)
oauth_authorizations (id, client_id, user_id, scopes[], code, code_challenge, expires_at)
oauth_tokens (id, client_id, user_id, access_token_hash, refresh_token_hash, scopes[], expires_at)
webhook_endpoints (id, tenant_id, url, secret, event_types[], enabled, created_at)
webhook_deliveries (id, endpoint_id, event_id, attempt, status, response_code, response_body, next_retry_at)
api_audit_log (id, tenant_id, api_key_id, route, method, status, latency_ms, ip, user_agent, created_at)
idempotency_keys (key, tenant_id, request_hash, response_status, response_body, created_at, expires_at)
rate_limit_counters (tenant_id, api_key_id, window_start, count) -- evt. Redis hvis vi skifter senere
```

## Public API-endepunkter (utvalg)
| Endepunkt | Beskrivelse |
|---|---|
| `GET /api/v1/orders` | List ordre med filter |
| `GET /api/v1/orders/:id` | Hent én ordre |
| `POST /api/v1/orders` | Opprett ordre (idempotent) |
| `POST /api/v1/orders/:id/refunds` | Opprett refundering |
| `GET /api/v1/customers` | List kunder |
| `POST /api/v1/customers` | Opprett kunde |
| `GET /api/v1/products` | List produkter |
| `PATCH /api/v1/inventory/:sku` | Juster lagerbeholdning |
| `POST /api/v1/oauth/token` | Token-utstedelse |
| `POST /api/v1/webhooks` | Registrer webhook-endpoint |

## UI-overflater i admin
- **Utvikler-konsoll** (under `/admin/utvikler/`):
  - API-nøkler (opprett, vis prefix, revoker)
  - OAuth-apper (klienter med navn, scopes, secret-rotasjon)
  - Webhook-endepunkter (URL, events, leveranse-historikk)
  - API-aktivitet (nylige kall, feilrate, latens)
  - API-dokumentasjon (innebygget Scalar-viewer)

## Avhengigheter
- Multi-tenant fundament må være ferdig (tenants/orgs/brands/fronter eksisterer).
- Eksisterende permissions-modell + audit-logg må være på plass.
- `paymentEventBus` (Postgres NOTIFY) brukes som event-feed-kilde.

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Public REST API for `orders`, `products`, `customers` med API-nøkkel-auth + idempotency | 1 uke |
| **MVP-2** | Webhook-dispatcher med retry + signering + admin-UI | 1 uke |
| **MVP-3** | Rate-limit + audit-log + utvikler-konsoll | 1 uke |
| **V1** | OAuth 2.0 + scopes + token-introspection | 1.5 uker |
| **V1.1** | WebSocket/SSE realtime feed | 1 uke |
| **V2** | GraphQL endpoint med persisted queries | 2 uker |

## Risiko + åpne valg
1. **GraphQL vs REST-først:** Skal vi bygge begge fra start, eller leve med REST i 6 mnd?
2. **OAuth-kompleksitet:** Bygge selv eller bruke en hostet IdP (Auth0, Clerk, WorkOS)?
3. **Rate-limit-storage:** Postgres holder MVP-volum, men ved 1000+ req/s pr tenant trenger vi Redis.
4. **Webhook-leveranse-SLA:** Hvor mange forsøk over hvor lang tid før vi gir opp og merker endpoint som "broken"?
5. **API-versjonering:** Path-versjon (`/v1/`, `/v2/`) eller header-versjon? Path er enklere — anbefaler path.
