# Eksterne Markedsplasser (Amazon & eBay) - Teknisk Spesifikasjon

**Modul**: Marketplace Sync Engine  
**Versjon**: 1.0  
**Mål**: Synkronisere produktkatalog og ordre mellom MatrixCore og eksterne kanaler (Amazon SP-API, eBay Trading/Fulfillment API).

## Arkitektur

Modulen er bygget som en "Adapter-pattern" backend-tjeneste (`MarketplaceAdapter` interface) kombinert med et dedikert skjema for å holde styr på tenanters oppkoblinger.

1. **`external_sales_channels`**: Hver row er en kanal (f.eks. "Amazon UK") knyttet til en `tenantId`. Holder på API keys.
2. **`external_channel_products`**: Mappes 1-til-1 mellom en lokal `productId` og et markedsplass-hjem (f.eks. ASIN for Amazon).
3. **`orders.external_channel_id`**: For å tracke ordre som kommer _inn_ fra Amazon/eBay, og rute omsetningen riktig.

## Synkroniserings-sløyfen (The Sync Loop)

Fil: `server/services/marketplace-sync.ts`

```mermaid
graph TD
    A[Cron Job: Hvert 15. min] --> B[Hent alle aktive external_sales_channels]
    B --> C{For hver kanal}
    C --> D[1. Pull Orders fra Amazon/eBay]
    D --> E[Insert i 'orders' tabellen med externalChannelId]
    E --> F[2. Finn 'pending' produkter i external_channel_products]
    F --> G[Push Products til Amazon/eBay]
    G --> H[Update status til 'published' + lagre ASIN/eBay ID]
```

## Amazon SP-API Spesifikasjoner

- Ordre trekkes ned via `GET /orders/v0/orders` filtrert på `LastUpdatedAfter`.
- Produkter oppdateres (Lager/Pris/Innhold) via `POST /listings/2021-08-01/items` (Listings Items API).

## eBay Partner API Spesifikasjoner

- Ordre trekkes ned via `Fulfillment API` (REST).
- Produkter opprettes via `Inventory API` (CreateOffer / PublishOffer).

## Sikkerhet (Credentials)

Siden MatrixCore er multi-tenant (WaaS), må vi sørge for at credentials (`external_sales_channels.credentials`) er skikkelig isolert og (ideelt sett) kryptert i databasen. Kun cron-jobben for synkronisering og `MarketplaceHub.tsx` i admin UI skal røre disse verdiene.
