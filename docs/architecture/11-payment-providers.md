# Betalings-leverandører (Payment Providers) — T5 + T8

> Adapter-arkitektur for PSP-konnektorer. Stripe (T5) er kanonisk
> referanse-implementering; Vipps og Klarna (T8) bruker samme interface.

## Hvorfor adapter-mønster?

CheckoutPipeline (T4), faktura-tjenesten (T2), abonnement-motoren og
admin-API-et MÅ jobbe mot et stabilt `PaymentProvider`-interface. Direkte
kall til Stripe SDK utenfor `StripeAdapter` er forbudt. Det gir oss:

- Bytte/legge til PSP uten å røre forretnings-logikk.
- Per-front PSP-konto (én front bruker `acct_norge`, en annen `acct_uk`).
- Test-modus bryter ikke produksjon — adapter-instans velges per `mode`.

```
CheckoutPipeline ──► PaymentProviderRegistry.resolve(frontId, method)
                                │
                                ▼
                          PaymentProvider (interface)
                          ├── StripeAdapter   (T5)
                          ├── VippsAdapter    (T8)
                          └── KlarnaAdapter   (T8)
```

## Interface

`server/services/payments/payment-provider.ts`:

| Method | Brukt av |
| ------ | -------- |
| `createPaymentIntent({ orderId, amount, currency, customer, metadata })` | Checkout PSP-redirect |
| `createCheckoutSession(args)` | Checkout PSP-redirect (full hosted flow) |
| `createSubscription({ subscriptionId, planRef, customer })` | Recurring (engine='internal') |
| `cancelSubscription(providerSubId)` | Customer-portal kanseller |
| `refund({ paymentId, amount, reason })` | Admin refusjon → T2 kreditnota |
| `verifyWebhook(rawBody, signature)` | Webhook-endepunkt |

Returner-typer er definert i `payment-provider.ts`; alle metoder kaster
`PaymentProviderError` med `code` + `httpStatus` ved feil.

## Per-front konfigurasjon

Tabell `payment_providers`:

| Felt | Beskrivelse |
| ---- | ----------- |
| `id` | uuid |
| `frontId` | nullable; null = system-default (alle fronter som ikke har egen rad) |
| `provider` | `'stripe'` (i T5) |
| `mode` | `'test'` \| `'live'` |
| `publishableKey` | client-side (kun maskering på preview, full verdi til frontend) |
| `secretKey` | server-side; krypteres ved hvile, maskeres i admin-respons |
| `webhookSecret` | for signaturverifisering |
| `markets` | tekstliste — markeder denne konnektoren tilbys for; tom = alle |
| `accountLabel` | menneskelig beskrivelse (f.eks. "Ditt Produkt AS – test") |
| `isActive` | bool |

`PaymentProviderRegistry.resolve(frontId, provider)` velger raden som
matcher `frontId`; hvis ingen finnes faller den tilbake til
front=null-raden, deretter feiler den med `provider_not_configured`.

## Webhook-katalog (Stripe)

Endpoint: `POST /api/webhooks/stripe/:frontId`

| Event | Reaksjon |
| ----- | -------- |
| `payment_intent.succeeded` | `payments.status='succeeded'`, `orders.paymentStatus='paid'`. For `deliveryMethod='in_package'` triggrer `issueInvoice` slik at fakturaen ligger klar når 3PL printer pakkseddelen. `TrackingDispatcher.fire(orderId, 'purchase')`. |
| `payment_intent.payment_failed` | `payments.status='failed'`, `orders.paymentStatus='psp_failed'`. Ingen kreditnota. |
| `charge.refunded` | Hvis full refusjon: `payments.status='refunded'` + `creditInvoice(invoiceId)`. Delvis: `payments.refundedAmount += amount`. |
| `invoice.paid` (recurring) | Oppretter ny `payments`-rad for renewal-cycle og bokfører i `invoice_ledger`. |
| `customer.subscription.updated` | Synker `subscriptions.status` (active/paused/cancelled). |

**Signaturverifisering.** Bruker `stripe.webhooks.constructEvent(rawBody, signature, webhookSecret)`. `rawBody` plukkes fra `req.rawBody` (satt av JSON-middleware i `server/index.ts`).

**Idempotens.** `event.id` lagres på `payment_events.providerEventId` med
`UNIQUE` constraint. Insert-konflikt = vi har sett event-en — returner
`200` uten å kjøre handleren igjen.

## Sikkerhetsmodell

- Alle Stripe-secrets ligger i `payment_providers` med kolonne-nivå
  maskering i admin-respons (`'••••' + last4`).
- Webhook-endepunktet er **public** men signaturverifisert. Frontend-id i
  URL-en bestemmer hvilken `webhookSecret` som brukes.
- Refusjons-endepunkt `POST /api/admin/orders/:id/refund` er bak
  `requireAdmin`. Refunderbart beløp er capped til `payments.amount - payments.refundedAmount`.
