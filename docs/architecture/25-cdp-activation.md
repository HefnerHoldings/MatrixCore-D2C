# 25 — CDP-aktiveringslag (Task #3014)

## Hva og hvorfor

MatrixCORE har allerede en rik kunde-graf (360°-profil, CLV/RFM, identitets-
graf, cross-front fraud), men dataene var batch-orienterte. Aktiverings-
laget gjør tre ting:

1. Publiserer hver kunde-handling som et normalisert event på en intern
   sanntids-buss (outbox + Postgres LISTEN/NOTIFY).
2. Eksponerer Computed Traits (CLV-predicted, churn-risk, next-order-date,
   preferred-channel, segment- og audience-medlemskap) som en stabil Zod-
   kontrakt brukbar fra storefront, e-post, push og ads-konnektorer.
3. Relayer konverterings-events server-side til Meta CAPI, TikTok Events
   API, Google Enhanced Conversions og Klaviyo med samme identitet,
   samme consent og samme event-id som klient-pixelen (for dedupe).

## Komponenter

| Modul | Ansvar |
| --- | --- |
| `server/services/cdp/customer-event-bus.ts` | `publishCustomerEvent()` skriver til `cdp_customer_event_outbox`. Publisher-loopen drenerer outboxen og kringkaster via `getDefaultCacheTransport()` (Postgres LISTEN/NOTIFY i prod). Lokale abonnenter får synkron fan-out. |
| `server/services/cdp/consent-gate.ts` | Fail-closed lookup mot `customer_consents`. `gateEvent()` slipper kun gjennom events der alle påkrevde purposes er gitt. `scheduleConsentCleanup(customerId, 5 min)` fjerner kunden fra alle aktive audiencer via `syncDelta(removed)`. |
| `server/services/cdp/computed-traits.ts` | Leser/oppdaterer `traits_snapshot`. Kombinerer `customers` (CLV/RFM), `cdp_predictions` (churn-risk, next-order-days), `cdp_segments` og `audience_segments` til én `ComputedTraits`-instans. |
| `server/services/cdp/activation-relay.ts` | Abonnerer på bussen, henter alle aktive event-destinasjoner i tenanten, gater på consent, dedupe via `cdp_destination_syncs (destination_id, error_message=eventId)`, kaller adapter og logger telemetri. |
| `server/services/cdp/activation-telemetry.ts` | `recordDestinationActivation()` oppdaterer 5-min-buckets i `cdp_destination_metrics`. `getActivationTelemetry()` summerer for en gitt vinduslengde. |
| `server/services/cdp/destinations/event-types.ts` | `EventDestinationAdapter`-interface (skilt fra audience-sync). |
| `server/services/cdp/destinations/{meta-capi,tiktok-events,google-enhanced,klaviyo-events}.ts` | Konkrete adaptere. |
| `server/routes/admin-cdp-activation.ts` | `/api/admin/cdp/traits/:customerId`, `/refresh`, `/activation/telemetry`, `/activation/relay-test`. |

## Datamodell

- `traits_snapshot (tenant_id, customer_id, …)` — reaktivt snapshot.
  Skrives av `computed-traits.refreshTraitsFor()` og av RFM-/CLV-/segment-
  jobber. Leses av aktiverings-laget og av Unified Profile API.
- `cdp_customer_event_outbox` — outbox-pattern. Skrives i samme tx som
  domene-handlingen (purchase, cart-add, review …). `event_id` er UNIQUE
  så samme event ikke kan publiseres to ganger.
- `cdp_destination_metrics (destination_id, bucket_start)` — rullende
  telemetri. 5-min buckets med events_sent/dropped/failed +
  latens-sum/count/max. p95 estimeres som max innen bucket
  (tilstrekkelig for små vinduer; for fullskala-percentiler trengs
  t-digest, egen task hvis behov).

## Identity-key

Bygges i `buildIdentityKey({ customerId, anonymousId, email, phone })`.
Komponenter: `c:<customerId>`, `a:<anonymousId>`, `e:<sha256(email)>`,
`p:<sha256(phone)>`. Sortert sammenkobling med `|` så identiteten er
deterministisk uavhengig av rekkefølge. Stitcher events i bussen før
profilen er resolved av `identity-resolver`.

## Sekvens — kjøp til Meta CAPI

```
checkout-pipeline (post-commit)
  └─ publishCustomerEvent({eventName:'purchase', eventId:'order:<id>', consent})
       └─ INSERT cdp_customer_event_outbox
publisher-loop (1 s)
  └─ UPDATE ... RETURNING (FOR UPDATE SKIP LOCKED)
       └─ customerEventBus.emit(event)
            └─ LISTEN/NOTIFY 'cdp_customer_events' (alle noder)
            └─ activation-relay.subscribe → relayEvent(event)
                 ├─ gateEvent(event, ['marketing'])           ← fail-closed
                 ├─ for each cdp_destinations(status=active):
                 │    ├─ INSERT cdp_destination_syncs (dedupe på event_id)
                 │    ├─ adapter.trackEvent(...)              ← Meta/TikTok/…
                 │    └─ recordDestinationActivation(...)
                 └─ done
```

