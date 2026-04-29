# 3PL-integrasjon

Task #223 (T2). Definerer kontrakten 3PL-partnere bruker for å hente
ordre, melde sending, kansellere og pushe tracking-events. Bygd slik at
en ny lager-partner kan kobles på uten å lese kode — bare denne docen.

## Datamodell

`shared/schema/billing.ts` (samme fil som faktura — tett koblet):

### `shipments`
| Felt | Type | Forklaring |
| --- | --- | --- |
| `id` | uuid | PK |
| `orderId` | uuid | FK orders |
| `frontId` | uuid | front |
| `partnerId` | text | matcher `system_settings.partners.{key}` |
| `providerRef` | text | 3PL sin egen id (idempotency-key inn) |
| `trackingNumber` | text | tildelt ved shipped |
| `carrier` | text | `postnord`/`bring`/`helthjem` |
| `status` | text | `pending`/`picking`/`shipped`/`delivered`/`returned`/`cancelled` |
| `events` | jsonb[] | tracking-events fra carrier |
| `shippedAt` | timestamp | |
| `deliveredAt` | timestamp | |
| `cancelledAt` | timestamp | |
| `cancelReason` | text | |
| `createdAt` / `updatedAt` | timestamp | |

Indekser på `orderId`, `trackingNumber`, `status`, `partnerId`.

## Auth

Per partner: API-nøkkel SHA-256-hashet og lagret i
`system_settings.threepl_partners[partnerId].apiKeyHash`. Hver request
må sende:

| Header | Innhold |
| --- | --- |
| `X-3PL-Partner` | Partner-ID (string) |
| `X-3PL-Key`     | Klar-tekst API-nøkkel (sammenliknes mot hash) |
| `X-3PL-Sign`    | HMAC-SHA-256 av `${ts}\n${method}\n${path}\n${body}` med `apiSecret` |
| `X-3PL-TS`      | Unix-ms timestamp (avvises hvis > 5 min skew) |

Middleware `requireThreePlAuth` (`server/services/threepl/api-key-auth.ts`)
setter `req.threeplPartner = { id, name }` ved suksess. Innebygd
rate-limit pr. partner (60 req/min) implementert i samme middleware.

## Endepunkter (faktisk implementert)

Definert i `server/routes/threepl.ts` — alle krever `requireThreePlAuth`:

### `POST /api/3pl/v1/pending`
Returnerer ordre klare for plukk (`status='ready_to_ship'`,
`engine='internal'`, ingen aktivt skipment). Atomisk fakturanummer-
tildeling for ordre med `deliveryMethod='in_package'` skjer her — én og
samme transaksjon oppretter `shipment`-rad og kaller
`InvoiceService.issueInvoice()`.

Respons:
```json
{
  "orders": [{
    "orderId": "ord-1",
    "shipmentId": "ship-1",
    "shippingAddress": { "name": "...", "address": "...", "zipCode": "...", "city": "..." },
    "items": [{ "sku": "...", "name": "...", "qty": 2 }],
    "documents": {
      "invoicePdf": "https://signed-url..." | null,
      "packingList": "https://signed-url...",
      "withdrawalForm": "https://signed-url..."
    },
    "withdrawalDeadline": "2026-05-13T..."
  }]
}
```

### `POST /api/3pl/v1/shipped`
Body: `{ shipmentId | orderId, providerRef, trackingNumber, carrier, shippedAt? }`.
Idempotent på `(partnerId, providerRef)` (unik indeks i DB). Setter
`shipments.shippedAt`, `orders.status='shipped'`, og hvis
`engine='internal' AND deliveryMethod='email'` →
`InvoiceService.issueInvoice` + e-post-outbox-enqueue.

### `POST /api/3pl/v1/cancelled`
Body: `{ shipmentId | orderId, reason, providerRef? }`. Markerer
skipment cancelled. Hvis faktura allerede utstedt → automatisk
`InvoiceService.creditInvoice` (kreditnota med samme totalsum, motbokføres
i regnskapet).

### `POST /api/3pl/v1/tracking`
Body: `{ trackingNumber, events: [{ type, occurredAt, location?, rawId?, raw? }] }`.
Append til `shipments.events` med dedup på `rawId`. Hvis event-type=
`delivered`: `shipments.deliveredAt = occurredAt`,
`orders.withdrawalDeadline = deliveredAt + 14d`. (Withdrawal-handling
fortsetter i T3 / kunde-portal.)

## Tracking-poller

Cron hver 6. time (`server/services/threepl/tracking-poller.ts`). For hver
åpen `shipment` (status in shipped|picking, deliveredAt null):

1. Map `carrier` → adapter (`postnord`, `bring`, `helthjem`).
2. Adapter henter status fra carrier-API med `trackingNumber`.
3. Append nye events til `shipments.events` (dedup på event-id).
4. Oppdater status-felt.

Adapter-kontrakt:
```ts
interface CarrierAdapter {
  name: string;
  fetchEvents(trackingNumber: string): Promise<TrackingEvent[]>;
}
```

V1 implementerer stubs som returnerer tom liste hvis ikke creds finnes —
gir kjørbar pipeline før partner-API-keys er satt opp. Reelle adapter-
implementasjoner kommer ved partner-onboarding.

## Idempotens

- `providerRef` på shipped/cancelled-endepunkter er unik per partner.
  Gjentatte kall returnerer eksisterende skipment uten side-effekter.
- Fakturanummer-tildeling skjer kun én gang per ordre (sjekk på
  `invoices.invoiceNumber IS NOT NULL`).
- Tracking-events deduppes på `(eventType, occurredAt)`.

## Hub-plassering

3PL-konnektor-konfigurasjon (API-keys, partner-navn) ligger under
**koblinger**-hub. Faktura/regnskap som genereres via 3PL-flyten ligger
under **nettbutikk**-hub.

## Woo-shipment-mapping

`server/woo-webhook.ts` lytter på Woo `order.completed` og kaller samme
`shipmentService.markShipped()` slik at Woo og internal-ordre går gjennom
samme regnskaps- og e-post-trigger.
