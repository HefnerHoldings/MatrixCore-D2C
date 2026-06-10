# Ordre-arkitektur T5: Stripe-modul

## What & Why
Implementerer Stripe som første PSP-konnektor — dekker både engangskjøp (Stripe Payment Intents) og recurring (Stripe Subscriptions). Stripe er ferdig installert (`javascript_openai==1.0.0` viser ikke Stripe — krever installasjon-sjekk og setup). Brukes som primær fallback når faktura blokkeres av kreditt-regelmotoren i T4.

Dette er fase 8 i 13-fase-planen.

## Done looks like
- Kunde i checkout kan velge Stripe (kort/Apple Pay/Google Pay) som betalings-metode
- Når kreditt-regelmotor (T4) blokkerer faktura, redirectes kunde til Stripe-checkout automatisk
- Recurring-abonnement med engine='internal' belastes via Stripe Subscriptions
- Stripe-webhook håndterer `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `invoice.paid`, `customer.subscription.updated`
- Vellykket betaling oppdaterer `payments` + `orders.paymentStatus` + trigger `markShipped`-pipeline når relevant
- Refusjoner via Stripe oppretter kreditnota i regnskap (T2-hooks)
- Tracking-firewall (T4) respekteres: events fyres via `TrackingDispatcher`, ikke direkte
- Per-front Stripe-konto støttes (ulike fronter kan ha ulike Stripe-merchant-accounts)

## Out of scope
- Vipps og Klarna (T8)
- BankID
- Stripe Connect for plattform-modeller
- Tax via Stripe Tax (vi bruker egen MVA-beregning)

## Steps
1. **Dokumentasjon før bygging** — Skriv `docs/architecture/11-payment-providers.md` med adapter-mønster, Stripe-konfig per front, webhook-katalog, sikkerhets-modell (signaturverifisering), recurring-flyt.
2. **Stripe SDK setup** — Installer `stripe`-pakke. Hvis env-variabler mangler, be bruker om `STRIPE_SECRET_KEY` og `STRIPE_WEBHOOK_SECRET` per front.
3. **`StripeAdapter`** — Implementerer felles `PaymentProvider`-interface (parallell til eksisterende `BillingAdapter`): `createPaymentIntent(orderId)`, `createSubscription(subscriptionId)`, `cancelSubscription`, `refund(paymentId, amount)`, `verifyWebhook(payload, signature)`. Bruker per-front credentials fra `payment_providers`-tabell.
4. **Datamodell-utvidelse** — `payment_providers` (provider, frontId, mode test/live, credentialsRef, markets) — eksisterer fra T1. Legg til Stripe-spesifikke felter på `payments`: `stripePaymentIntentId`, `stripeChargeId`, `stripeCustomerId` (jsonb metadata).
5. **Checkout-redirect** — Når CheckoutPipeline (T4) returnerer `requirePsp: true`, opprett Stripe Checkout Session og returner redirect-URL til klient.
6. **Frontend Stripe Elements** — Alternativ til full redirect: embeddet kort-skjema via Stripe Elements i checkout-fasaden for mer kontrollert UX. Konfigurerbart per front.
7. **Webhook-endepunkt** — `POST /api/webhooks/stripe/:frontId` med signaturverifisering. Idempotent på `event.id`. Oppdaterer `payments` + `orders.paymentStatus`. Ved `payment_intent.succeeded` for in_package-flyt: trigger `issueInvoice` siden faktura ikke trengs (men bilag genereres fortsatt for regnskap).
8. **Recurring-integrasjon** — Når subscription med `engine='internal'` opprettes, opprett Stripe Customer + Subscription. Hver `invoice.paid`-webhook skaper ny `payment` + bokfører i regnskap (T2). Når kunde kansellerer, kall `cancelSubscription`.
9. **Refusjon-flyt** — `POST /api/admin/orders/:id/refund` (full eller delvis) → `StripeAdapter.refund` → ved suksess: kreditnota i invoices via T2-hooks → refusjon-kvittering via T3-EmailDispatcher.
10. **Tracking-integrasjon** — Vellykket Stripe-betaling kaller `TrackingDispatcher.fire(orderId, 'purchase')` — ikke direkte fbq/dataLayer.
11. **Admin-UI** — `koblinger/betalinger/stripe`-side med per-front-konfigurasjon: API-nøkler (lagres som secrets, kun sist 4 vises), aktiver/deaktiver per marked, test/live-modus-toggle, webhook-URL-visning + sjekk om webhook er aktiv.
12. **Test-flyt** — Bruk Stripe test-mode for å bekrefte: vellykket betaling, mislykket betaling, 3D Secure, refusjon, recurring fornyelse, kansellering.
13. **Dokumentasjon-oppdatering ved ferdig** — Oppdater `11-payment-providers.md` med faktisk endepunkt-signaturer, eksempel-webhook-payloads, feilhåndtering, og guide for hvordan en utvikler legger til en ny PSP (oppskriften som T8 skal følge for Vipps/Klarna).

## Architectural constraints
- **Adapter-mønster, ikke Stripe-spesifikk kode utenfor StripeAdapter**: alle andre lag jobber mot `PaymentProvider`-interfacet.
- **Per-front credentials**: ulike fronter kan ha ulike Stripe-merchant-accounts. Webhook må vite hvilken front basert på URL.
- **Idempotens på alle webhook-events**: bruk `event.id` som unik nøkkel mot `payments.providerEventId`.
- **Aldri direkte tracking-kall**: gå via `TrackingDispatcher` slik T4 etablerte.
- **Hub-plassering**: Stripe-config under `koblinger/betalinger`.

## Relevant files
- `server/services/billing-adapter.ts`
- `shared/schema/orders.ts`
- `shared/schema/system.ts`
- `server/routes/orders.ts`
- `client/src/pages/admin/_shell/KoblingerHub.tsx`
- `client/src/pages/admin/_routes.ts`
