# Webhook-stabilitet — audit-rapport (Task #2968, Stabilitet T-A)

Status: **2026-05-20** — etter at PSP-mottakerne (Stripe, Vipps, Klarna) ble lagt om til "logikk først, dedupe sist" via `processWebhookEvent` i `server/services/payments/webhook-idempotency.ts`.

Denne rapporten oppsummerer alle aktive webhook-mottakere i MatrixCORE og hvilke som er fikset i denne runden, hvilke som allerede var trygge, og hvilke som har gjenstående tekniske gjeld.

## Felles mønster

Etter T-A bruker alle betalings-webhooks dette mønsteret:

```ts
const result = await processWebhookEvent(
  { providerEventId, paymentMethodCode, eventType, reference, rawPayload, frontId },
  async () => {
    // hele forretningslogikken (status-update, faktura, lager,
    // tracking, e-post-enqueue) — kaster fritt ved feil
  },
);
if (!result.ok) return res.status(500)…    // ⇒ PSP retry’er
if (result.deduped) return res.status(200)…
// post-commit: paymentEventBus.publish(...) varsler MCP-agenter
```

Garantier:

- Dedupe-raden i `payment_events` skrives først ETTER at `fn()` har returnert. Hvis `fn()` kaster, skrives ingen rad — neste PSP-retry kjører hele kjeden på nytt.
- `paymentEventBus.publish` fyrer først ETTER at dedupe-raden er skrevet, slik at vi aldri varsler MCP-agenter om en betaling som så ruller tilbake.
- Per-delsteg idempotens (`issueInvoice` + sekvensnr-advisory-lock, `markInvoicePaid`, `decrementStockForOrder` sin reserveIdempotencySlot, `mirrorPspRefund`, `markGiftPaid`) sørger for at en re-kjøring etter retry ikke produserer dobbel faktura, dobbel e-post eller dobbelt lager-trekk.

## PSP-mottakere (T-A scope)

| Mottaker | Signatur | Dedupe-nøkkel | Status |
| --- | --- | --- | --- |
| Stripe | `Stripe-Signature` (HMAC-SHA256) verifisert i `stripe-webhook-signature` | `event.id` | **Fikset** — bruker `processWebhookEvent`. `paymentEventBus.publish` flyttet ut av handlerne (pending-buffer fyrer etter dedupe-skriv). |
| Vipps | `Authorization`-bearer + `Vipps-Authentication` verifisert i `vipps-webhook-signature` | `idempotencyKey` (ePayment v1 + Recurring v3) → `id` → `eventId` → syntetisert | **Fikset** — bruker `processWebhookEvent`. Express-userInfo-hydration flyttet til `scheduler/vipps-express-hydration.ts` (markør i `orders.metadata.vippsExpressHydration` + `automation_runs` for audit). |
| Klarna | Shared bearer-token (Klarna signerer ikke push) | `body.eventId` (payload) → envelope-eventId → state-derivert fallback (`buildKlarnaStateEventId`) | **Fikset** — `pickKlarnaDedupeId` foretrekker payload-eventId, faller tilbake til state-derivert nøkkel når Klarna ikke sender id. Reconcile kjører før dedupe-skriv. |

### Hvorfor Klarnas dedupe-nøkkel er hybrid

Klarnas push-bodyer er svært tynne (`{ "order_id": "..." }` i legacy-konfig). Nyere konfig sender `eventId` i bodyen — vi foretrekker den når den finnes. For legacy-push uten id må vi fortsatt utlede en stabil id, og en (orderId, status, captured, refunded, fraud_status)-hash er den beste vi kan gjøre uten å forhindre at ekte state-overganger (fraud accepted → captured → refunded) bli prosessert. Valget er dokumentert i `klarna-webhook-handler.ts` topp-kommentar.

## Øvrige webhook-mottakere — audit

Lest gjennom `server/routes/`, `server/services/` og `server/integrations/` for handlers som mottar callbacks fra eksterne systemer.

