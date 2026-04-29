# Betalings-leverandører (Payment Providers) — T5

> Adapter-arkitektur for PSP-konnektorer. Stripe er første implementering;
> Vipps og Klarna kommer i T8 og bruker samme interface.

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
| `accountLabel` | menneskelig beskrivelse (f.eks. "Royal Tan AS – test") |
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

## Hvordan legge til en ny PSP (oppskrift for T8 — Vipps/Klarna)

1. Lag `server/services/payments/<vendor>-adapter.ts` som implementerer
   `PaymentProvider`.
2. Registrer adapteren i `payment-provider-registry.ts` slik at
   `resolve(frontId, '<vendor>')` returnerer den.
3. Legg til entry i `payment_providers`-tabellen via admin-UI.
4. Skriv webhook-handler `server/routes/webhook-<vendor>.ts` med samme
   idempotens-mønster (`payment_events.providerEventId`).
5. Oppdater dette dokumentet og `_routes.ts` med ny config-side under
   `koblinger/betalinger/<vendor>`.

`StripeAdapter` er kanonisk referanse-implementering.
