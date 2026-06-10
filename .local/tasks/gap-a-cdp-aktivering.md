# CDP-aktiveringslag for kunde-graf

## What & Why
MatrixCORE har allerede en rik kunde-graf (360°-profil, CLV/RFM, identitets-graf, cross-front fraud), men dataene er batch-orienterte og bor i admin. Konkurrenter som Segment, Klaviyo og Bloomreach vinner fordi identiteten lever ett sted og aktiveres som sanntids-events ut til alle marketing-/ad-kanaler.

Vi skal bygge et aktiveringslag oppå eksisterende kunde-graf som:
1. publiserer hver kunde-hendelse som et normalisert event på en intern buss i sanntid,
2. eksponerer "Computed Traits" (predicted CLV, churn-risk, next-order-date, segment-membership) som en kontrakt både storefront, e-post, push og ads-konnektorer kan abonnere på, og
3. relayer relevante konverterings-events server-side til Meta CAPI, TikTok Events API, Google Enhanced Conversions og Klaviyo-equivalent via vår egen e-post/SMS-motor — alt med samme identitet og samme consent-state.

Dette gjør at tenant-merker kan kutte 2-5k NOK/mnd i tredjeparts-CDP-lisenser og samtidig få bedre attribusjons-kvalitet fordi identiteten er stitchet på vår side, ikke i en ekstern pixel.

## Done looks like
- Hver kunde-handling (page-view, add-to-cart, checkout-step, purchase, subscription-event, ticket-opened, review-submitted) dukker opp som en normalisert event i en sanntids-strøm innen 2 sekunder.
- Admin kan se en "Computed Traits"-side per kunde med predicted CLV, churn-risk, foretrukket kanal, lookalike-segment, og hvilke audiencer kunden er i.
- Admin kan definere en audience i UI ("alle med CLV > 5000 NOK og churn-risk > 0.6") og se antall medlemmer oppdatert i sanntid, pluss aktivere den til Meta Custom Audience, TikTok Audience, Klarna Audience og egen e-post-segmentering med ett klikk.
- Hver konvertering som skjer i checkout-pipelinen blir relayet server-side til Meta CAPI, TikTok Events API og Google Enhanced Conversions med korrekt event_id (dedupe mot pixel), hashet kontakt, og consent-state respektert (events droppes hvis kunde har takket nei).
- Consent-endring (kunde trekker samtykke) suspenderer aktivering for den profilen innen 5 minutter på alle aktiverte destinasjoner.
- Telemetri viser per destinasjon: events sendt, events dropped (consent / fraud / dedupe), success-rate, p95-latens.

## Out of scope
- Server-side GTM-erstatning på storefront (frontend tracking-firewall fortsetter som i dag).
- Eget ML-treningsoppsett — vi bruker eksisterende CLV/RFM-scorer og pakker output som traits.
- WhatsApp som destinasjon (egen task).
- Reverse-ETL til kunde-egne datavarehus (Snowflake/BigQuery) — egen task hvis etterspurt.
- Migrasjon av eksisterende ad-konnektor-kall — de fortsetter parallelt inntil aktiverings-laget er stabilt.

## Steps
1. **Sanntids event-buss for kunde-graf** — Etabler en normalisert `customer_events`-strøm (Postgres LISTEN/NOTIFY på toppen av vår eksisterende cache-transport, med outbox-mønster mot `system_events`) som alle eksisterende handlinger publiserer til via en tynn helper. Inkluder identity-key (customerId + anonymousId + identitet-graf-fingeravtrykk) på hvert event.
2. **Computed Traits-kontrakt** — Definer Zod-schema for traits (clvPredicted, churnRisk, nextOrderDate, preferredChannel, segmentMemberships) og bygg en `traits_snapshot`-tabell som oppdateres reaktivt når underliggende RFM-/CLV-/segment-jobber kjører. Eksponer via `/api/admin/cdp/traits/:customerId` og inkluder i Unified Profile API.
3. **Audience-builder i admin** — UI for å definere audience via regler (felt + operator + verdi, AND/OR), live count med debounce mot `traits_snapshot`, lagring i ny `audiences`-tabell med tenant-scope og versjonering. Speil eksisterende fraud-filter-UI for konsistens.
4. **Destinasjons-adaptere (server-side)** — Bygg adaptere for Meta CAPI, TikTok Events API, Google Enhanced Conversions og intern e-post/SMS-segmentering. Hver adapter implementerer kontrakt `{ syncAudience(audience, members), trackEvent(event, profile) }`, henter secrets via `connector_secrets` (per-tenant), respekterer rate-limits og kjører bak vår eksisterende webhook-idempotens-pattern (#2976) så retries er trygge.
5. **Consent-gate i aktiveringslaget** — Fail-closed gate som leser consent-state fra eksisterende GDPR-modul før hvert utgående event/audience-medlem-push; consent-endring trigger en cleanup-job som fjerner kunden fra alle aktive audiencer hos destinasjonene innen 5 min.
6. **Server-side conversion-relay i checkout-pipeline** — Wire inn relay-kall etter at `payment_events`-dedupe-raden er commitet (post-commit task i samme transaksjons-mønster som faktura+lager #2976) slik at en feil i relay aldri tar med seg ordren. Bruk event_id-dedupe mot eksisterende klient-pixel.
7. **Telemetri og observability** — Per destinasjon per tenant: events sendt/dropped/feilet, p95-latens, success-rate; eksponer i Driftsko-konsollen med alarmer hvis drop-rate > 10 % over 30 min.
8. **Dokumentasjon og runbook** — Ny `docs/architecture/25-cdp-activation.md` med arkitektur-diagram, identity-key-modell, destinasjons-katalog og kjøreregler for å legge til ny destinasjon.

## Relevante arkitektur-konvensjoner
- Identity-graf bor allerede i kunde-grafen — gjenbruk fingeravtrykk, ikke bygg parallell.
- Server-side relay må gå via post-commit-mønsteret etablert i #2976 — aldri inne i checkout-tx.
- Hver destinasjon er tenant-scopet via `connector_secrets` — ingen globale env-vars.
- Cache-invalidering av audience-medlemskap må treffe `storefront-list-cache` der relevante personaliseringer leses.

## Relevant files
- `shared/schema/marketing.ts`
- `shared/schema/system.ts`
- `server/services/audience-sync-cpm.ts`
- `server/services/customer-ai-insights.ts`
- `server/services/customer-health-service.ts`
- `server/services/customer-lookalike.ts`
- `server/services/checkout-pipeline.ts`
- `server/services/payments/webhook-idempotency.ts`
- `server/services/gdpr/delete-worker.ts`
- `server/services/cache-invalidation.ts`
- `server/routes/ads.ts`
- `docs/architecture/07-fraud-and-identity.md`
- `docs/architecture/08-tracking-firewall.md`
- `docs/architecture/19-profit-engine.md`