## Consent

- `readConsentState(customerId)` aggregerer siste rad pr. `kind` fra
  `customer_consents` og mapper til `{ marketing, tracking, personalization }`.
- `requiredConsentForEvent(name)` mapper event til hvilke purposes som
  kreves (purchase → `marketing`, page_view → `tracking`).
- Hvis lookup feiler eller mangler — alle false (fail-closed).
- `scheduleConsentCleanup(customerId)` kaller `runConsentCleanup` 5 min
  senere. Den re-leser samtykke (kunden kan ha angret), og hvis
  fortsatt withdrawn, kaller `adapter.syncDelta({removed:[member]})` på
  alle aktive destinasjoner.

## Dedupe

To lag:

1. `cdp_customer_event_outbox.event_id` er UNIQUE → samme event kan ikke
   publiseres to ganger fra domenelaget.
2. `cdp_destination_syncs (destination_id, trigger='realtime',
   error_message=eventId)` brukes som dedupe-nøkkel pr. destinasjon —
   relayet til samme destinasjon mer enn én gang regnes som dedupe og
   teller i `events_dropped_dedupe`-bucket.

Konvensjonen `event_id = 'order:<orderId>'` matcher klient-pixelens
event_id (FB / TikTok / Google deduplicates på dette).

## Telemetri og alarmering

`/api/admin/cdp/activation/telemetry?windowMinutes=60` returnerer per
destinasjon: `eventsSent`, `eventsDropped`, `eventsFailed`,
`successRate`, `dropRate`, `p95LatencyMs`, `avgLatencyMs`.

Alarmer (Task #3018) implementeres av
`server/scheduler/cdp-destination-drift-alert.ts`. Watcheren registreres
i `runQuickTasks` og kjører dermed hvert 5. minutt. For hver destinasjon
hentes telemetrien via `getActivationTelemetry(null, 60)` og evalueres
mot tersklene:

- `dropRate > 0.10` over 30 min → notify.
- `successRate < 0.80` over 30 min → notify.
- `p95LatencyMs > 5000` → notify.

"Over 30 min"-betingelsen håndteres ved at vi krever et minimumsvolum
(`DEFAULT_MIN_TOTAL_EVENTS = 20` events) i 60-min-vinduet før vi i det
hele tatt vurderer alert — det demper støy fra spike-y destinasjoner
som nettopp har gått live.

Når en terskel brytes opprettes både en `admin_notifications`-rad av
type `cdp_destination_drift` (link til `/admin/_shell/cdp-aktivering?destinasjon=<id>`)
og en `orb_notifications`-rad med `metadata.destinationId`. Cooldown
(default 6 t) sjekkes på sistnevnte slik at samme destinasjon ikke
spammer admin-panelet mens drift jobber med fiksen.

Per-destinasjon snooze styres av nøkkelen
`system_settings.cdp_activation_alert_snoozes` (map `{ [destinationId]: ISO8601 }`).
Når verdien er i fremtiden hopper watcheren over destinasjonen helt
(uten å sette cooldown). Manuelt re-trigger via drift-konsollen:
jobben `cdp.destination-drift-alert` i `drift_jobs`.

## Hvordan legge til ny destinasjon

1. Implementer `EventDestinationAdapter` i `server/services/cdp/destinations/<navn>.ts`.
2. Registrer i `events-registry.ts`.
3. Legg til `<navn>` som mulig verdi i `CDP_DESTINATION_TYPES` (shared/schema/cdp.ts)
   eller bruk den eksisterende `type`-strengen om destinasjonen kun
   gjør event-track (event-registriet er separat fra audience-sync-
   registriet).
4. Lagre credentials via SecretStore (`credentials_ref`) — aldri rå JSON
   i prod.
5. Verifiser i `/api/admin/cdp/activation/relay-test` før du går live.

## Forutsetninger

- `CACHE_TRANSPORT=postgres-notify` i prod — uten det fanges events kun
  av samme prosess (utility-laget for `paymentEventBus`).
- `cdp_destinations.status = 'active'` for å motta events.
- Tenant-scope: relay matcher `event.tenantId` mot `destination.tenant_id`
  (NULL = system-default).

## Out of scope

- Storefront-side GTM-erstatning (tracking-firewall fortsetter som i dag).
- Egen ML-trening (vi pakker eksisterende CLV/RFM/predictions).
- WhatsApp / Snowflake / BigQuery (egne tasks).
- Migrasjon av eksisterende ad-konnektor-kall — parallelt drift inntil
  aktiverings-laget er stabilt.
