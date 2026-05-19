# @matrixcore/edge-gate

Node-proxy runtime for MatrixCORE Edge-gate (Task #2864). Sits in front
of a customer's WP/Woo origin and takes over forretnings-kritiske ruter
(`/checkout`, `/cart`, `/produkt/*`, …) by proxying them to the
MatrixCORE admin storefront-v1 API. All other paths pass through to
origin untouched.

See:
- `docs/architecture/23-matrixcore-edge-gate.md` — architecture
- `docs/architecture/24-edge-gate-onboarding-runbook.md` — deploy guide

## Run

```bash
EDGE_GATE_ADMIN_URL=https://admin.matrixcore.app \
EDGE_GATE_INTERNAL_SECRET=<secret> \
EDGE_GATE_DOMAIN=shop.kunde.no \
EDGE_GATE_PORT=8080 \
node dist/server.js
```

Polls admin every 30s for config + every 10s for cache-version. Pushes
5-min metric buckets back to admin.