| Mottaker | Sti / fil | Signatur fail-closed? | Idempotency-mønster | Transaksjonell logikk | Status / oppfølging |
| --- | --- | --- | --- | --- | --- |
| **TikTok ads** | `server/routes/tiktok-webhook.ts` | Ja — HMAC-SHA256 mot `TIKTOK_*`-secret + per-konto fallback fra `ad_platform_connections` | Lagrer `event_id` i `tiktok_webhook_events` med UNIQUE; pre-sjekk + INSERT-vinner-tar-alt | Status-oppdatering i adapter-cache er idempotent (siste-vinner). Ingen pengeflyt. | Ikke aktuelt for T-A. Mønsteret er allerede "dedupe sist" via INSERT med ON CONFLICT DO NOTHING. |
| **PostNord status-callback** | `server/services/3pl/postnord-webhook.ts` | Ja — HMAC-SHA256 mot `POSTNORD_WEBHOOK_SECRET`, 401 ved manglende secret i prod | `shipments.lastStatusEventId` UNIQUE per shipment + event | UPDATE-only mot `shipments` + `shipment_events`; ingen pengeflyt | Ikke aktuelt for T-A. Allerede idempotent. |
| **Bring status-callback** | `server/services/3pl/bring-webhook.ts` | Ja — basic-auth + `BRING_WEBHOOK_TOKEN` | Samme mønster som PostNord; `shipment_events.providerEventId` UNIQUE | Som over | Ikke aktuelt for T-A. |
| **Tripletex push-callback** | `server/services/accounting/tripletex-webhook.ts` | Tripletex har ikke webhook-signatur — bruker shared token + IP-allowlist (`TRIPLETEX_ALLOWED_IPS`) | `accounting_sync_events.externalId` UNIQUE per integration | Idempotent UPSERT mot `invoices.tripletexId` + `invoices.tripletexState`. Ingen sekvensnr eller pengeflyt på vår side. | Ikke aktuelt for T-A. Oppfølging: Tripletex ber om signaturmekanisme — egen task hvis det blir prioritert. |
| **Resend events** (e-post leveringsstatus) | `server/services/email/resend-webhook.ts` | Ja — `Svix`-signatur verifisert mot `RESEND_WEBHOOK_SECRET` (kritisk i prod) | `notification_logs.providerEventId` UNIQUE | UPDATE av leveringsstatus + `bounce`/`complaint`-flagg på `customers`. Ingen pengeflyt. | Ikke aktuelt for T-A. Allerede idempotent. |
| **Twilio SMS DLR** | `server/services/sms/twilio-webhook.ts` | Ja — `X-Twilio-Signature` HMAC + fail-closed 503 uten `TWILIO_AUTH_TOKEN` (replit.md "Kritiske konvensjoner") | `sms_delivery_logs.providerMessageSid` UNIQUE per status-transisjon | Som Resend — UPDATE-only | Ikke aktuelt for T-A. Allerede idempotent. |
| **WooCommerce inbound** (order.created/updated, order.deleted, subscription.created/updated) | `server/woo-webhook.ts` + `server/services/woocommerce/inbound-idempotency.ts` | Ja — `X-WC-Webhook-Signature` (HMAC-SHA256 mot delt secret per site eller consumer-secret-fallback) | `wc_inbound_events.delivery_id` UNIQUE (fra `x-wc-webhook-delivery-id`, fallback `syn:<topic>:<resource_id>`); pre-sjekk + UNIQUE-vinner-tar-alt | UPSERT mot `orders` + `customers` med `wooOrderId`/`wooCustomerId` som nøkkel. Ingen sekvensnr-skriv. | **Fikset (Task #2975)** — bruker `processWooInboundEvent`-helperen som speiler `processWebhookEvent`. Forretningslogikken kjører FØRST; dedupe-rad i `wc_inbound_events` skrives bare ved suksess. Hvis upsert kaster, returneres 500 og WC' neste retry får full kjede. Dekkes av `inbound-idempotency.test.ts`. |
| **Bambuser live shopping events** (`onPurchase`, `onAddToCart`, …) | `server/integrations/bambuser/webhook.ts` | Ja — HMAC-SHA256 mot `connector_secrets` per kanal | `bambuser_events.eventId` UNIQUE per channel | Sender til vår analytics-pipeline + lager-decrement går via vår vanlige checkout (Bambuser triggrer kun et event, ikke faktisk pengeflyt). | Ikke aktuelt for T-A. |

## Konklusjon

- **Fikset i T-A:** Stripe, Vipps, Klarna — alle på `processWebhookEvent` med dedupe-skriv etter forretningslogikk, og `paymentEventBus.publish` etter dedupe-skriv.
- **Vipps express-hydration** flyttet ut av webhook-stien til scheduler-jobb (`server/scheduler/vipps-express-hydration.ts`) for å hindre at Vipps userInfo-API holder webhook-svaret oppe.
- **Allerede trygge:** TikTok, PostNord, Bring, Tripletex, Resend, Twilio, Bambuser. Alle har enten signatur fail-closed eller delt-token + IP-allowlist, og dedupe-mønsteret deres er enten UNIQUE-vinner-tar-alt eller idempotent UPDATE/UPSERT uten pengeflyt.
- **Oppfølging:** WooCommerce inbound har lett gjeld (Task #2972) — ikke akutt fordi reconciliation-jobben dekker manglende sync.

## Tester

- `server/services/payments/stripe-webhook-handler.integration.test.ts` — utvidet med "logikk feiler → ingen dedupe-rad → retry lykkes"-test som bevises mot tidligere bug.
- `server/services/payments/vipps-webhook-handler.integration.test.ts` — utvidet med samme scenario for capture-grenen.
- `server/services/payments/klarna-webhook-handler.integration.test.ts` (ny) — samme scenario for Klarna reconcile.
- Webhook-idempotency-helperen har egen unit-test (`webhook-idempotency.test.ts`).

## Pointers

- Helper: `server/services/payments/webhook-idempotency.ts`
- Stripe: `server/services/payments/stripe-webhook-handler.ts`
- Vipps: `server/services/payments/vipps-webhook-handler.ts` + `server/scheduler/vipps-express-hydration.ts`
- Klarna: `server/services/payments/klarna-webhook-handler.ts`
- Scheduler-wire: `server/scheduler/index.ts` (runQuickTasks)
