# Ordreflyt — bakgrunnsprosessering

## What & Why
Ordreopprettelsen (`POST /api/order/create`) utfører 10+ operasjoner sekvensielt i én HTTP-forespørsel: validering, svindelsjekk, kundeopprettelse, WooCommerce API-kall, e-post, nyhetsbrev, konverteringssporing, og WebSocket-varsler. Hvis WooCommerce eller e-posttjenesten er treg, venter kunden. Dette påvirker konvertering direkte.

Splitting i to faser: synkron bestilling (validering → svindel → lokal lagring → svar) og asynkron bakgrunnsjobb (WooCommerce-sync → e-post → nyhetsbrev → sporing → varsler).

## Done looks like
- Bestillingssvar returneres til kunden innen 1-2 sekunder, uavhengig av WooCommerce-responstid
- WooCommerce-ordren opprettes i bakgrunnen med automatisk retry (inntil 3 forsøk)
- E-post (bekreftelse/svindel) sendes asynkront uten å blokkere responsen
- Nyhetsbrev-oppmelding, konverteringssporing, og admin-varsler kjører i bakgrunnen
- Feilede bakgrunnsjobber logges og er synlige i admin-panelet under System → Drift
- Eksisterende WooCommerce-retry-logikk (retry_count-kolonnen) beholdes

## Out of scope
- Omskriving av svindelmotoren (den er rask nok til å kjøre synkront)
- Ekstern jobbkø-infrastruktur (BullMQ/Redis) — bruker enkel intern event-emitter med DB-backing
- Endringer i frontend bestillingsflyt

## Tasks
1. **Ekstraher bakgrunnsjobber** — Flytt e-postsending, nyhetsbrev-signup, konverteringssporing, admin-notifikasjoner og WebSocket-varsler ut av ordreruten og inn i en asynkron prosesserings-funksjon som trigges etter at HTTP-responsen er sendt.
2. **Asynkron WooCommerce-sync** — Gjør WooCommerce API-kallet til en bakgrunnsjobb med retry-logikk. Returner ordrestatus "processing" umiddelbart til kunden, og oppdater ordren lokalt når WooCommerce bekrefter.
3. **Feilovervåking** — Legg til logging og admin-notifikasjoner for feilede bakgrunnsjobber slik at admin ser dem i Drift-fanen.

## Relevant files
- `server/routes/orders.ts:40-200`
- `server/woocommerce.ts:1-70`
- `server/delayed-conversion.ts`
- `server/routes.ts:135-138`
