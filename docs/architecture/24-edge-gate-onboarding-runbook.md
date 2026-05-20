# 24 — Edge-gate onboarding-runbook

> Operativ steg-for-steg-guide for å rulle ut MatrixCORE Edge-gate
> (proxy-lag) på et nytt kunde-domene. Komplementerer
> `23-matrixcore-edge-gate.md` (arkitektur-beslutninger).

## 0. Forutsetninger

- [ ] Kunden har en aktiv tenant + organization i MatrixCORE.
- [ ] Kundens WP/Woo-side er nådbar fra vår edge-region.
- [ ] WP-plugin (A3) er installert og to-veis sync (A2) er aktiv.
- [ ] `EDGE_GATE_INTERNAL_SECRET` er satt i admin- og edge-environment.

## 1. Opprett edge-gate-konfig

```bash
curl -X POST https://admin.matrixcore.app/api/admin/edge-gate/configs \
  -H "Cookie: <admin-session>" \
  -H "Content-Type: application/json" \
  -d '{
    "domain": "shop.kunde.no",
    "originUrl": "https://origin.shop.kunde.no",
    "runtime": "node-proxy",
    "authMode": "shared-secret",
    "failMode": "open",
    "status": "draft",
    "cacheDefaultTtlSec": 60
  }'
```

> `status: "draft"` til du har verifisert (steg 5). Sett til `"active"`
> når DNS er bekreftet og smoke-test er grønn.

## 2. Legg inn default-regelsett

For hver standard-rute (se §3-tabellen i 23-doc):

```bash
curl -X POST https://admin.matrixcore.app/api/admin/edge-gate/configs/<id>/rules \
  -H "Cookie: <admin-session>" \
  -H "Content-Type: application/json" \
  -d '{
    "pathPattern": "/checkout",
    "method": "ANY",
    "action": "takeover",
    "handler": "checkout",
    "runBotShield": true,
    "priority": 10
  }'
```

Husk en catch-all `"/*"` med `action: "passthrough"` og høy priority
(eks. 1000) som siste-utvei.

## 3. Deploy edge-runtime

### Node-proxy (default)

```bash
cd packages/edge-gate
npm install
EDGE_GATE_ADMIN_URL=https://admin.matrixcore.app \
EDGE_GATE_INTERNAL_SECRET=<secret> \
EDGE_GATE_DOMAIN=shop.kunde.no \
EDGE_GATE_PORT=8080 \
node dist/server.js
```

Anbefalt: kjør under systemd / pm2 med auto-restart. For produksjon
bruk en HTTPS-terminator (Caddy/Cloudflare TLS) foran proxien.

### Cloudflare Worker (enterprise)

Krever at kunden gir oss tilgang til en Worker-route. Bruk
`packages/edge-gate/cloudflare/` (port av routing-logikken — fase 2).

## 4. DNS-instruks til kunden

Send kunden følgende (de gjør selv endringen):

```
Type:    A / CNAME
Name:    shop.kunde.no
Value:   <edge-runtime IP eller CNAME>
TTL:     300 (lav for raskt rollback)
```

> Vi ber kunden ikke endre TTL > 3600 før vi har bekreftet at trafikken
> går grønt i 24 timer. Lav TTL gir oss rollback-vindu.

## 5. Verifiser

```bash
# Hent konfig fra edge-perspektiv
curl -H "Authorization: Bearer $EDGE_GATE_INTERNAL_SECRET" \
  "https://admin.matrixcore.app/api/internal/edge-gate/config?domain=shop.kunde.no"

# Smoke-test takeover-rute
curl -i https://shop.kunde.no/checkout

# Smoke-test passthrough
curl -i https://shop.kunde.no/wp-admin/
```

Sjekk:
- [ ] `X-MC-Edge: takeover|passthrough` response-header er satt
- [ ] Takeover-respons har `X-MC-Edge-Handler: checkout` (eller tilsv.)
- [ ] Passthrough har `X-MC-Edge: passthrough` og kommer fra origin

## 6. Skru på

```bash
curl -X PATCH https://admin.matrixcore.app/api/admin/edge-gate/configs/<id> \
  -H "Cookie: <admin-session>" \
  -H "Content-Type: application/json" \
  -d '{ "status": "active" }'
```

## 7. Monitorer

- Admin-dashboard: latens-, hit/miss-, fallback-graf
  `GET /api/admin/edge-gate/configs/:id/metrics?windowMinutes=60`
- Tail av events:
  `SELECT * FROM edge_gate_events WHERE config_id = '<id>' ORDER BY created_at DESC LIMIT 100;`
- Alarmer (fase 2): hvis `fallbackRate > 0.05` eller `errorRate > 0.01`
  i 15 min → varsle drift.

## 8. Rollback

To-trinns rollback:

1. **Pauset edge** (raskt): PATCH `status: "paused"` —
   edge-runtimen leser dette ved neste config-poll (≤ 60s) og slipper
   alt rett til origin. Ingen DNS-endring trengs.
2. **Full rollback** (hvis paused ikke holder): be kunden flippe DNS
   tilbake til origin. Lav TTL fra steg 4 gjør dette raskt.

## 9. Gotchas

- **Pris-felter er ØRE i DB** — edge-proxy må ikke transformere
  prisformat; bare videreformidle response-bytes fra storefront-v1.
- **`STOREFRONT_ALLOWED_ORIGINS` er fail-closed i prod** — edge-noden
  må stå i listen ellers blokkeres alle takeover-calls.
- **Fail-mode 'open'** er default — *aldri* sett 'closed' på en kunde
  i prod uten eksplisitt avtale; det betyr at MatrixCORE-feil tar ned
  kundens butikk.
- **Cache-version-poll må være ≤ 10s** — lengre interval gir
  utdaterte produktlister etter pris-endring.
- **Bot-shield i takeover-handlers** — ikke skru av `run_bot_shield`
  på `/checkout` uten ledelses-godkjenning; det er hele poenget med
  edge-overtagelsen.
