# Kategori B — Multi-channel salg MVP-1

## What & Why
Bambuser live shopping, TikTok ad-publisher og source-import-kolonner er allerede på plass. MVP-1 leverer den første marketplace-konnektoren (Amazon SP-API som mest komplekse referanse), Google Merchant feed-generering, og POS-PWA-skall for fysisk butikk. Bygger direkte på A (BaaS) og C (PIM).

## Done looks like
- En tenant-admin kan koble en Amazon-selger-konto i `/admin/salg/kanaler/amazon` (SP-API OAuth) og se sync-status.
- Produkter merket "publiser til Amazon" pushes nattlig (eller manuelt via knapp); status (`pending`, `live`, `error`) vises pr. produkt.
- Lager-endringer i MatrixCORE pushes til Amazon innen 5 min via webhook fra `inventory.updated`-event (kategori A).
- Amazon-ordre pulles inn og lander i MatrixCORE som vanlige ordre med `source_kind='amazon'`, `source_id=<amazon_order_id>`.
- Et Google Shopping XML-feed eksponeres på `/feeds/google-shopping/<tenant_slug>.xml`, oppdateres når PIM-data endres.
- En POS-PWA på `/pos` lar butikkpersonale søke produkt, scanne barcode (MediaDevices), opprette salg og printe kvittering (PDF eller Bluetooth-printer).

## Out of scope
- eBay, Finn, Etsy, Komplett-konnektorer (V1.1, V1.2).
- Instagram/TikTok/Facebook/Pinterest Shop (V2).
- CommentSold + egen live-widget (V2.1).
- Kiosk-modus (V3).
- POS Stripe Terminal-integrasjon (V2 — MVP er manuell betalings-registrering).

## Steps
1. **ChannelAdapter-grensesnitt** — Definer i `server/services/channels/channel-adapter.ts` med `publishProduct`, `unpublishProduct`, `syncInventory`, `fetchOrders`, `handleWebhook`.
2. **Skjema** — `channels`, `product_channel_assignments`, `channel_inventory_levels`, `channel_orders`, `channel_sync_log` (idempotens), `channel_sync_jobs`, `channel_category_mappings`, alle `tenant_id`.
3. **Amazon-adapter** — `server/services/channels/amazon-sp-adapter.ts` med SP-API auth, `publishProduct` (med Amazon-felter via `channel_category_mappings`), `syncInventory`, `fetchOrders`.
4. **Sync-scheduler** — Nattlig job + on-demand "Sync nå"-knapp; `channel_sync_log` for idempotens (mønster fra Tripletex #2376).
5. **Google Merchant feed** — `server/services/feed-generator/google-shopping.ts` med XML-bygger; cached i `product_feed_build_log` med invalidering via PIM-event.
6. **POS-PWA** — `client/src/features/pos/` med wouter-route `/pos`, søk, barcode-scanner (MediaDevices.getUserMedia + zxing-js), salgs-flow, kvittering-PDF.
7. **POS-API** — `server/routes/pos.ts` med `/api/pos/sale` (oppretter ordre med `source_kind='pos'`).
8. **Admin-UI** — `/admin/salg/kanaler` (liste + sync-status pr. kanal), `/admin/salg/kanaler/amazon` (config + map-editor), `/admin/butikk/pos-enheter` (PIN-kode-liste).

Krever A.BaaS for webhooks og C.PIM for ren produkt-master. Bambuser-mønsteret (#2379) er malen for adapter-strukturen.

## Relevant files
- `docs/utvidelser/B-multi-channel-salg.md`
- `server/services/channels/bambuser-adapter.ts`
- `server/services/ad-platforms/tiktok-publisher.ts`
- `shared/schema/pos.ts`
