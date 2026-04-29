# Migrasjons-strategi

## Backward compat

Alle nye `front_id` kolonner er **nullable**. Det betyr:

- Eksisterende kode som ikke vet om fronter kan fortsette å skrive uten
  å feile.
- Eksisterende rader fra før Task #222 har `front_id = NULL` til de
  backfilles.
- Selects som ikke filtrerer på front fungerer som før.

## `ensureDefaultFront` — idempotent backfill

Kjøres ved hver server-oppstart fra `server/routes.ts`. Stegene:

1. Sjekk om det finnes en default-front. Hvis ikke:
   a. Opprett `default firma` i `company_profiles` (hvis ingen finnes).
   b. Opprett `Default avsender` i `email_sender_profiles` (hvis ingen).
   c. Opprett `Default tracking` i `tracking_profiles` (hvis ingen).
   d. Opprett `default`-fronten i `fronts` med profilene koblet.
2. Backfill: `UPDATE orders SET front_id = <default> WHERE front_id IS NULL`.
3. Samme for `subscriptions`, `invoices`, `email_outbox`.
4. Lagre default-front-id i `system_settings.default_front_id` for rask
   resolver-oppslag.

Stegene er trygge å kjøre flere ganger — `ON CONFLICT DO NOTHING`-style
sjekker hindrer duplikater.

## Skjema-endringer

Vi bruker `drizzle-kit push` for skjema-sync (ikke manuelle migrasjoner).
Tabellene som er lagt til i Task #222 er rene tilegg — ingen drops, ingen
type-endringer.

For `orders` og `subscriptions` er endringene **kun nye nullable
kolonner**. Det er sikre operasjoner på en levende DB; ingen lock-tid
av betydning på vår skala.

## Rollback

Hvis vi måtte rulle Task #222 tilbake:

1. Eldre kode ignorerer `front_id` (alle nullable).
2. Drop på de nye tabellene er trygt — ingen FK fra eldre tabeller.
3. `system_settings`-rader kan bare slettes.
4. Backfill er reversibel via `UPDATE ... SET front_id = NULL`.

## Fremtidige bevegelser

- **NOT NULL** på `orders.front_id` — etter at backfill har kjørt et par
  runder og vi er trygge på at ingen path skriver uten front, kan vi
  legge på en NOT NULL-constraint.
- **FK til `fronts.id`** — utsatt; vi vil ikke binde `orders` hardt før
  hele kjeden er stabil.
