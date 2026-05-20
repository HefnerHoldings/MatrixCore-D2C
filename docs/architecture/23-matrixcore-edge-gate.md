# 23 — MatrixCORE Edge-gate (proxy-lag)

> Task #2864 — Premium-tilbud der MatrixCORE sitter foran kundens
> eksisterende WP/Woo-side og overtar forretnings-kritiske ruter
> (checkout, cart, produkt, bot-vern) før requesten treffer kundens
> origin. Kunden beholder URL og design — vi tar over det som krever
> vår intelligens.

## 1. Mål

- Overstyre forretnings-kritiske ruter (checkout, cart, produkt-personalisering)
  uten å migrere kundens butikk.
- Foran-cache av produktlister fra vårt PIM med TTL + push-invalidering
  via samme `storefront-list-cache`-bus som intern admin bruker.
- Bot-vern, identitets-scoring og kampanje-personalisering på edge før
  origin treffes — lavere TTFB og null lekkasje av personalisering til
  origin-cache.
- Admin toggler pr.-rute hva som tas over og hva som passerer rett til
  origin.
- Observability pr. tenant: latens, hit/miss, fallback, errors.

## 2. Runtime-valg

Vi støtter to runtimes via `edge_gate_configs.runtime`:

| Runtime       | Når brukes                                | Trade-offs                          |
| ------------- | ----------------------------------------- | ----------------------------------- |
| `cloudflare`  | Tenant har egen CF-konto + bruker proxy   | Lavest TTFB globalt, men 50ms-CPU-cap pr. request og krever utrulling via Wrangler |
| `node-proxy`  | Standard SaaS-utrulling (vi drifter)      | Full Node + undici, kan kjøre tyngre fraud-modeller, men én region |

**Default i MVP**: `node-proxy` (Fastify + undici) under
`packages/edge-gate/`. Cloudflare Worker er en port av samme
routing-logikk; konfig-modellen er felles. Beslutningen er per-tenant
slik at enterprise-kunder med egen CF-konto kan bytte uten endring i
admin-UI eller backend.

## 3. Data-modell

Se `shared/schema/edge-gate.ts`.

```
edge_gate_configs            (1 pr. tenant+domene)
  ├─ runtime, auth_mode, fail_mode, status
  ├─ origin_url, cache_default_ttl_sec
  └─ settings JSONB (geo-rules, bot-policy, secrets-refs)

edge_gate_route_rules        (n pr. config)
  ├─ path_pattern, method, action ('takeover'|'passthrough'|'block')
  ├─ handler ('checkout'|'cart'|'product'|'pim-list'|'fraud-prescreen')
  ├─ cache_ttl_sec, cache_key_strategy
  ├─ run_bot_shield, run_identity_scoring
  └─ priority (lavere = matches først)

edge_gate_metrics_5m         (pre-aggregert telemetri, UPSERT pr. bucket)
edge_gate_events             (fallback / error / bot_block / rule_miss, 30d retention)
```

Default-regelsett ved onboarding:

| pattern        | action       | handler            | cache | bot_shield |
| -------------- | ------------ | ------------------ | ----- | ---------- |
| `/checkout`    | takeover     | `checkout`         | none  | true       |
| `/cart`        | takeover     | `cart`             | none  | true       |
| `/produkt/*`   | takeover     | `product`          | 30s   | false      |
| `/api/wc/*`    | passthrough  | —                  | —     | false      |
| `/wp-admin/*`  | passthrough  | —                  | —     | false      |
| `/*`           | passthrough  | —                  | —     | false      |

## 4. Request-flow (node-proxy)

```
[client] → [edge-proxy]
            ├─ resolve config by Host header (cached 60s)
            ├─ match route-rule (priority asc, lengste pattern wins)
            ├─ if block       → 403
            ├─ if bot_shield  → call /api/internal/fraud-prescreen
            ├─ if takeover    → call admin /api/storefront/v1/* or /checkout
            │   ├─ on 5xx     → fallback til origin (fail-mode='open')
            │   └─ on success → respond + telemetri
            └─ else passthrough til origin via undici Agent (keep-alive)
```

