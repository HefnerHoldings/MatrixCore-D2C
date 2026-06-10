# Bambuser marketplace-adapter — ekte integrasjon

## What & Why
`server/services/channels/marketplace-stub.ts:78` returnerer tomme resultater for Bambuser-kanalen (produkt-sync, lager-sync, ordre-sync). Meta/Amazon/eBay er ekte, men Bambuser (live shopping) henger igjen som stub. Live shopping-modulen i MatrixCORE er ekte, men koblingen til Bambuser sitt API mangler.

## Done looks like
- Bambuser One-to-Many / Live Shopping API kobles inn med ekte produkt-katalog-sync, ordre-callback og inventory-update.
- Når en live show registreres i MatrixCORE kan admin velge "Synk til Bambuser" → produkter pushes til Bambuser-show.
- Salg som registreres i Bambuser-callback skapes som ordre i MatrixCORE med `source=bambuser` og UTM-attribusjon.
- Lager-uttak fra Bambuser-salg trekker fra `stock_per_warehouse` (samme som annen ordre).
- Stub-modus beholdes som fallback når `BAMBUSER_API_KEY` mangler.

## Out of scope
- Andre live-shopping-plattformer (egen task ved behov)
- Bambuser-spesifikke creative-features (overlays, polls) — bruker MatrixCORE-mappingen

## Steps
1. **Auth + secrets** — `BAMBUSER_API_KEY` (og eventuelt `BAMBUSER_ORG_ID`) via environment-secrets.
2. **Adapter** — `server/services/channels/bambuser-adapter.ts` som implementerer samme interface som de andre marketplace-adapterne (`syncProducts`, `syncInventory`, `pollOrders`, `handleWebhook`).
3. **Webhook-mottaker** — `POST /api/webhooks/bambuser` med signering. Salgs-events skaper ordre via eksisterende ordre-pipeline (ikke duplikat-flyt).
4. **Live-show-kobling** — Admin-UI for live shows får "Bambuser-show-ID"-felt. Sync-knapp pusher produkter til Bambuser.
5. **Inventory-sync** — Lager-endringer i MatrixCORE pushes til Bambuser ved `inventory_event` (eksisterende event-bus).
6. **Tester** — Mock Bambuser-server. Webhook-signering + ordre-skaping.
7. **Dokumentasjon** — Legg Bambuser-flyten til `docs/architecture/` (live-shopping-doc) + gotcha.

## Relevant files
- `server/services/channels/marketplace-stub.ts`
- `server/services/channels/`
- `server/services/live-shopping-ensure.ts`
- `client/src/pages/admin/_shell/LiveShopping.tsx`
- `shared/schema/live-shopping.ts`
- `replit.md`
