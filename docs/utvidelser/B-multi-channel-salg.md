# B. Multi-channel salg

## Status pr. mai 2026

**Levert (modul B markert "Levert" pr. task #2759):**
- **B1 Marketplace-konnektorer** — Amazon (`amazon-adapter.ts`), eBay (`ebay-adapter.ts`), Etsy (`etsy-adapter.ts`) og Komplett (`komplett-adapter.ts`) implementerer `ChannelAdapter`-kontrakten med produkt-publisering, lager-/pris-sync, ordre-pull og fulfillment-oppdatering. Finn-konnektoren gjenstår som nice-to-have (norsk DTC, ikke krevd for "Levert"-status).
- **B2 Social commerce** — TikTok Shop (`tiktok-shop-adapter.ts` med HMAC-SHA256-signering, region-base og refresh-token-flow), Pinterest (`pinterest-adapter.ts` med Catalogs v5 items-batch + OAuth-refresh) og Meta Commerce (`meta-commerce-adapter.ts` med `/items_batch` + Graph-webhook for ordre). Alle tre publiserer katalogen, holder lager og pris i sync, og mottar ordre via webhook (#2327).
- **B3 Google Shopping + Merchant Center** — `google-shopping-adapter.ts` + `buildGoogleShoppingFeed` for både Content API og signert XML-feed.
- **B4 Live shopping (Bambuser)** — Task #2379 MERGED. Adapter `bambuser-adapter.ts`, webhook `POST /api/webhooks/marketplace/bambuser/:channelId` parser `purchase.completed`, oppretter ekte ordre med `source_kind='bambuser'`, dekrementerer lager via `decrementStockForOrder`. Live-show kobles via `live_shows.bambuser_show_id`.
- **B5 POS / fysisk retail** — POS-PWA (#2456) med offline barcode-cache, pairing-token, skift, ESC/POS-kvitteringer og Stripe Terminal.
- **B6 Kiosk-modus** — `client/src/pages/kiosk/KioskPwa.tsx` (#2495) gir selvbetjent terminal-flyt på `/kiosk`: fullscreen, 60s auto-reset, BarcodeDetector + manuell EAN-fallback, Stripe Terminal-betaling med PaymentIntent-polling og automatisk void ved inaktivitet. Aktiveres via terminal av type `kiosk` i admin POS-konfig.
- **Source-import-kolonner** — `source_platform`, `source_id`, `source_front_id` (+ per-front unique-indeks) på `customers`/`orders`/`products`.
- **TikTok Marketing API ad-publisher** (#2378 MERGED) — gjelder annonse-publisering, deler auth-mønster med TikTok Shop-konnektoren.

**Out of scope / parkert:**
- B4 CommentSold-konkurrent og egen live-widget — Bambuser dekker behovet i dag (eksplisitt out of scope i #2759).
- B1 Finn Torget Bedrift — norsk DTC-add-on, ikke krevd for plattform-løftet.

## Mål + verdi

Selg samme katalog på alle relevante flater — egne fronter, marketplaces, sosiale shops, fysiske kasser og kiosker — med ett admin, ett lager-tall og én pris-master per brand. Hver kanal er en pluggbar adapter i `server/services/channels/` så nye markedsplasser kan rulles ut uten å røre kjerne-pipelines (checkout, fraud, regnskap). Resultatet er at brand-eier kan bryte tre nye salgskanaler på én uke i stedet for tre måneder.

## Funksjoner

### B1. Marketplace-konnektorer

Hver konnektor implementerer den samme `ChannelAdapter`-kontrakten (`publishProduct`, `syncInventory`, `syncPrices`, `pullOrders`, `acknowledgeOrder`, `updateFulfillment`, `handleWebhook`, `testConnection`) som Bambuser-adapteren allerede følger. Dette holder route-/scheduler-laget kanal-uavhengig.

- **Amazon Selling Partner API**: LWA-OAuth, signert `aws-sigv4`, FBA + FBM, Browse-Node-mapping, ASIN-oppslag og brand-registry. Lager-sync hvert 5. min, ordre hvert minutt, A+ content som senere fase.
- **eBay Sell API**: Inventory + Offer + Fulfillment API. OAuth user-tokens med refresh, kategori-tre cachet i `channel_category_cache`, returns via `Return Management API`.
- **Finn Torget Bedrift**: REST API + XML-feed-fallback. Norsk DTC, krever org.nr + post-konto-validering ved onboarding.
- **Etsy Open API v3**: OAuth 2.0 + PKCE, listing-images mot DAM, taxonomy-attributter mappet via `pim_attribute_mappings`.
- **Komplett Marketplace**: EDI-aktig daglig CSV/XML-feed + REST for ordre, lav frekvens men strenge titteldata-krav.

### B2. Social commerce

- **Meta Commerce (Instagram + Facebook Shop)**: Catalog Batch API (CSV+JSON), Commerce Account, checkout-on-IG (US-marked), tagging av produkter i poster/reels. Bruker samme auth-token-tabell som Meta-ad-publisher.
- **TikTok Shop**: Bygger på `business-api.tiktok.com`-mønsteret fra `tiktok-publisher.ts` (samme `Access-Token`-header, samme `code != 0`-fellfelle, samme stub-mode i dev). Egen `/seller/`-base + `Shop Open Platform`-auth.
- **Pinterest Shopping**: Catalog feed (TSV) + Conversions API. Lavt prioritert, men billig add-on.

### B3. Google Shopping + Merchant Center

- Generert `feed.xml` (RSS 2.0 + `g:` namespace) per tenant + brand, signert URL bak HMAC-token.
- Content API for Shopping for direkte produkt-upsert (raskere enn feed-polling).
- Local Inventory Feed med `pos_terminals.location` som butikk-id.
- Free Listings + Surfaces Across Google.

### B4. Live shopping (utvidelse)

- **CommentSold**: webhook + REST. Komment-til-kjøp-flow, mapping av Instagram/Facebook-kommentarer til ordre-linjer.
- **Egen widget**: HLS/LL-HLS-stream (Mux eller Cloudflare Stream som transport), produkt-pin-overlay, "kjøp-i-stream"-knapp som lager `checkoutDraftRequest` mot `/api/storefront/v1/checkout/drafts`. Replay-arkiv med pinene bevart som timeline-events i `live_show_events`.

### B5. POS / fysisk retail

Skjema er allerede landet (`shared/schema/pos.ts` — `pos_terminals`, `pos_shifts`, `pos_transactions`). Gjenstående:

- **Kasseapp** som PWA (offline-first med IndexedDB-kø + sync-on-reconnect via `clientUuid`-idempotens).
- **Barcode-skanning** via `@zxing/library` (kamera) + HID-Bluetooth-skanner (keyboard-emulering).
- **Kvittering**: ESC/POS over BLE/USB (Star/Epson/Zebra) + e-postkvittering + PDF.
- **Stripe Terminal**: BBPOS WisePOS E + `@stripe/terminal-js`. Pari mot `pos_terminals.hardware_serial`.
- **Skift-håndtering**: åpne med kontant-telling, salg/retur i shift, lukk med differanse-rapport.

### B6. Kiosk-modus

- Egen full-screen-PWA med `display: fullscreen` + Web Lock + `screen.orientation.lock`.
- Stort touch-tema (admin-uavhengig — bor i `client/src/pages/pos/kiosk/`).
- Auto-reset etter inaktivitet (default 90 s, settes per terminal).
- Quick-pay: kort, Vipps QR (callback til `/api/pos/public/vipps/poll`), Apple/Google Pay via Stripe Terminal.

## Datamodell

Alle nye tabeller får `tenant_id` (FK `tenants.id`, `onDelete: cascade`) og `brand_id` der det gir mening. `_ore`-suffiks ⇒ ØRE.

```ts
// shared/schema/channels.ts
export const CHANNEL_TYPES = [
  "amazon", "ebay", "finn", "etsy", "komplett",
  "meta_shop", "tiktok_shop", "pinterest",
  "google_merchant", "bambuser", "commentsold", "live_widget",
  "pos", "kiosk",
] as const;

export const channels = pgTable("channels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  organizationId: varchar("organization_id").references(() => organizations.id),
  brandId: varchar("brand_id").references(() => brands.id),
  type: text("type").notNull(),                  // CHANNEL_TYPES
  name: text("name").notNull(),
  status: text("status").notNull().default("pending_setup"),  // pending_setup|active|paused|error
  // Pekes til connector_secrets-rad. Vi lagrer ALDRI hemmeligheter her.
  credentialsSecretRef: text("credentials_secret_ref"),
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  lastSyncAt: timestamp("last_sync_at"),
  lastSyncError: text("last_sync_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("channels_tenant_type_name_uq").on(t.tenantId, t.type, t.name),
  index("channels_tenant_status_idx").on(t.tenantId, t.status),
  index("channels_brand_idx").on(t.brandId),
]);

export const productChannelAssignments = pgTable("product_channel_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  channelId: varchar("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  productId: varchar("product_id").notNull(),
  variantId: varchar("variant_id"),
  channelSku: text("channel_sku"),
  channelListingId: text("channel_listing_id"),  // ASIN, eBay-itemId, TikTok productId
  priceOverrideOre: integer("price_override_ore"),
  status: text("status").notNull().default("pending"),  // pending|listed|paused|error
  lastError: text("last_error"),
  lastSyncedAt: timestamp("last_synced_at"),
}, (t) => [
  uniqueIndex("pca_channel_product_variant_uq").on(t.channelId, t.productId, t.variantId),
  index("pca_tenant_idx").on(t.tenantId),
  index("pca_status_idx").on(t.channelId, t.status),
]);

export const channelInventoryLevels = pgTable("channel_inventory_levels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  channelId: varchar("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  sku: text("sku").notNull(),
  quantity: integer("quantity").notNull().default(0),
  reservedQuantity: integer("reserved_quantity").notNull().default(0),
  lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("channel_inv_channel_sku_uq").on(t.channelId, t.sku),
]);

export const channelOrders = pgTable("channel_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  channelId: varchar("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  channelOrderId: text("channel_order_id").notNull(),
  matrixcoreOrderId: varchar("matrixcore_order_id"),  // -> orders.id (NB: ingen updated_at)
  status: text("status").notNull().default("received"),
  totalOre: integer("total_ore").notNull(),
  currency: text("currency").notNull().default("NOK"),
  rawPayload: jsonb("raw_payload").notNull(),
  receivedAt: timestamp("received_at").defaultNow().notNull(),
  acknowledgedAt: timestamp("acknowledged_at"),
}, (t) => [
  uniqueIndex("channel_orders_channel_external_uq").on(t.channelId, t.channelOrderId),
  index("channel_orders_tenant_idx").on(t.tenantId),
  index("channel_orders_matrixcore_idx").on(t.matrixcoreOrderId),
]);

// Idempotens-spor (mønster fra accounting_sync_log #2376).
export const channelSyncLog = pgTable("channel_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  channelId: varchar("channel_id").notNull(),
  kind: text("kind").notNull(),                   // publish_product|sync_inventory|pull_orders|webhook
  refId: text("ref_id").notNull(),                // productId / sku / external order id
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status").notNull(),               // ok|error|skipped
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("channel_sync_log_uq").on(t.channelId, t.kind, t.refId, t.idempotencyKey),
  index("channel_sync_log_tenant_idx").on(t.tenantId),
]);

export const channelSyncJobs = pgTable("channel_sync_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  channelId: varchar("channel_id").notNull(),
  kind: text("kind").notNull(),
  status: text("status").notNull().default("pending"),  // pending|running|ok|error
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  itemsProcessed: integer("items_processed").default(0),
  itemsFailed: integer("items_failed").default(0),
  error: text("error"),
}, (t) => [
  index("channel_sync_jobs_channel_idx").on(t.channelId, t.startedAt.desc()),
]);

export const channelCategoryMappings = pgTable("channel_category_mappings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  channelId: varchar("channel_id").notNull(),
  pimCategoryId: varchar("pim_category_id").notNull(),
  externalCategoryId: text("external_category_id").notNull(),  // Browse Node, eBay categoryId
  externalCategoryPath: text("external_category_path"),
}, (t) => [
  uniqueIndex("channel_cat_map_uq").on(t.channelId, t.pimCategoryId),
]);
```

POS-skjemaet ligger i `shared/schema/pos.ts` (uendret). Live-shopping-utvidelse:

```ts
// shared/schema/live-shopping.ts (utvidelse)
export const liveShows = pgTable("live_shows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  brandId: varchar("brand_id"),
  frontId: varchar("front_id"),
  channelId: varchar("channel_id"),               // bambuser|commentsold|live_widget
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  startsAt: timestamp("starts_at").notNull(),
  endsAt: timestamp("ends_at"),
  status: text("status").notNull().default("scheduled"),  // scheduled|live|ended|archived
  bambuserShowId: text("bambuser_show_id"),
  commentsoldEventId: text("commentsold_event_id"),
  streamUrl: text("stream_url"),                  // HLS for egen widget
  replayUrl: text("replay_url"),
  posterUrl: text("poster_url"),
}, (t) => [uniqueIndex("live_shows_tenant_slug_uq").on(t.tenantId, t.slug)]);

export const liveShowProducts = pgTable("live_show_products", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  showId: varchar("show_id").notNull().references(() => liveShows.id, { onDelete: "cascade" }),
  productId: varchar("product_id").notNull(),
  pinnedAt: timestamp("pinned_at"),
  unpinnedAt: timestamp("unpinned_at"),
  position: integer("position").notNull().default(0),
});

export const liveShowEvents = pgTable("live_show_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  showId: varchar("show_id").notNull(),
  kind: text("kind").notNull(),                   // pin|unpin|chat|buy_completed
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [index("live_show_events_show_idx").on(t.showId, t.createdAt.desc())]);
```

## Kode-arkitektur

```
server/services/channels/
  types.ts                       (eksisterer — ChannelAdapter, SyncResult, PullOrdersResult)
  marketplace-base.ts            (eksisterer — fetch-helper, secret-store, assignment-helpers)
  bambuser-adapter.ts            (LEVERT)
  amazon-adapter.ts              (NY)
  ebay-adapter.ts                (NY)
  finn-adapter.ts                (NY)
  etsy-adapter.ts                (NY)
  komplett-adapter.ts            (NY)
  meta-shop-adapter.ts           (NY)
  tiktok-shop-adapter.ts         (NY — gjenbruker tiktokRequest fra ad-platforms)
  pinterest-adapter.ts           (NY)
  google-merchant-adapter.ts     (NY)
  commentsold-adapter.ts         (NY)
  live-widget-adapter.ts         (NY — egen stream-bro)
  channel-router.ts              (NY — orkestrerer adaptere mot assignments)
  channel-registry.ts            (NY — Map<ChannelType, ChannelAdapter>)
  inventory-reservation.ts       (NY — sentralt reserve/release for å hindre overselg)

server/services/feed-generator/
  google-shopping-feed.ts        (NY — RSS 2.0 + g: namespace)
  meta-catalog-feed.ts           (NY — CSV)
  pinterest-feed.ts              (NY — TSV)
  feed-token.ts                  (NY — HMAC-signert URL)

server/services/pos/
  shift-service.ts               (open/close/cash-count)
  transaction-service.ts         (sale/refund + idempotens via clientUuid)
  receipt-renderer.ts            (ESC/POS + PDF)
  pairing-service.ts             (pairingToken → authToken-rotasjon)
  stripe-terminal-bridge.ts      (PaymentIntent + connection-token)

server/scheduler/
  channel-sync-jobs.ts           (NY — registreres i scheduler/index.ts)

server/routes/
  admin-channels.ts              (NY)
  admin-pos.ts                   (NY)
  admin-live-shopping.ts         (utvid eksisterende)
  pos-public.ts                  (NY — PWA-API)
  webhooks-marketplace.ts        (utvid — felles dispatcher pr. channelType)
  feeds-public.ts                (NY — /feeds/...)

shared/schema/
  channels.ts                    (NY)
  pos.ts                         (LEVERT)
  live-shopping.ts               (utvid)

client/src/pages/admin/
  salg/kanaler/index.tsx                 (KanalerHub)
  salg/kanaler/[id]/oversikt.tsx
  salg/kanaler/[id]/produkter.tsx
  salg/kanaler/[id]/ordre.tsx
  salg/kanaler/[id]/innstillinger.tsx
  butikk/terminaler/index.tsx
  butikk/skift/index.tsx
  butikk/kvitteringsmaler.tsx
  innhold/live/index.tsx
  innhold/live/[id]/regi.tsx

client/src/pages/pos/
  index.tsx                      (kasseapp-shell)
  kasse.tsx                      (salgs-skjerm)
  skift.tsx                      (åpne/lukke)
  kiosk/index.tsx                (kiosk-tema)

client/src/components/admin/channels/
  ChannelCard.tsx
  ChannelStatusBadge.tsx
  PushToChannelDialog.tsx
  CategoryMappingTable.tsx
```

Adapter-grensesnittet (allerede i `server/services/channels/types.ts`, gjentatt for konkretisering):

```ts
export interface ChannelAdapter {
  type: ChannelType;
  publishProduct?(channel: Channel, productId: string): Promise<SyncResult>;
  syncProducts(channel: Channel): Promise<SyncResult>;
  syncInventory(channel: Channel): Promise<SyncResult>;
  syncPrices(channel: Channel): Promise<SyncResult>;
  pullOrders(channel: Channel, sinceIso?: string): Promise<PullOrdersResult>;
  acknowledgeOrder(channel: Channel, channelOrderId: string): Promise<void>;
  updateFulfillment(
    channel: Channel,
    channelOrderId: string,
    payload: { trackingNumber: string; carrier: string; shippedAt?: Date },
  ): Promise<void>;
  handleWebhook?(
    channel: Channel,
    headers: Record<string, string>,
    rawBody: Buffer,
  ): Promise<{ accepted: boolean; eventId?: string }>;
  testConnection(channel: Channel): Promise<{ ok: boolean; message: string }>;
}
```

Kjerne-funksjons-signaturer (uten implementasjon):

```ts
// server/services/channels/channel-registry.ts
export function registerChannelAdapter(adapter: ChannelAdapter): void;
export function getChannelAdapter(type: ChannelType): ChannelAdapter;

// server/services/channels/channel-router.ts
export async function publishProductToChannel(
  tenantId: string, channelId: string, productId: string, opts?: { idempotencyKey?: string },
): Promise<SyncResult>;
export async function pullOrdersForAllChannels(tenantId: string): Promise<{ channels: number; orders: number }>;

// server/services/channels/inventory-reservation.ts
export async function reserveStockForChannelOrder(
  tenantId: string, channelOrderId: string, lines: { sku: string; qty: number }[],
): Promise<{ ok: boolean; conflicts?: { sku: string; available: number }[] }>;
export async function releaseStockForChannelOrder(channelOrderId: string): Promise<void>;

// server/services/feed-generator/google-shopping-feed.ts
export async function buildGoogleShoppingFeed(tenantId: string, brandId: string): Promise<string>;
export function signedFeedUrl(tenantId: string, brandId: string, kind: "google" | "meta" | "pinterest"): string;

// server/services/pos/shift-service.ts
export async function openShift(input: { terminalId: string; userId: string; openingCashOre: number }): Promise<PosShift>;
export async function closeShift(input: { shiftId: string; userId: string; closingCashOre: number }): Promise<{ shift: PosShift; varianceOre: number }>;

// server/services/pos/transaction-service.ts
export async function recordPosSale(input: {
  shiftId: string; terminalId: string; lines: PosLine[]; paymentMethod: PosPaymentMethod;
  amountOre: number; clientUuid: string; metadata?: Record<string, unknown>;
}): Promise<PosTransaction>;
export async function refundPosTransaction(input: { transactionId: string; userId: string; reason: string }): Promise<PosTransaction>;
```

## API-endepunkter

### Admin (`/api/admin/...`) — krever `tenantContext`

| Metode | Path | Request | Response |
|---|---|---|---|
| GET | `/api/admin/channels` | — | `{ channels: Channel[] }` |
| POST | `/api/admin/channels` | `{ type, name, brandId?, settings }` | `{ channel: Channel, pairingHint? }` |
| PATCH | `/api/admin/channels/:id` | `{ name?, status?, settings? }` | `{ channel }` |
| POST | `/api/admin/channels/:id/test` | — | `{ ok, message }` |
| POST | `/api/admin/channels/:id/sync` | `{ kind: "products"\|"inventory"\|"prices"\|"orders" }` | `{ jobId, status }` |
| GET | `/api/admin/channels/:id/sync-jobs` | `?limit=50` | `{ jobs: ChannelSyncJob[] }` |
| POST | `/api/admin/channels/:id/products/assign` | `{ productIds: string[], channelSku?: string }` | `{ assigned: number }` |
| GET | `/api/admin/channels/:id/orders` | `?status=...&limit=50` | `{ orders: ChannelOrder[] }` |
| POST | `/api/admin/channels/:id/category-mappings` | `{ pimCategoryId, externalCategoryId, externalCategoryPath }` | `{ mapping }` |
| POST | `/api/admin/pos/terminals` | `{ name, location, kind, frontId? }` | `{ terminal, pairingToken }` |
| POST | `/api/admin/pos/terminals/:id/rotate-pairing` | — | `{ pairingToken }` |
| GET | `/api/admin/pos/shifts` | `?terminalId=&from=&to=` | `{ shifts: PosShift[] }` |
| POST | `/api/admin/live-shopping` | `{ slug, title, startsAt, channelId }` | `{ show }` |
| POST | `/api/admin/live-shopping/:id/products` | `{ productIds: string[] }` | `{ pinned: number }` |

Alle `POST` aksepterer `Idempotency-Key`-header. Server deduper på (`tenantId`, `channelId`, kind, refId, key) i `channel_sync_log`.

### Public storefront (`/api/storefront/v1/...`) — per-front

Ingen NYE endepunkter for B1/B2/B3 — disse er server-til-server. For live-widget:

| Metode | Path | Request | Response |
|---|---|---|---|
| GET | `/api/storefront/v1/live-shows` | — | `{ shows: LiveShowSummary[] }` |
| GET | `/api/storefront/v1/live-shows/:slug` | — | `{ show, products, events }` |
| WS | `/api/storefront/v1/live-shows/:slug/events` | — | stream av `LiveShowEvent` (pin/unpin/chat) |

### POS PWA (`/api/pos/public/...`) — Bearer = `pos_terminals.authToken`

| Metode | Path | Request | Response |
|---|---|---|---|
| POST | `/api/pos/public/pair` | `{ pairingToken, deviceFingerprint }` | `{ authToken, terminal }` |
| POST | `/api/pos/public/heartbeat` | — | `{ serverTime }` |
| POST | `/api/pos/public/shifts/open` | `{ openingCashOre }` | `{ shift }` |
| POST | `/api/pos/public/shifts/:id/close` | `{ closingCashOre }` | `{ shift, varianceOre }` |
| POST | `/api/pos/public/transactions` | `{ shiftId, lines, paymentMethod, amountOre, clientUuid, metadata }` | `{ transaction }` |
| POST | `/api/pos/public/transactions/:id/refund` | `{ reason }` | `{ transaction }` |
| GET | `/api/pos/public/products/lookup` | `?barcode=...` | `{ product, priceOre }` |
| POST | `/api/pos/public/stripe-terminal/connection-token` | — | `{ secret }` |

### Public feeds (`/feeds/...`) — HMAC-signert URL

| Metode | Path | Beskrivelse |
|---|---|---|
| GET | `/feeds/:tenantSlug/:brandSlug/google-shopping.xml?token=...` | Google Merchant feed (RSS 2.0) |
| GET | `/feeds/:tenantSlug/:brandSlug/meta-catalog.csv?token=...` | Meta Catalog Batch |
| GET | `/feeds/:tenantSlug/:brandSlug/pinterest.tsv?token=...` | Pinterest Catalog |

### Webhooks (`/api/webhooks/marketplace/:channelType/:channelId`)

Dispatchet til `adapter.handleWebhook()`. Felles HMAC-verifisering i `webhooks-marketplace.ts`. Bambuser-pattern (`x-bambuser-signature`) er referansen.

## UI-overflater

Alle ruter under `.admin-nerve-scope`. Komponenter bruker shadcn/ui + TanStack Query.

- **`/admin/salg/kanaler`** (`client/src/pages/admin/salg/kanaler/index.tsx`)
  - Topp-rad: KPI-kort (aktive kanaler, dagens nye ordre, lager-konflikter siste 24t).
  - Grid med `ChannelCard` per kanal: type-ikon, navn, status-badge (grønn/gul/rød), siste-sync-tid, knapp "Synk nå".
  - "Legg til kanal"-knapp åpner `<NyKanalDialog>` med kanal-type-velger.
- **`/admin/salg/kanaler/:id/oversikt`**: graf over sync-jobber siste 7 d, feilliste fra `channelSyncLog` med status=error.
- **`/admin/salg/kanaler/:id/produkter`**: tabell over `productChannelAssignments`, bulk-aksjoner (assign/unassign/sett pris-override).
- **`/admin/salg/kanaler/:id/ordre`**: ordre-liste fra `channel_orders` med `matrixcoreOrderId`-lenke til ordre-detalj.
- **`/admin/salg/kanaler/:id/innstillinger`**: kategori-mapping, credentials (read-only ref), webhook-URL + roterings-knapp.
- **`/admin/butikk/terminaler`**: terminal-liste + pair-QR-modal.
- **`/admin/butikk/skift`**: skift-rapport med differanse-flagg.
- **`/admin/butikk/kvitteringsmaler`**: WYSIWYG-mal-redaktør.
- **`/admin/innhold/live`**: planlagte/live/arkiverte sendinger.
- **`/admin/innhold/live/:id/regi`**: regi-konsoll under sending — pin/unpin produkter, se chat, kjøp-stream.

POS-PWA (egen entry, ikke under `.admin-nerve-scope`):

- **`/pos`** — låsskjerm med PIN.
- **`/pos/kasse`** — venstre: produktsøk + barcode-input, midt: kvittering-draft, høyre: betal-knapper.
- **`/pos/skift`** — åpne/lukke med kontant-felter.
- **`/pos/kiosk`** — full-screen, stort tema, auto-reset-timer.

## Avhengigheter

**Kryss-kategori:**
- **C. PIM/DAM** (kritisk) — kanal-publisering krever rene attributter, GTIN, kategori-tre, godkjente bilder. Uten C får hver kanal feil data og blir suspendert.
- **A. BaaS** — kanal-API-er eksponeres etter samme mønster.
- **G. Søk** — produktsøk i POS-kasse bruker samme indeks.
- **H. CDP** — POS-transaksjoner skal feedes til CDP for unified customer-graph.
- Eksisterende **lager-modul** må kunne reservere på kanal-nivå (ny `inventory-reservation.ts`).
- Eksisterende **`orders`** brukes — husk: ingen `updated_at`-kolonne.
- Eksisterende **`accounting_sync_log`**-mønster gjenbrukes i `channel_sync_log`.

**Tekniske eksterne:**
- Marketplace-API-er: Amazon SP-API (LWA + sigv4), eBay Sell, Etsy v3, Finn, Komplett.
- Social: Meta Graph (Catalog Batch), TikTok Shop Open Platform, Pinterest API.
- Google: Content API for Shopping + Merchant Center.
- Live: Bambuser (levert), CommentSold REST + webhook, Mux/Cloudflare Stream for egen widget.
- POS hardware: `@stripe/terminal-js`, BBPOS WisePOS E, ESC/POS-printere (Star/Epson/Zebra) over BLE/USB.
- npm: `@zxing/library` (barcode), `pdfkit` + `escpos` (kvittering), `aws4` (Amazon sigv4), `xml2js` (eBay/Amazon XML), `bullmq` (vurderes for sync-kø ved volum > 10k items/min — i første omgang holder vi oss til Postgres-NOTIFY).

## Sprint 0

Hver task er 1–3 dager. Filstier under er primær-touch-points.

### Task B-S0-1: Channel-fundament i Drizzle + registry

Beskrivelse: opprett `shared/schema/channels.ts` (alle tabeller fra "Datamodell"-seksjonen), kjør `npm run db:push -- --force`, opprett `server/services/channels/channel-registry.ts` med `registerChannelAdapter`/`getChannelAdapter`, register Bambuser i registry ved boot. Ensure-only-objekter MÅ ligge i Drizzle (Task #2381-guard).

Akseptanse:
- `channels`, `product_channel_assignments`, `channel_inventory_levels`, `channel_orders`, `channel_sync_log`, `channel_sync_jobs`, `channel_category_mappings` finnes i DB med `tenant_id` + indexes som spec-et.
- `getChannelAdapter("bambuser")` returnerer eksisterende adapter.
- `npm run db:check-drift` exit 0 etter migrasjon.

Filer: `shared/schema/channels.ts`, `shared/schema/index.ts`, `server/services/channels/channel-registry.ts`, `server/index.ts` (boot-hook).

### Task B-S0-2: Admin-API for kanaler

Beskrivelse: route-handler `server/routes/admin-channels.ts` med GET/POST/PATCH/test/sync-endepunkter (se API-tabell). Bruker `req.tenantContext` for filtrering. Alle muterende kall logger til `audit_logs` med `acting_as_user_id` og `tenant_id`.

Akseptanse:
- Endepunkter respekterer tenant-scope (en `tenant_owner` ser bare egne kanaler).
- `Idempotency-Key` deduper via `channel_sync_log`.
- Kanal-oppretting krever `canAdminTenant(roles)`.
- Audit-logg-rad opprettes per mutasjon.

Filer: `server/routes/admin-channels.ts`, `server/routes/index.ts`.

### Task B-S0-3: Google Merchant Center feed-generator

Beskrivelse: `server/services/feed-generator/google-shopping-feed.ts` bygger RSS 2.0 + `g:`-namespace fra produkter scopet til (tenantId, brandId). Public route `GET /feeds/:tenantSlug/:brandSlug/google-shopping.xml?token=...` med HMAC-signert URL (env `FEED_SIGNING_SECRET`).

Akseptanse:
- Feed validerer mot Google Merchant feed-skjema (testet mot `feedvalidator.org`).
- Token feil ⇒ 403; token utløpt ⇒ 410.
- Feed cachet i `SharedCache` med 15 min TTL og invalidert ved produkt-endring (`storefront-list-cache`-hook).
- 1000-produkt-feed bygges på < 800 ms warm.

Filer: `server/services/feed-generator/google-shopping-feed.ts`, `server/services/feed-generator/feed-token.ts`, `server/routes/feeds-public.ts`.

### Task B-S0-4: Amazon SP-API skjelett-adapter (auth + listing-publish)

Beskrivelse: `server/services/channels/amazon-adapter.ts` implementerer `ChannelAdapter` med `testConnection`, `publishProduct` (PUT listing). LWA-OAuth + AWS sigv4-signering. Stub-modus når credentials mangler (samme mønster som Bambuser).

Akseptanse:
- `testConnection` returnerer `{ok:true}` mot SP-API sandbox.
- `publishProduct` upserter ASIN og oppdaterer `productChannelAssignments.channelListingId`.
- Mangler credentials ⇒ kanal-status `pending_setup`, ingen krasj.
- Sync-resultat logges i `channel_sync_jobs` + `channel_sync_log`.

Filer: `server/services/channels/amazon-adapter.ts`, `server/services/channels/marketplace-base.ts` (utvid hvis nødvendig).

### Task B-S0-5: Inventory reservation-tjeneste

Beskrivelse: `server/services/channels/inventory-reservation.ts` med `reserveStockForChannelOrder`/`releaseStockForChannelOrder`. Bruker Postgres row-lock + dekrement på `channel_inventory_levels.reservedQuantity`. Idempotent via `channelOrderId`.

Akseptanse:
- Samtidige reservasjoner av siste enhet i to kanaler resulterer i nøyaktig én `ok:true`.
- Release er idempotent.
- Konflikt returneres med `available`-tall per SKU.
- Integrasjons-test mot Bambuser-webhook viser at reservasjon kjøres før `decrementStockForOrder`.

Filer: `server/services/channels/inventory-reservation.ts`, `server/services/channels/bambuser-adapter.ts` (hook inn).

### Task B-S0-6: POS-pairing + auth-token-rotasjon

Beskrivelse: `server/services/pos/pairing-service.ts` + `server/routes/pos-public.ts` for `POST /api/pos/public/pair`. Pairing-token engangs, byttes til `authToken` ved første bruk. Admin-endepunkt for å rotere.

Akseptanse:
- `pairingToken` blir invalidert etter første vellykkede bruk.
- `authToken` lagres som SHA-256-hash i DB (klartekst kun returnert én gang).
- Heartbeat oppdaterer `last_seen_at`.
- Disable av terminal nullstiller `authToken`.

Filer: `server/services/pos/pairing-service.ts`, `server/routes/pos-public.ts`, `server/routes/admin-pos.ts`.

### Task B-S0-7: Admin-UI — Salgskanaler-hub

Beskrivelse: `client/src/pages/admin/salg/kanaler/index.tsx` + `ChannelCard.tsx` + `NyKanalDialog.tsx`. TanStack Query mot `/api/admin/channels`. Test-knapp viser inline-resultat.

Akseptanse:
- Liste laster < 300 ms warm fra cache.
- Status-badge viser riktig farge etter `channels.status` + `lastSyncError`.
- "Synk nå" trigger jobb og toaster resultat.
- Hverdagsnorsk gjennomgående, ingen emojis.

Filer: `client/src/pages/admin/salg/kanaler/index.tsx`, `client/src/components/admin/channels/*`.

### Task B-S0-8: Webhook-dispatcher for marketplaces

Beskrivelse: `server/routes/webhooks-marketplace.ts` blir en felles dispatcher som finner adapter via `channelType`, verifiserer HMAC og kaller `adapter.handleWebhook()`. Bambuser-route (eksisterende) flyttes til samme dispatcher.

Akseptanse:
- Ukjent `channelType` ⇒ 404, ikke 500.
- Manglende/feil signatur ⇒ 401 + audit-logg.
- Bambuser fortsetter å virke uendret.
- Idempotens via `channel_sync_log` med `kind="webhook"` + ekstern event-id.

Filer: `server/routes/webhooks-marketplace.ts`, `server/services/channels/bambuser-adapter.ts` (legg til `handleWebhook`).

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Sprint 0 (B-S0-1 t.o.m. B-S0-8). Google Merchant feed live. Amazon-adapter i sandbox. Salgskanaler-hub i admin. | 3 uker |
| **MVP-2** | Meta Commerce (IG + FB Shop) end-to-end + Pinterest feed. Kategori-mapping-UI. | 2 uker |
| **V1** | Amazon SP-API prod (produkter ut, ordre inn, lager-sync hver 5. min). Reservation-engine i prod-bruk. eBay-adapter. | 4 uker |
| **V1.1** | Etsy + Finn + Komplett. CommentSold-bro. Gjenbruk av base-mønstret. | 3 uker |
| **V2** | TikTok Shop. Google Local Inventory. Egen live-widget MVP (HLS + pin-overlay). | 4 uker |
| **V2-POS** | POS-PWA MVP: pairing, kasse, skift, kontant + kort (Stripe Terminal), e-postkvittering, ESC/POS-printer-bro. | 5 uker |
| **V3** | Live-widget V2 (replay-arkiv, chat-WS), full kvitterings-PDF, Bluetooth-barcode, fullført offline-kø. | 4 uker |
| **V3-Kiosk** | Kiosk-modus, auto-reset, Vipps QR, selvbetjenings-flyt. | 2 uker |

## Risiko + åpne valg

1. **Amazon SP-API kompleksitet**: krever Seller Central-konto, brand-registry, kategori-godkjenning per ASIN, og `restricted-data-token` for PII. *Tiltak*: pilotere med én tenant (Ditt Selskap) først, holde adapter i sandbox-modus 4 uker før prod.
2. **Lager-konflikt på siste enhet**: to kanaler selger samme SKU samtidig. *Tiltak*: sentral `inventory-reservation.ts` med Postgres row-lock + buffer-prosent per kanal (default 5 %). Bruk `SELECT ... FOR UPDATE` i samme transaksjon som decrement.
3. **Pris-strategi per kanal**: skal pris være lik over alt (MAP-policy) eller kanal-spesifikt? *Tiltak*: `productChannelAssignments.priceOverrideOre` (nullable) — null = arve fra unified pricing-resolver. UI gjør valget eksplisitt per produkt.
4. **POS-hardware-sertifisering**: Stripe Terminal er trygt, men ESC/POS-printere finnes i 30+ varianter. *Tiltak*: støtte Star, Epson, Zebra ut av boksen; resten via "generic ESC/POS"-driver med advarsel. Vipps QR fungerer som universal-fallback.
5. **Live shopping eget vs. Bambuser**: bygge full video-stack er tungt (HLS-transcoding, CDN, WS-skalering). *Tiltak*: lansere egen widget med Mux/Cloudflare Stream som transport-layer i V2; full self-host som V3-vurdering.
6. **Webhook-flom**: Amazon kan sende 100+ events/min ved store kampanjer. *Tiltak*: `channel_sync_log`-idempotens + Postgres-NOTIFY-kø, dimensjonere `bullmq` som backup-plan ved > 10k/min.
7. **Multi-tenant secret-isolasjon**: én tenant skal ALDRI kunne lese en annens API-key. *Tiltak*: `connector_secrets` er allerede per-tenant; legge til assertion i `getSecret()` mot `req.tenantContext.tenantId`.
8. **Cross-front mapping**: ett brand selges på flere fronter — hvilken pris/SKU vinner mot Amazon? *Tiltak*: kanaler scopes til `brandId` (ikke `frontId`), pris kommer fra brand-default + per-kanal-override.
9. **Kvitterings-jus (NS 4102 + bokføringsforskriften)**: kasse-kvittering må være sekvensiell og uforanderlig. *Tiltak*: kvitterings-nummer hentes fra eksisterende sekvens i `accounting`-modulen, `pos_transactions` får `receipt_no` immutable etter opprett.

## Performance/skaleringsbudsjett

| Område | Mål |
|---|---|
| Admin-API `GET /api/admin/channels` | P50 80 ms / P95 200 ms (warm cache) |
| `POST /api/admin/channels/:id/sync` enqueue | P50 120 ms / P95 300 ms |
| Channel webhook (Bambuser/Amazon) | P50 150 ms / P95 500 ms (inkl. HMAC + DB-insert) |
| Google Shopping feed-build (1000 produkter) | < 800 ms warm, < 2.5 s cold |
| POS `POST /api/pos/public/transactions` | P50 60 ms / P95 180 ms |
| POS barcode-lookup | P50 40 ms / P95 120 ms |
| Live-widget WS event-fanout | < 200 ms fra pin til klient |
| Inventory reservation (1 SKU) | P50 25 ms / P95 80 ms (uten lock-contention) |
| Sync-throughput Amazon listings | 500 produkter/min sustained |
| Sync-throughput inventory | 5000 SKU/min (5-min-syklus dekker 25k SKU) |

**Lagrings-prognose (12 mnd, 50 tenanter, gjennomsnitt 5 kanaler hver):**

| Tabell | Rad-vekst/mnd | Etter 12 mnd | Indeks-størrelse-estimat |
|---|---|---|---|
| `channel_orders` | ~150k | ~1.8M | ~600 MB (rawPayload jsonb dominerer) |
| `channel_sync_log` | ~3M | ~36M | ~4.5 GB — **må partisjoneres på `created_at` månedlig fra V1** |
| `channel_sync_jobs` | ~250k | ~3M | ~250 MB |
| `channel_inventory_levels` | semi-statisk, ~250k rader totalt | 250k | 30 MB |
| `pos_transactions` | ~500k | ~6M | ~1.2 GB (jsonb lines) |
| `live_show_events` | ~2M | ~24M | ~3 GB — partisjonering per show-måned |

Cache: `channels`-liste, kategori-mappinger og feed-output cachet i `SharedCache` (Postgres-NOTIFY-bus i prod). Invalidering trigget av PATCH på `channels`/`productChannelAssignments` og av PIM-produkt-endringer (ekisterende `storefront-list-cache`-hook utvides).