- Konfig-endring logges til `audit-logger` (kommer i T11/T12-doc).

## Recurring-flyt

```
Subscription (engine='internal') opprettes
    │
    ▼
StripeAdapter.createSubscription(planRef = priceId, customer = stripeCustomerId)
    │
    ▼ (returnerer subscription-id)
subscriptions.metadata.stripeSubscriptionId = sub_xxx
    │
    ▼ Stripe sender invoice.paid hver cycle
    ▼
Webhook → ny payments-rad → invoice_ledger.payment-event → orders.paymentStatus='paid'
```

Når subscriptionStatus settes til `cancelled`, kalles
`cancelSubscription` mot Stripe (best-effort, idempotent).

## Vipps (T8)

Vipps er Norges dominerende betalingsmetode (mobil + recurring). Vi bygger
direkte mot Vipps' REST-APIer (ingen offisiell server-SDK):

- **ePayment v1** (`/epayment/v1/payments`) — engangsbetalinger.
  Status-overganger: `CREATED → AUTHORIZED → CAPTURED → REFUNDED`. Vi
  bruker `userFlow=WEB_REDIRECT` (kunde sendes til Vipps-app via QR/link).
- **Recurring v3** (`/recurring/v3/agreements` + `…/charges`) — abonnement.
  Agreement representerer et stående mandat. Hver fornyelse = ny `Charge`.
- **Access-token v1** (`/accesstoken/get`) — bearer-token cachet i
  `vipps-adapter.ts` (TTL 1h med 60s safety-margin).

### Felter i `payment_providers` for Vipps

| Felt (DB) | Bruk |
| --------- | ---- |
| `secretKey` | Vipps `client_secret` |
| `webhookSecret` | HMAC-SHA256 secret for webhook-verifisering |
| `config.clientId` | Vipps `client_id` |
| `config.subscriptionKey` | `Ocp-Apim-Subscription-Key` (primær key fra Vipps-portal) |
| `config.merchantSerialNumber` | MSN — bestemmer fakturering / settlement |

### Webhook-katalog (Vipps)

Endpoint: `POST /api/webhooks/vipps/:frontId`. Signatur i
`Authorization: HMAC <base64>` (også `vipps-signature`-header støttet
for kompatibilitet).

| Event | Reaksjon |
| ----- | -------- |
| `payment.captured.v1` | `payments.status='succeeded'`, `orders.paymentStatus='paid'`, `markInvoicePaid` for in-package, `fire(orderId, 'purchase_pixel'|'purchase_capi')`. |
| `payment.failed.v1` / `payment.terminated.v1` / `payment.expired.v1` | `payments.status='failed'`, `orders.paymentStatus='psp_failed'`. |
| `payment.cancelled.v1` | Status `cancelled`. |
| `payment.refunded.v1` | Full → `creditInvoice`. Delvis → `payments.refundedAmount += amount`. |
| `recurring.agreement.activated.v1` | `subscriptions.status='active'`, lagrer `agreementId` i metadata. |
| `recurring.agreement.stopped.v1` | `subscriptions.status='cancelled'`. |
| `recurring.charge.captured.v1` | Ny `payments`-rad + `markInvoicePaid` for renewal-cycle. |
| `recurring.charge.failed.v1` | `payments.status='failed'`. Renewal-scheduler får ikke retry — Vipps prøver selv. |

### Signering & idempotens

- HMAC-SHA256 over `rawBody` med `webhookSecret`. Adapteren godtar både
  `HMAC <base64>` og rå base64-streng for kompatibilitet.
- Vipps event-id ligger i `event.id` (recurring) eller `pspReference`
  (ePayment). Webhook-handler normaliserer til ett `providerEventId`
  som lagres på `payment_events` med UNIQUE-constraint.

### Recurring-flyt (Vipps)

```
StripeAdapter.createSubscription(planRef, customer)
    │  planRef = "MONTH:1:29900:Premium" → interval, count, priceOere, navn
    ▼
POST /recurring/v3/agreements (initialCharge for første cycle)
    │  returnerer agreementId + redirect-URL
    ▼
Kunde aksepterer → recurring.agreement.activated.v1
    ▼ (hver cycle)
VippsBillingAdapter.chargeRenewal()
    POST /recurring/v3/agreements/<id>/charges  (off-session)
    ▼ recurring.charge.captured.v1 → ny payments-rad + markInvoicePaid
```

`VippsBillingAdapter` aktiveres automatisk hvis det finnes en aktiv
Vipps-konfig. Når **både** Stripe og Vipps er aktive, brukes en
composite-adapter i `server/index.ts` som per subscription velger
provider basert på siste vellykkede betaling.

### Test-modus

- Test-host: `https://apitest.vipps.no` (live: `https://api.vipps.no`).
  Adapteren plukker host basert på `mode='test'|'live'`.
