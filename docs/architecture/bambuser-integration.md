# Bambuser Live Shopping (Task #2379)

Bambuser One-to-Many er live-shopping-plattformen vi bruker for streamede salgs-shows. MatrixCORE pusher produktkatalog og kobler produkter til konkrete sendinger; Bambuser pusher salg tilbake via webhook, og vi materialiserer dem som ekte ordrer med `source_kind = 'bambuser'`.

## Komponenter

- `server/services/channels/bambuser-adapter.ts` — adapter (`syncProducts`, `syncInventory`, `syncPrices`, `pullOrders=noop`, `testConnection`, `updateFulfillment`) + `syncProductsToBambuserShow(channel, showId, refs[])`.
- `server/routes/marketplace-webhooks.ts` — `case "bambuser"` for HMAC-signering (`x-bambuser-signature`) og `extractOrders`-shape, inkl. `createBambuserOrder()` som inserter `orders` + `order_items` og kaller `decrementStockForOrder` mot `stock_per_warehouse`.
- `server/routes/admin-live-shopping.ts` — `POST /api/admin/live-shopping/:id/bambuser-sync` for å pushe show-produkter, og `bambuserShowId`-felt på create/update.
- `shared/schema/live-shopping.ts` — kolonnen `live_shows.bambuser_show_id` (NULL = ikke koblet).
- `server/services/live-shopping-ensure.ts` — idempotent `ALTER TABLE` for kolonnen.

## Konfigurasjon

Bambuser-kanal opprettes under **Salgskanaler** med `type = bambuser`:

| Felt | Plassering | Kommentar |
| --- | --- | --- |
| `workspace_id` | `channels.settings` | Bambuser organization-id (kreves) |
| `region` | `channels.settings` | `eu` (default) eller `us` |
| `currency` | `channels.settings` | ISO-4217, default fra produkt |
| `storefront_base_url` | `channels.settings` | Overstyrer `STOREFRONT_PUBLIC_URL` for produkt-lenker |
| `api_key` | `connector_secrets` | Bearer fra Bambuser → Settings → API keys |
| `webhook_secret` | `connector_secrets` | HMAC-secret for `x-bambuser-signature` |

Globale env-fallback er ikke nødvendig — alt scoped per kanal. Når `api_key` mangler returnerer alle adapter-metoder no-op og kanalen markeres `pending_setup` (stub-fallback).

## Webhook

Endepunkt: `POST /api/webhooks/marketplace/bambuser/:channelId`

Forventet payload (purchase.completed):

```json
{
  "event": "purchase.completed",
  "data": {
    "order": {
      "id": "bmb_ord_1",
      "show_id": "show_42",
      "total": 599.0,
      "currency": "NOK",
      "customer": { "email": "k@x.no", "first_name": "Kari", "last_name": "Nordmann", "phone": "+4799999999" },
      "products": [{ "ref": "royal-tan", "quantity": 2, "price": 299.5, "title": "Ditt Produkt" }]
    }
  }
}
```

Pris-felter konverteres til ØRE før insert i `orders.order_value` og `order_items.unit_price` (jf. replit.md gotcha). Lagre-dekrement skjer via `decrementStockForOrder(orderId)` som leser `order_items` og dekrementerer `stock_per_warehouse`.

## Synk fra admin

Marketer åpner et show, fyller inn Bambuser-show-id og trykker "Synk til Bambuser":

1. Adminclient: `POST /api/admin/live-shopping/:id/bambuser-sync` med valgfri `{ bambuserShowId }`.
2. Server finner Bambuser-kanal scoped til frontens tenant (front-spesifikk først, ellers tenant-wide).
3. `syncProductsToBambuserShow(channel, showId, productSlugs[])` → `PUT /api/v1/shows/:showId/products`.
4. Hvis admin sendte ny `bambuserShowId`, persisteres den på `live_shows`.
5. Audit-log: `live_shopping.bambuser_sync`.

## Stub-fallback

Adapteret skiller mellom "kanalen finnes men er ikke konfigurert" (returnerer no-op + markerer `pending_setup`) og "kanalen mangler helt" (412 fra sync-endepunktet). Det betyr at scheduler-runs ikke krasjer når Bambuser ikke er ferdig satt opp, og admin-UI får tydelig feilmelding ("Ingen Bambuser-kanal er konfigurert").
