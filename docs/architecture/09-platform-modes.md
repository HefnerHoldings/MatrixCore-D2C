# Plattform-modus

Lagret i `system_settings.platform_mode = { mode: <string> }`. Tre verdier:

## `woo_only`
Legacy-modus. WooCommerce er sannhets-kilden for ordrer, produkter,
kunder. Matrixcore er **read-replica + admin-overlay**:

- Ordrer kommer inn via WooCommerce-webhook.
- Endringer i Matrixcore-admin pushes tilbake til Woo via REST API.
- Lokal `orders`-tabell er en speiling, ikke autoritativ.
- Bryteren er der for å støtte eksisterende drift uten brudd.

## `hybrid` (default for nye installasjoner)
Begge systemer er aktive samtidig:

- WooCommerce håndterer noen fronter (typisk hovedmerket).
- Matrixcore håndterer andre (typisk nye merker, partnere, B2B).
- Per-front `default_checkout_type` styrer hvilken som er kanonisk.
- Sync-laget reconcillerer overlapp.

Dette er overgangs-modusen — gir oss tid til å migrere fronter én og én.

## `standalone`
Full Matrixcore. WooCommerce er fjernet. Alle ordrer, produkter, kunder,
betalinger ligger i Matrixcore-DB. Webhook-endepunkter for Woo er
disablet.

## Hvordan modus brukes i koden

Front-resolver leser modusen og legger den på `req.front.platformMode`.
Routes kan branche kun på dette felt:

```ts
if (req.front?.platformMode === "woo_only") {
  // Synk til Woo, ikke til lokal Matrixcore-tabell
}
```

UI-komponenter skal helst *ikke* branche på modus — de skal bare lese
data. Backenden løser hvor dataene kommer fra.

## Bytte av modus

PATCH `/api/admin/system-settings` med
`{ "platform_mode": { "mode": "hybrid" } }`. Validering enforcer at kun
de tre verdiene er tillatt. Cache invalideres umiddelbart.
