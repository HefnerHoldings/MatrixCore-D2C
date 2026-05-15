# B. Multi-channel salg

## Status pr. mai 2026

**Levert:**
- **B4 Live shopping (Bambuser)** — Task #2379 MERGED. Adapter `server/services/channels/bambuser-adapter.ts`, webhook `POST /api/webhooks/marketplace/bambuser/:channelId` parser `purchase.completed`, oppretter ekte ordre med `source_kind='bambuser'`, `engine='internal'`, `utm_source='bambuser'`, `utm_campaign=<bambuser_show_id>`, dekrementerer lager via `decrementStockForOrder`. Live-show kobles via `live_shows.bambuser_show_id` + admin-endepunkt `POST /api/admin/live-shopping/:id/bambuser-sync`. Konfig per kanal i `channels.settings` + `connector_secrets`.
- **Source-import-kolonner** — `source_platform`, `source_id`, `source_front_id` (+ per-front unique-indeks) på `customers`/`orders`/`products`. Fundament for å kunne ta imot ordre/kunder/produkter fra eksterne kanaler uten duplikater.
- **TikTok Marketing API ad-publisher** (#2378 MERGED) — gjelder annonse-publisering, ikke salg, men deler infrastruktur og auth-mønster med en framtidig TikTok Shop-konnektor.

**Gjenstår:**
- B1 Marketplace-konnektorer (Amazon, eBay, Finn, Etsy, Komplett)
- B2 Social commerce (Instagram/Facebook Shop, TikTok Shop, Pinterest)
- B3 Google Shopping + Merchant Center feed
- B4 CommentSold-bro + egen live-widget (kun Bambuser dekket)
- B5 POS / fysisk retail (kasseapp, kortleser, skift, kvittering)
- B6 Kiosk-modus

## Mål + verdi
Selg samme katalog på mange flater — våre egne fronter, marketplaces, sosiale medier, fysiske butikker. Tenanter får én plass å administrere produkter, lager og priser; kanalene synkroniseres automatisk.

## Funksjoner

### B1. Marketplace-konnektorer
- **Amazon Selling Partner API** — listings, ordre, lager, FBA
- **eBay Sell API** — listings, ordre, lager
- **Finn Torget Bedrift** — listings, ordre (norsk DTC)
- **Etsy Open API** — listings, ordre (håndverk/design)
- **Komplett Marketplace** (norsk B2C tech)

### B2. Social commerce
- **Instagram Shop / Facebook Shop** via Meta Commerce API + produktkatalog-feed
- **TikTok Shop** via TikTok Business API
- **Pinterest Shopping** via Pinterest API + Catalog feed

### B3. Google Shopping + Merchant Center
- Google Merchant Center feed (XML/JSON)
- Google Ads Shopping campaigns (allerede partial via ads-modulen)
- Lokal varelager-feed (Google Local Inventory)

### B4. Live shopping
- **Egen widget**: video + live produkt-pin + kjøp-i-stream
- **Bambuser** og **CommentSold** integrasjon for tenanter som vil bruke etablerte verktøy
- Replay-arkiv med kjøps-knapper bevart

### B5. POS / fysisk retail
- **Kasseapp** (PWA + native shell, fungerer offline med sync)
- **Barcode-skanning** (kamera + Bluetooth-skanner)
- **Kvittering** (printer-integrasjon: Star, Epson, Zebra; e-postkvittering)
- **Kortleser** (Stripe Terminal, Verifone, Ingenico via PSP)
- **Skift-håndtering** (åpne/lukke kasse, kontant-telling)

### B6. Kiosk-modus
- Selvbetjenings-terminal (full-screen, touch-vennlig)
- Egen tema-mode (stor tekst, tydelige knapper)
- Auto-reset etter inaktivitet
- Quick-pay (kort, Vipps QR, Apple/Google Pay)

## Verktøy + tredjeparts-tjenester
- **Channel-ables APIs**: Amazon SP-API, eBay Sell, Etsy v3, Meta Graph, TikTok Business, Pinterest API, Google Content API for Shopping
- **Stripe Terminal SDK** for fysisk kortleser (alternativt Verifone/Ingenico via PSP)
- **`pdfkit` / `escpos`** for kvitteringer
- **`@zxing/library`** for nettleser-basert barcode
- **Bambuser SDK** og **CommentSold API** for live shopping
- **Cron-jobber** i `server/scheduler/` for periodiske feed-publiseringer
- **Redis eller dedikert kø** (BullMQ) for synkroniserings-jobber (vi har Postgres-NOTIFY, men volum kan kreve dedikert kø)

## Backend vi setter opp selv
- `server/services/channels/` — én adapter pr kanal (`amazon-adapter.ts`, `meta-shop-adapter.ts`, ...).
- Felles `ChannelAdapter`-grensesnitt: `syncProducts()`, `syncInventory()`, `syncPrices()`, `pullOrders()`, `acknowledgeOrder()`, `updateFulfillment()`.
- `server/services/channel-router.ts` — orkestrerer hvilke produkter som skal til hvilke kanaler basert på `product_channel_assignments`.
- `server/services/feed-generator.ts` — XML/CSV/JSON-feeds til Google, Meta, Klaviyo.
- `server/services/pos/` — kasse-state-maskin, skift, sync.
- `server/scheduler/channel-sync-jobs.ts` — periodiske jobber (lager hvert 5. min, priser hver time, ordre hvert minutt).

## Datamodell-skisse

```ts
// shared/schema/channels.ts
channels (id, tenant_id, type, name, status, credentials_secret_ref, settings_jsonb)
product_channel_assignments (product_id, channel_id, channel_sku, channel_status, last_synced_at, last_error)
channel_inventory_levels (channel_id, sku, quantity, reserved_quantity, last_synced_at)
channel_orders (id, channel_id, channel_order_id, matrixcore_order_id, status, raw_payload_jsonb, received_at)
channel_sync_jobs (id, channel_id, type, status, started_at, finished_at, items_processed, errors_jsonb)

// shared/schema/pos.ts
pos_terminals (id, tenant_id, front_id, name, location, hardware_serial, status, last_seen_at)
pos_shifts (id, terminal_id, opened_by_user_id, opened_at, opening_cash_ore, closing_cash_ore, closed_at, total_sales_ore)
pos_transactions (id, shift_id, order_id, payment_method, amount_ore, refund_of_id)
```

## Public API-endepunkter (kanal-relevante)
- `POST /api/v1/channels` — registrer kanal
- `GET /api/v1/channels/:id/sync-status`
- `POST /api/v1/channels/:id/sync` — manuell trigger
- `GET /api/v1/channels/:id/orders` — kanal-spesifikke ordre
- `GET /api/v1/feeds/google-shopping.xml` — public feed-URL pr tenant

## UI-overflater i admin
- **Salgskanaler-hub** (under `/admin/salg/kanaler`):
  - Liste over koblede kanaler med status (grønn/gul/rød + siste sync)
  - Per-kanal: konfigurasjon, mapping (kategori → Amazon Browse Node, etc.), ordre-feed
  - "Push til kanal"-flow på produkt-side (multi-select kanaler)
- **POS-administrasjon** (under `/admin/butikk/`):
  - Terminaler, skift-rapporter, daglig kontant-telling
- **Live shopping-konsoll** (under `/admin/innhold/live`):
  - Planlagte sendinger, replay-arkiv, kjøp-statistikk

## Avhengigheter
- **C. PIM/DAM** må være ferdig — uten ren produkt-master får hver kanal feil data.
- **A. BaaS** brukes som intern transport mellom modulene.
- Lager-modulen (eksisterer) må kunne reservere på kanal-nivå.

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Google Merchant Center feed-generator + admin-UI for å koble Merchant ID | 1 uke |
| **MVP-2** | Meta Commerce (Instagram + Facebook Shop) konnektor | 1.5 uker |
| **V1** | Amazon SP-API: produkter ut, ordre inn, lager-sync | 3 uker |
| **V1.1** | eBay + Etsy konnektorer (gjenbruker mye av Amazon-pattern) | 2 uker |
| **V2** | TikTok Shop + Pinterest | 2 uker |
| **V2-POS** | POS-kasseapp MVP (PWA, Stripe Terminal, kvitterings-printer) | 4 uker |
| **V3** | Live shopping (egen widget) + Bambuser-bro | 3 uker |
| **V3-Kiosk** | Kiosk-modus + selvbetjening | 1.5 uker |

## Risiko + åpne valg
1. **Amazon SP-API kompleksitet** — krever Seller Account, brand-registry, kategori-godkjenning. Bør pilotere med én tenant først.
2. **Lager-konflikt** — to kanaler selger samme siste enhet samtidig. Trenger en sentral reservasjons-mekanisme (vi har grunnlag i lager-modulen).
3. **Pris-strategi pr kanal** — samme pris over alt eller kanal-spesifikt? Trenger UI-valg.
4. **POS-hardware** — skal vi sertifisere spesifikk hardware eller være åpne?
5. **Live shopping** — bygge selv (kompleks video-stack) eller bare være integrasjon mot Bambuser i v1?