Latens-pipeline måles i tre punkter: edge-CPU, intern admin-call,
origin-call. Pre-aggregeres i 5-min buckets og POST-es til
`/api/internal/edge-gate/metrics`.

## 5. Cache-policy

Foran-cache i edge-runtimen er nøkkel-strategi-styrt:

- `url` — default; produktlister og statiske produkter
- `url+cookie` — personaliserte sider (krever ingen cache i prod)
- `url+geo` — geo-segmenterte kampanjer
- `none` — checkout/cart (aldri cache)

**Invalidering**: admin-mutasjoner på `products` / `product_images` /
`inventory` / `economics` / `bundles` kaller
`withCacheInvalidation(scope, fn)` i `server/services/cache-invalidation.ts`.
Denne piggybacker `bumpEdgeCacheVersion()` (se
`server/services/edge-gate/index.ts`). Edge-noden poll-er
`/api/internal/edge-gate/cache-version` hvert 5–10s og kaster sin TTL-cache
ved bump. Dette gjenbruker `storefront-list-cache`-bussen (som via
`CACHE_TRANSPORT=postgres-notify` kringkastes til alle admin-noder).

## 6. Bot-vern + scoring på edge

`run_bot_shield` på en rule trigger:

1. Edge sjekker lokal in-mem signatur-cache (UA, IP-rep, kjente bots).
2. Hvis miss → call `behavior-engine.evaluateBehavioralRisk` via
   `/api/internal/edge-gate/fraud-prescreen` (eget endepunkt, ikke
   inkludert i MVP-PR — wires opp i fase 2).
3. Score < terskel → block (403) + event `bot_block`.

Identitets-scoring (`run_identity_scoring`) caller den eksisterende
identity-graf-scorer fra checkout-pipelinen og setter `X-MC-Identity-Risk`
header som handler-laget kan bruke for friksjon (SMS-verifisering).

## 7. Auth + secrets

- Edge ↔ admin: shared bearer-token `EDGE_GATE_INTERNAL_SECRET` (env-var,
  rotér hvert 90d). Fail-closed i prod hvis ikke satt.
- Edge ↔ origin (kundens WP/Woo): `auth_mode` på config.
  - `none` — default, kunden krever ingen auth
  - `shared-secret` — vi sender `X-MatrixCORE-Edge: <secret>` header
    (lagres i `connector_secrets`, ref. fra `edge_gate_configs.settings`)
  - `mtls` — fase 2

## 8. Observability

Tre kilder i admin-dashboardet:

1. `edge_gate_metrics_5m` — graf for requests, hit-rate, fallback-rate,
   error-rate, p95-latens. API: `GET /api/admin/edge-gate/configs/:id/metrics?windowMinutes=60`
2. `edge_gate_events` — tail av fallbacks/errors/bot-blocks (forensikk)
3. `tenant_errors` — eksisterende; korreleres via `request_id`

## 9. Out of scope (MVP)

- Full SSR av kundens WP-tema
- DNS-automasjon (vi gir instruks i runbook, ikke API)
- Multi-region failover (kommer senere — node-proxy kjører én region nå)
- Live A/B-test fra edge (kommer i fase 3)

## 10. Avhengigheter

- WP-plugin (A3) må være stabil — vi treffer den både for passthrough
  og for to-veis order/lager-sync.
- To-veis sync (A2) må holde vårt PIM i synk med kundens Woo for at
  produkt-takeover skal gi riktig pris/lager.

## 11. Filer

- Schema: `shared/schema/edge-gate.ts`
- Service: `server/services/edge-gate/index.ts`,
  `server/services/edge-gate/ensure-tables.ts`
- Admin API: `server/routes/admin-edge-gate.ts`
- Intern API for edge-node: `server/routes/internal-edge-gate.ts`
- Edge-runtime (Node-proxy MVP): `packages/edge-gate/`
- Onboarding-runbook: `docs/architecture/24-edge-gate-onboarding-runbook.md`
