# Ordre-arkitektur T8: Vipps + Klarna

## What & Why
Legger til Vipps og Klarna som PSP-konnektorer ved å følge `PaymentProvider`-interfacet etablert i T5. Vipps er essensielt for norsk marked (sterk merkevare, høy konvertering), Klarna gir Pay Now / Pay in 30 / Slice-it som tre underprodukter for ulike kunde-segmenter.

Dekker fase 12 i 13-fase-planen.

## Done looks like
- Kunde i checkout kan velge Vipps eller Klarna i tillegg til faktura/Stripe
- Vipps eCom dekker engangskjøp, Vipps Recurring dekker abonnement
- Klarna har tre underprodukter velgbart per produkt eller marked: Pay Now, Pay in 30 days, Slice it (avbetalinger)
- Begge konnektorer respekterer per-front credentials (en front kan bruke ulike merchant-accounts)
- Webhooks fra begge integreres i `payments` + `orders.paymentStatus` + tracking-firewall (T4) + regnskap (T2)
- Refusjoner via begge oppretter kreditnota i regnskap

## Out of scope
- BankID-integrasjon
- Andre PSP (PayPal, AfterPay, MobilePay)
- Vipps Login (kun betaling i denne fasen)

## Steps
1. **Dokumentasjon før bygging** — Utvid `docs/architecture/11-payment-providers.md` med Vipps- og Klarna-spesifikke seksjoner: hvordan de mapper til `PaymentProvider`-interfacet, webhook-katalog, recurring-modell forskjell fra Stripe, Klarna-produkt-typer.
2. **Vipps SDK / API-klient** — Vipps har ikke offisiell Node-SDK; bygg tynn klient mot Vipps eCom API + Vipps Recurring API. Konfig: client-ID, client-secret, subscription-key, merchant-serial-number. Be om credentials hvis ikke satt.
3. **`VippsAdapter`** — Implementerer `PaymentProvider`-interface. `createPaymentIntent` → Vipps `initiate-payment`. Webhook-callback for `payment.captured`, `payment.failed`, `payment.cancelled`. Recurring: `createSubscription` → Vipps Agreement + Charge. `refund` via Vipps refund-endpoint.
4. **Klarna SDK / API-klient** — Tynn klient mot Klarna Checkout API + Klarna Order Management. Konfig: username (merchant-ID), password (API-key), region (eu). Be om credentials hvis ikke satt.
5. **`KlarnaAdapter`** — Implementerer `PaymentProvider`-interface. `createPaymentIntent` → Klarna Order. Webhook for `order.fraud_status_updated`, `order.captured`, `order.refunded`. Klarna håndterer egen kreditt-sjekk for Pay Later — vi videreformidler resultat.
6. **Per-marked tilgjengelighet** — Vipps kun NO + DK + FI. Klarna NO + SE + DK + FI + DE + UK + US osv. Per-marked-policy (T4) styrer hvilke metoder vises.
7. **Webhook-endepunkter** — `POST /api/webhooks/vipps/:frontId`, `POST /api/webhooks/klarna/:frontId`. Begge med signaturverifisering. Idempotent på event-ID. Følger samme mønster som Stripe-webhook fra T5.
8. **Frontend-integrasjon** — Vipps: redirect-flyt (Vipps app eller QR-kode for desktop). Klarna: enten Klarna Checkout (full overtakelse) eller Klarna Payments Widget (innfelt) — konfigurerbart per front.
9. **Recurring for Vipps** — Når subscription med engine='internal' opprettes og kunde velger Vipps Recurring: opprett Agreement, første charge ved aktivering, etterfølgende charges ved fornyelse-cron via `VippsAdapter.charge`.
10. **Tracking + regnskap** — Begge integreres med `TrackingDispatcher` (T4) og bokføring (T2) på samme måte som Stripe (T5).
11. **Admin-UI** — `koblinger/betalinger/vipps` og `koblinger/betalinger/klarna` per-front-konfigurasjon (test/live, credentials, marked-aktivering, Klarna-produkt-valg).
12. **Test-flyt** — Vipps test-app for utvikling. Klarna sandbox med test-personnummer. Bekreft: vellykket betaling, kansellering, refusjon, recurring fornyelse (Vipps), kreditt-avslag (Klarna).
13. **Dokumentasjon-oppdatering ved ferdig** — Oppdater `11-payment-providers.md` med faktiske endepunkter for begge konnektorene, eksempel-payloads, feilhåndtering, og oppdatert konnektor-katalog (Stripe + Vipps + Klarna med sammenligning av features).

## Architectural constraints
- **Følg adapter-mønster fra T5**: ingen Vipps-/Klarna-spesifikk kode utenfor adapter-klassene.
- **Per-front credentials**: hver front kan ha ulike merchant-accounts.
- **Idempotente webhooks**: bruk event-ID + `payments.providerEventId`.
- **Aldri direkte tracking-kall**: gå via `TrackingDispatcher`.
- **Klarna kreditt-resultat overstyrer ikke vår**: hvis Klarna gir avslag, kunde må velge annen metode. Vi blokkerer ikke kunden basert på Klarna-data.
- **Hub-plassering**: under `koblinger/betalinger`.

## Relevant files
- `server/services/billing-adapter.ts`
- `shared/schema/orders.ts`
- `shared/schema/system.ts`
- `server/routes/orders.ts`
- `client/src/pages/admin/_shell/KoblingerHub.tsx`
- `client/src/pages/admin/_routes.ts`