- Vipps tilbyr et test-univers (`https://developer.vipps.no/docs/test-environment/`)
  med dummy-MSN. MSN, client_id og subscription-key er ulike i test/live.

## Klarna (T8)

Klarna er BNPL-spesialist (pay now, pay later, pay over time). Vi bygger
mot:

- **Klarna Checkout v3** — hosted iframe / redirect-flow.
- **Order Management API** — capture, refund, cancel.
- **Push-callback** — Klarna trykker `?order_id={checkout.order.id}` til
  vår URL etter at kunden har sluppet checkout. Vi henter da order-status
  via Order Management og oppdaterer `payments` + `orders`.

`region` i config bestemmer base-URL: `eu` →
`https://api.klarna.com`, `na` → `https://api-na.klarna.com`, `oc` →
`https://api-oc.klarna.com`. Test-modus mapper til `*.playground.klarna.com`.

### Felter i `payment_providers` for Klarna

| Felt (DB) | Bruk |
| --------- | ---- |
| `publishableKey` | Klarna **username** (PK_…) — Basic-Auth bruker |
| `secretKey` | Klarna **password** — Basic-Auth passord |
| `webhookSecret` | Shared bearer-token; settes i `Authorization: Bearer <token>` på push-URL i Klarna Merchant Portal |
| `config.region` | `'eu' | 'na' | 'oc'` |
| `config.enabledProducts` | array av `'pay_now' | 'pay_later' | 'pay_over_time'` — styrer hvilke metoder vi tillater i checkout-builder |

### Webhook-katalog (Klarna)

Endpoint: `POST /api/webhooks/klarna/:frontId?order_id={checkout.order.id}`.
Klarna **signerer ikke** payloaden — vi bruker shared bearer-token i
`Authorization` (eller `?token=` query). Når URL-en er konfigurert med
`{checkout.order.id}` placeholder, leses order_id fra query-parameteren.

| Event | Reaksjon |
| ----- | -------- |
| `order.fraud_status_updated` (`ACCEPTED`) | `payments.status='succeeded'`, `orders.paymentStatus='paid'`, `markInvoicePaid`, fire `purchase_pixel/purchase_capi`. Auto-capture (full) hvis `auto_capture=true`. |
| `order.fraud_status_updated` (`REJECTED`) | `payments.status='failed'`, `orders.paymentStatus='psp_failed'`. |
| `order.captured` | Capture bekreftet — sikrer `payments.status='succeeded'`. |
| `order.refunded` | Full → `creditInvoice`. Delvis → `payments.refundedAmount += amount`. |

### Idempotens

Klarna sender ikke `event.id`. Vi konstruerer `providerEventId` som
`klarna:<order_id>:<event_type>:<fraud_status?>` slik at samme push to
ganger blir deduppet via `payment_events.providerEventId` UNIQUE.

### Recurring → ikke støttet

Klarna har **ikke** native recurring som matcher abonnement-kravene
våre. `KlarnaAdapter.createSubscription()` kaster
`PaymentProviderError` med kode `klarna_recurring_unsupported`. Abonnement
må kjøre via Stripe eller Vipps. Klarna er kun til engangskjøp.

### Test-modus

- Playground: `*.playground.klarna.com`. Eget MID + credentials i
  Klarna Playground Merchant Portal.
- Tradisjonelt test-orderdata-sett: `https://docs.klarna.com/resources/test-credentials/`.

## Composite billing-adapter (renewal-scheduler)

Når begge PSPer er aktive, registrerer `server/index.ts` en
composite-billing-adapter:

```
ChargeRenewal(order):
  1. Spør VippsBillingAdapter — hvis subscription har Vipps-agreement i
     metadata, gjør off-session charge mot Vipps Recurring.
  2. Returnert reference starter ikke med "noop-" → bruk Vipps-resultatet.
  3. Ellers fall tilbake til StripeBillingAdapter (off-session
     PaymentIntent med lagret payment_method).
```

Hvis bare én av dem er konfigurert, brukes den direkte uten composite.

## Hvordan legge til en ny PSP

1. Lag `server/services/payments/<vendor>-adapter.ts` som implementerer
   `PaymentProvider`.
2. Registrer adapteren i `registry.ts` slik at
   `resolveProvider(frontId, '<vendor>')` returnerer den, med eventuell
   `config`-mapping fra `payment_providers.config` jsonb.
3. Skriv webhook-handler i `server/services/payments/<vendor>-webhook-handler.ts`
   med idempotens-mønster (`payment_events.providerEventId`).
4. Legg til webhook-rute `POST /api/webhooks/<vendor>/:frontId` i
   `server/routes/payments.ts`.
5. Lag admin-side `_shell/<Vendor>Betalinger.tsx` (per-front config +
   transaksjonslogg) og registrér den i `_routes.ts` + `_shell.tsx`.
6. Oppdater dette dokumentet.

`StripeAdapter`, `VippsAdapter` og `KlarnaAdapter` er kanoniske
referanser.
