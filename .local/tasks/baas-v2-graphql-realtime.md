# BaaS v2 — GraphQL, realtime, OAuth, utgående webhooks

## What & Why
BaaS MVP-1 (#2438) leverte REST + API-nøkler + idempotency. Neste lag åpner full ekstern integrasjons-historie: GraphQL for fleksibel datahenting, WebSocket/SSE for sanntid (ordre/lager/push), OAuth 2.0 for tredjeparts-apper, og utgående webhook-system så tenanter kan abonnere på egne events.

## Done looks like
- GraphQL-endpoint `/api/public/v1/graphql` med schema for produkter, ordrer, kunder, lager. Persisted queries støttes.
- WebSocket-feed `/api/public/v1/realtime` med per-event-type-subscription (ordre.created, lager.changed, push.delivered). SSE-fallback.
- OAuth 2.0 Authorization Code + PKCE. Tenant kan opprette OAuth-app i admin med scopes, tredjeparts-app henter access-token.
- Refresh-token-rotasjon ved bruk.
- Tenant abonnerer på utgående webhook (URL + events + secret) i admin. Server sender HMAC-signert payload, retry med exponential backoff (5 forsøk over 24t), DLQ ved permanent feil.
- Webhook delivery-historikk vises i admin med replay-knapp.

## Out of scope
- gRPC-endepunkter.
- App-marketplace (kategori N — eksplisitt parkert).
- WebHook-orchestration mot intern Zapier-aktig flow-bygger.

## Steps
1. **GraphQL-laget** — Apollo Server eller GraphQL Yoga, schema-first under `server/api-public/graphql/`. Authn via samme API-nøkkel/OAuth-token som REST.
2. **Persisted queries** — Whitelist mode i prod: kun pre-registrerte queries kjøres (forhindrer DoS).
3. **WebSocket/SSE** — `ws://`-server bak Express, autentisering via API-nøkkel ved upgrade, channel-subscription per event-type. Cross-process bus via eksisterende `paymentEventBus`-mønster (postgres-notify).
4. **OAuth 2.0** — `oauth_apps`, `oauth_authorizations`, `oauth_tokens` i `shared/schema/baas.ts`. PKCE-validering, refresh-rotasjon. Admin-side for å opprette apps + se aktive grants.
5. **Utgående webhooks** — `tenant_webhook_subscriptions`, `tenant_webhook_deliveries`. Worker som leverer + retrier + skriver delivery-status.
6. **HMAC-signering** — Header `X-MatrixCORE-Signature: sha256=...` på alle utgående webhooks, secret per subscription.
7. **Admin-UI** — Ny seksjon under "Integrasjoner": GraphQL-explorer, OAuth-apps, webhook-subscriptions med leveranse-historikk + replay-knapp.
8. **Multi-tenant** — Alle tre lag scoper på tenant: GraphQL-resolver bruker `req.tenantContext`, WS-subscription filtrerer events, OAuth-tokens har tenant_id.

## Relevant files
- `server/api-public/`
- `server/services/cache/postgres-notify.ts`
- `server/middleware/tenant-scope.ts`
- `client/src/pages/admin/_shell/`
- `shared/schema/baas.ts`
