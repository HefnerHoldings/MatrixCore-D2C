# Backend-as-a-Service (MVP)

## What & Why
Eksponerer MatrixCORE som API-først plattform så enhver frontend (web, mobil, kiosk, POS, eller en SaaS-kundes system) kan bygges på vår backend. Denne MVP-en dekker A1, A5, A6, A7, A8 fra utvidelses-planen — REST API, webhooks, idempotency, rate-limit, audit. OAuth/GraphQL/WebSocket kommer i V1.

## Done looks like
- Tenanter kan opprette API-nøkler i admin og kalle `/api/v1/orders`, `/api/v1/products`, `/api/v1/customers`, `/api/v1/inventory` med scope-respekt
- Alle muterende endepunkter krever `Idempotency-Key` og returnerer cached response ved gjentagelse
- Tenant kan registrere webhook-endpoint og motta signerte event-leveranser med auto-retry
- Per-API-nøkkel rate-limit returnerer 429 + `Retry-After`
- Utvikler-konsoll i admin viser API-aktivitet (kall, latens, feilrate) og webhook-leveranser med replay
- OpenAPI 3.1-spec auto-generert + selvbetjent Scalar-dokumentasjon på `/api/v1/docs`

## Out of scope
- OAuth 2.0 (egen leveranse)
- GraphQL-endpoint (egen leveranse)
- WebSocket/SSE realtime (egen leveranse)
- Public source-keys for browser-events (kommer i CDP)

## Steps
1. **Schema + auth** — Opprett `api_keys`, `webhook_endpoints`, `webhook_deliveries`, `api_audit_log`, `idempotency_keys`, `rate_limit_counters`. Bygg API-key-resolver-middleware som setter tenant + scope-context.
2. **Public REST-router** — Opprett `server/api-public/` med ressurser for orders, products, customers, inventory. Konsistent paginering, filter, expand, sparse fieldsets, RFC 7807-feil.
3. **Idempotency + rate-limit + audit** — Idempotency-middleware lagrer (key, request-hash, response). Rate-limit basert på tenant-plan. Strukturert audit-logging av alle API-kall.
4. **Webhook-dispatcher** — Event-bus (gjenbruk paymentEventBus + Postgres NOTIFY) til `webhook-dispatcher`-tjeneste. Signering med HMAC-SHA256 + timestamp. Retry med exponential backoff. Replay-arkiv (30 dager).
5. **Utvikler-konsoll + OpenAPI** — Admin-UI under `/admin/utvikler` for API-nøkler, webhook-endpoints, leveranse-historikk og live API-aktivitet. Auto-generer OpenAPI fra Zod-schemas. Embed Scalar viewer.

## Relevant files
- `docs/utvidelser/A-baas.md`
- `server/middleware/`
- `server/services/`
- `client/src/pages/admin/_shell/`
- `shared/schema/`
