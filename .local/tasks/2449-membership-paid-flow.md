# Task #2449 — Koble medlemskap til ekte betaling (Stripe + Vipps recurring)

## Bakgrunn

MVP-1 av Membership (Task #2442) ble levert med skjema, lifecycle-engine, gating og admin-UI. Paid-tier er imidlertid ikke koblet til PSP — `POST /api/storefront/v1/membership/subscribe` returnerer **402 Payment Required** for tier med `price_ore > 0` og `trial_days = 0`. Free + trial-flyt fungerer.

Stripe + Vipps recurring infrastruktur finnes allerede:
- `server/services/payments/stripe-adapter.ts`, `vipps-adapter.ts`
- `server/services/payments/stripe-billing-adapter.ts`, `vipps-billing-adapter.ts`
- `server/services/payments/stripe-webhook-handler.ts`

Membership-modulen utnytter ikke disse i dag.

## Mål

Bind paid membership-tier til Stripe Subscription + Vipps Recurring Agreement slik at:
- Kunde velger paid tier på storefront → redirectes til PSP checkout → kommer tilbake → `memberships`-rad får `status='active'` automatisk via webhook (ikke manuell admin-aktivering).
- Fornyelser kjøres av PSP og speiles i `memberships.current_period_end` + `lifecycle_events`.
- Mislykket betaling setter `past_due`, og etter dunning-vindu downgrades til free-tier.
- Tier-bytte (upgrade/downgrade) speiles til PSP (Stripe `subscription.update`, Vipps `agreement.patch`).

## Scope

### In scope
1. `POST /api/checkout/membership` — opprett PSP checkout-sesjon for valgt tier, persister pending `memberships`-rad
2. Stripe webhook-handlers: `checkout.session.completed`, `customer.subscription.updated`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.deleted`
3. Vipps webhook-handlers: `AGREEMENT_ACTIVATED`, `CHARGE_CAPTURED`, `CHARGE_FAILED`, `AGREEMENT_STOPPED`
4. `tier-engine.ts`: nye helpers `activatePendingMembership`, `markPastDue`, `recordRenewal`, `downgradeAfterDunning`
5. `tier-engine.changeTier` — speil til PSP (oppdater Stripe Price / Vipps amount)
6. Dunning-jobb i scheduler: dag 7 etter `past_due` → downgrade til free
7. Storefront-UI: redirect-håndtering ved retur fra PSP (success / cancel)
8. Tester: integrasjon for hver webhook + e2e for paid-signup-flyt

### Out of scope
- Proration-preview UI (defer til separat oppfølging)
- BNPL/Klarna for membership (kun ettkjøp, ikke recurring)
- Admin manuell PSP-refusjon for membership (defer)

## Datamodell

Ingen nye tabeller. Eksisterende kolonner brukes:
- `memberships.status`: ny verdi `pending_payment` (mellom signup og webhook-aktivering)
- `memberships.provider_subscription_ref`: Stripe subscription ID eller Vipps agreement ID
- `membership_tiers.psp_price_ref`: Stripe Price ID (format `price_...`) eller Vipps amount-ref
- `membership_psp_sync_log`: idempotency for hver webhook-event (key: `eventId+kind`)

### Schema-tillegg (Drizzle, #2381-compliant)
- `memberships.checkout_session_id` (text, nullable) — for å matche retur-callback
- `memberships.dunning_started_at` (timestamp, nullable)

## Kode-arkitektur

```
server/
  routes/
    checkout-membership.ts          # NY — POST /api/checkout/membership
    storefront-membership.ts        # OPPDATER — 402-respons inkluderer checkout-URL
  services/
    membership/
      tier-engine.ts                # OPPDATER — nye PSP-bevisste helpers
      psp-bridge.ts                 # NY — abstraksjon over Stripe/Vipps for membership
    payments/
      stripe-webhook-handler.ts     # OPPDATER — membership-events
      vipps-webhook-handler.ts      # OPPDATER (eller ny if mangler)
  scheduler/
    membership-dunning.ts           # NY — kjører daglig, downgrade etter 7d past_due
```

## API

### POST /api/checkout/membership
Body: `{ tierId: string, successUrl?: string, cancelUrl?: string }`
Auth: storefront-customer-session (eksisterende)
Flyt:
1. Slå opp tier, valider `price_ore > 0` og `psp_price_ref`
2. Opprett `memberships`-rad med `status='pending_payment'` + `checkout_session_id=null`
3. Velg PSP basert på tenant-konfig (default Stripe, Vipps for NO-only)
4. Opprett checkout-sesjon, lagre session-ID på membership
5. Returner `{ checkoutUrl, sessionId }`

### Webhook-events
| Event | Handler | Effekt |
|---|---|---|
| `stripe.checkout.session.completed` | activatePendingMembership | status → active, sett provider_subscription_ref + current_period_end |
| `stripe.invoice.paid` | recordRenewal | bump current_period_end, lifecycle_event="renewed" |
| `stripe.invoice.payment_failed` | markPastDue | status → past_due, sett dunning_started_at |
| `stripe.customer.subscription.deleted` | cancelMembership | status → cancelled |
| `vipps.AGREEMENT_ACTIVATED` | activatePendingMembership | (samme som Stripe) |
| `vipps.CHARGE_CAPTURED` | recordRenewal | (samme) |
| `vipps.CHARGE_FAILED` | markPastDue | (samme) |
| `vipps.AGREEMENT_STOPPED` | cancelMembership | (samme) |

## Sprint 0-tasks

- **T001**: Schema-tillegg + ensure-funksjon for `checkout_session_id` + `dunning_started_at`
- **T002**: `psp-bridge.ts` med `createMembershipCheckout(tier, customer, urls)` for Stripe + Vipps
- **T003**: `POST /api/checkout/membership` route + storefront-redirect-håndtering
- **T004**: Stripe webhook-utvidelser (4 events) + idempotency via `membership_psp_sync_log`
- **T005**: Vipps webhook-utvidelser (4 events)
- **T006**: `tier-engine` PSP-bevisste helpers + binding av `changeTier` til PSP
- **T007**: `membership-dunning.ts` scheduler-jobb (daglig, 7d threshold)
- **T008**: Integrasjons-tester: 1 happy-path Stripe paid-signup, 1 Vipps, 1 dunning-flyt, 1 tier-change

## Acceptance

- [ ] Kunde kan kjøpe paid tier ende-til-ende med Stripe testkort uten manuell admin-handling
- [ ] Kunde kan kjøpe paid tier via Vipps test-agreement
- [ ] Mislykket fornyelse setter `past_due` + lifecycle-event
- [ ] Etter 7 dager `past_due` downgrades til free-tier (eller cancelles om ingen free finnes)
- [ ] Tier-bytte i admin-UI speiles til PSP (Stripe Price-bytte verifisert)
- [ ] Alle 8 acceptance-tester grønne (`npm run test:server`)
- [ ] Ingen 402-respons på paid-tier subscribe når tier har gyldig `psp_price_ref`

## Avhengigheter

- Bygger på #2442 (Membership MVP-1) — MERGED
- Krever `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` i prod
- Krever Vipps recurring-credentials (allerede i bruk for ordre-abos)

## Risiko

- **Webhook-rekkefølge**: `customer.subscription.updated` kan komme før `checkout.session.completed`. Idempotency-loggen håndterer dette ved å lagre alle events og evaluere status etter hver.
- **Currency-mismatch**: tier `price_ore` må matche PSP `psp_price_ref`-amount. Validering ved tier-opprettelse.
- **Tenant-isolasjon på webhook**: Stripe-webhook serverer flere tenants — webhook-handler må slå opp membership via `provider_subscription_ref` og hente tenantId derfra.

## Performance

- Webhook-handler < 200 ms p95 (stort sett DB-skriv)
- Dunning-jobb håndterer < 10k past_due på under 30 s (batched UPDATE)
