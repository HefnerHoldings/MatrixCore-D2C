# Kategori A — BaaS MVP-1

## What & Why
Gjør MatrixCORE til en API-først plattform. Andre kategorier (B, C, D, F, G, H, I) bygger på dette laget — uten A kan vi ikke eksponere data trygt mot tredjeparts-frontender, mobil-apper, eller tenanters egne integrasjoner. MVP-1 leverer fundamentet: per-tenant API-nøkler med scopes, rate-limit, audit, idempotency-keys på muterende endepunkter, og utgående webhooks for de viktigste event-typene.

## Done looks like
- En tenant-admin kan opprette en API-nøkkel i `/admin/utvikler/nokler` med valgte scopes og se siste-brukt-tidspunkt.
- Et eksternt skript kan kalle `/api/public/v1/orders` og `/api/public/v1/products` med `Authorization: Bearer <key>` og få tenant-scoped svar.
- Muterende kall (POST/PATCH/DELETE) krever `Idempotency-Key`-header og samme key returnerer cached respons innen TTL.
- Rate-limiter blokkerer med 429 og `Retry-After` når nøkkelens kvote er nådd; teller fungerer på tvers av instanser via pg_notify.
- En tenant-admin kan registrere en webhook-endpoint (URL + HMAC-secret) som mottar signerte events for `order.created`, `order.fulfilled`, `inventory.updated` med retry+backoff og dead-letter etter 5 forsøk.
- Audit-spor i `audit_logs` for hver public API-call (nøkkel, scope, sti, status).

## Out of scope
- GraphQL-laget (kommer i V1).
- OAuth 2.0 for tredjepartsapper (kommer i V1.1).
- WebSocket/SSE-feed (kommer i V2).
- Plan-kvoter / overage-billing (kommer i V2.1).

## Steps
1. **Datamodell + scopes** — Definer Drizzle-skjema for `baas_api_keys`, `baas_key_scopes`, `baas_event_log`, `baas_webhook_endpoints`, `baas_webhook_deliveries`, `baas_idempotency_records`, `baas_rate_limit_buckets` med `tenant_id` på alt.
2. **Auth-middleware** — Bygg `resolvePublicAuth` som validerer Bearer-token, sjekker scope mot endepunkt, og attacher `req.publicContext`.
3. **Idempotency + rate-limit** — Implementer `lookupIdempotent`/`storeIdempotent` (24t TTL) og `checkAndIncrementRate` med sliding window i Postgres + pg_notify-bro for cross-instance-telling.
4. **Public API v1** — Mount `/api/public/v1/{products,orders,customers,inventory}` med les+skriv som proxy mot eksisterende admin-services, men tenant-scoped via publicContext.
5. **Webhook-bus** — Bygg `emitBaasEvent`, `enqueueDeliveriesForEvent`, `signWebhookBody` (HMAC-SHA256 med timestamp), retry-worker i scheduler, dead-letter-tabell.
6. **Admin-UI** — Sider for nøkkel-CRUD (`/admin/utvikler/nokler`), webhook-CRUD (`/admin/utvikler/webhooks`), event-log-visning (`/admin/utvikler/aktivitet`), API-doc-side med scope-matrise (`/admin/utvikler/dokumentasjon`).
7. **OpenAPI-doc + audit** — Generer OpenAPI-spec via zod-to-openapi, skriv audit-rad pr. public-call, vis live-eksempler i admin-doc.

Følger destruktiv-drift-guard (#2381) — alle nye tabeller i Drizzle-skjema. Idempotens-mønsteret speiler `accounting_sync_log` fra Tripletex-konnektor (#2376).

## Relevant files
- `docs/utvidelser/A-baas.md`
- `shared/schema/baas.ts`
- `server/routes/admin-multi-tenant.ts`
- `shared/contracts/storefront-v1.ts`
- `server/middleware/tenant-scope.ts`
- `shared/permissions.ts`
