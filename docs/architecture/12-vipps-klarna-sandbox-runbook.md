# Vipps & Klarna Sandbox — Live Run Runbook

> ## ⛔ Status: BLOKKERT — venter på manuell kjøring
>
> Per **2026-04-29** er resultat-tabellen i seksjon 6 fortsatt tom.
> Task #257 (live-kjøring av alle 7 scenarioer) kan ikke fullføres fra
> agent-miljøet og er markert blokkert til en person med følgende tilganger
> kjører den manuelt og fyller inn tabellen:
>
> **Mangler / forutsetninger som må skaffes først:**
> - [ ] Vipps test-merchant registrert på <https://portal.vipps.no/register/test>
>       (`client_id`, `client_secret`, `subscription_key`, `merchant_serial_number`)
> - [ ] Vipps MT-app installert på fysisk telefon med norsk testnummer,
>       innlogget med en Vipps-testbruker
> - [ ] Klarna playground-konto på <https://playground.eu.portal.klarna.com>
>       (`username`/UID + `password`, region `eu`)
> - [ ] Publikt-tilgjengelig `BASE_URL` (Replit deployment eller `cloudflared`-tunnel)
>       som Vipps og Klarna sine push-servere kan nå utenfra
> - [ ] Webhook-URLer registrert hos begge PSPer (se seksjon 2) med tilhørende
>       secret/bearer token speilet i `/admin/koblinger/betalinger/{vipps,klarna}`
> - [ ] SQL-tilgang til `payments` + `payment_events` for å verifisere idempotens
>
> **Når alt over er på plass**, kjør seksjon 3–5, fyll inn dato/reference/OK-Avvik
> i seksjon 6 for hvert av de 7 scenarioene, og logg eventuelle payload-avvik
> i seksjon 6 nederst. Da kan oppgaven lukkes.

Task #248 ferdigstilte kode-audit + dedupe/payload-fixes for begge PSPer.
Task #255 produserte denne runbooken. Task #257 er **manuell live-kjøring**
mot ekte sandbox-credentials — den kan ikke utføres fra agent-miljøet fordi
den krever ressursene listet i blokken over.

Bruk denne runbooken som sjekkliste når dere faktisk kjører testen.
Resultatene + eventuelle nye payload-shape-discrepancies skal logges
nederst i dokumentet, slik at oppfølgingsfix kan plukke dem opp.

---

## 0. Forutsetninger

| Krav | Hvor / hvordan |
|------|---------------|
| Publikt-tilgjengelig basis-URL `BASE_URL` | Replit deployment-URL, eller en `cloudflared`-tunnel mot dev. Må kunne nås fra Vipps/Klarna sine push-servere (utenfor VPN). |
| Vipps test-merchant | Registrer på <https://portal.vipps.no/register/test>. Du får `client_id`, `client_secret`, `subscription_key` (Ocp-Apim), `merchant_serial_number` (MSN) for sandbox. |
| Vipps MT-app installert på telefonen | App Store/Play Store: «Vipps MT». Logg inn med norsk testbruker. |
| Klarna playground-konto | Registrer på <https://playground.eu.portal.klarna.com>. Du får `username` (UID) og `password`. Region: `eu`. Test-bruker for checkout: bruk Klarna sine [test-personalia for Norge](https://docs.klarna.com/resources/test-credentials/). |
| `frontId` i lokal DB | Velg en eksisterende front (eller opprett én via `/admin/fronts`). Noter UUIDen — den skal brukes i webhook-URLene. |

---

## 1. Sett opp credentials i admin

1. Logg inn i admin og åpne `/admin/koblinger/betalinger/vipps`.
2. Velg riktig front (øverst).
3. Fyll inn:
   - **Mode**: `sandbox`
   - **Client ID**, **Client secret**, **Subscription key (Ocp-Apim)**
   - **Merchant Serial Number (MSN)**: 6-sifret test-MSN
   - **Webhook secret**: lim inn samme verdi du registrerer hos Vipps i steg 2
4. Lagre. UI-en validerer credentials mot `/accesstoken/get` — du skal få grønn «Tilkoblet».
5. Repeter for `/admin/koblinger/betalinger/klarna`:
   - **Mode**: `playground`
   - **Region**: `eu`
   - **Username (UID)**, **Password**
   - **Webhook bearer token**: lim inn samme verdi du registrerer hos Klarna i steg 2

---

## 2. Registrer webhook-URL hos PSP

`<frontId>` er UUID-en fra steg 0.

### Vipps
- I Vipps developer-portalen → din test-app → **Webhooks**
- URL: `${BASE_URL}/api/webhooks/vipps/<frontId>`
- Events (minimum): `epayment.payment.captured.v1`, `epayment.payment.authorized.v1`, `epayment.payment.refunded.v1`, `epayment.payment.aborted.v1`, `epayment.payment.expired.v1`, `epayment.payment.terminated.v1`, `recurring.agreement.activated.v1`, `recurring.agreement.stopped.v1`, `recurring.agreement.expired.v1`, `recurring.charge.captured.v1`, `recurring.charge.failed.v1`
- Secret: samme som du la inn i admin

### Klarna
- I playground-portalen → **Settings → Push notifications**
- URL: `${BASE_URL}/api/webhooks/klarna/<frontId>?order_id={checkout.order.id}`
  *(merk query-string-templaten — Klarna substituerer `{checkout.order.id}` selv)*
- Authorization-header: `Bearer <samme webhook bearer token som i admin>`

---

## 3. Vipps ePayment — capture + refund

1. Generer en ny ordre i checkout-flyten (eller via admin → ny ordre → "Test-betaling").
2. Sluttbruker velger Vipps og fullfører i Vipps MT-appen på telefonen.
3. **Forventet:** webhook `authorized.v1` ankommer → payment-rad i DB får `status='processing'` (eller direkte `succeeded` hvis auto-capture).
4. I `/admin/koblinger/betalinger/vipps` → fane «Transaksjoner» → finn ordren → klikk **Kaprer beløp**.
5. **Forventet:** Vipps sender `captured.v1` → handler oppdaterer payment til `succeeded`, ordren til `paymentStatus='paid'`, faktura blir utstedt+merket betalt, `purchase_pixel`+`purchase_capi` fyrer i tracking-dispatcher.
6. Klikk **Refunder** (full sum) i samme transaksjons-rad.
7. **Forventet:** `refunded.v1` → payment til `refunded`, ordre til `paymentStatus='refunded'`, kreditnota generert (`creditInvoice`).

### Verifisering
```sql
SELECT status, refunded_amount, invoice_id FROM payments
WHERE provider='vipps' AND provider_payment_intent_id='<reference>';

SELECT event_type, provider_event_id, created_at FROM payment_events
WHERE payment_method_code='vipps' AND reference='<reference>'
ORDER BY created_at;
```
Du skal se én rad per unik event-type (auth, capture, refund) — ingen duplikater
selv om Vipps sender retries (idempotensen er på `idempotencyKey` → `id` → fallback).

---

## 4. Klarna playground — accept + capture + refund

1. Generer ny ordre. I checkout velg Klarna.
2. Klarna sin hostede checkout åpner i ny fane → fyll inn norsk test-bruker → fullfør.
3. **Forventet:** Klarna POST-er push uten body-status (kun `{order_id}`). Handleren henter ordren, ser `fraud_status=PENDING` → ingen reconcile, kun audit-log.
4. Etter Klarna sin fraud-vurdering (sekunder i playground): ny push → `fraud_status=ACCEPTED` → handler reconcile-r mot fetched state. Ingen capture ennå (status=`AUTHORIZED`, `captured_amount=0`).
5. I `/admin/koblinger/betalinger/klarna` → finn ordren → klikk **Kaprer beløp**.
6. **Forventet:** ny push → handler ser `captured_amount=total` → payment `succeeded`, ordre `paid`, faktura+tracking som over.
7. Klikk **Refunder**.
8. **Forventet:** ny push → `refunded_amount=total` → payment `refunded`, kreditnota generert.

### Spesielt å verifisere
- `payment_events.providerEventId` skal følge mønsteret `klarna:<orderId>:<status>:<captured>:<refunded>:<fraud>`. Hver state-overgang får sin unike key, samme tilstand dedupes.
- Push uten `order_id` skal IKKE crashe — den havner i audit med `reference=NULL`.

```sql
SELECT provider_event_id, event_type, created_at FROM payment_events
WHERE payment_method_code='klarna' AND reference='<klarnaOrderId>'
ORDER BY created_at;
```

---

## 5. Vipps Recurring — agreement + første charge

1. I admin → opprett en abonnementsordre (engangsbeløp + recurring-plan) og velg Vipps som betalingsmetode.
2. Bekreft i Vipps MT-appen.
3. **Forventet:** webhook `recurring.agreement.activated.v1` → `VippsBillingAdapter` lagrer `providerSubscriptionId` (agreementId) på payments-raden, intern `subscriptions.status='active'`.
4. Trigg første fornyelses-charge (enten manuelt via «Kjør neste fornyelse nå» i admin, eller vent på cron — `server/services/payments/vipps-billing-adapter.ts:scheduleNextCharge`).
5. **Forventet:** webhook `recurring.charge.captured.v1` → handler kjører samme `onPaymentCaptured`-bane som ePayment → ny payment-rad `succeeded`, faktura utstedt+betalt, tracking fyrer.

### Verifisering
```sql
SELECT id, status, provider_subscription_id FROM payments
WHERE provider='vipps' AND subscription_id='<internalSubId>'
ORDER BY created_at;
```
Skal vise én rad for selve agreement-aktiveringen + én rad per fornyelses-charge.

---

## 6. Resultater — fyll inn etter live-kjøring

> **Status per 2026-04-29:** Ingen rader fylt ut. Se BLOKKERT-blokken
> øverst i dokumentet for hvilke tilganger som mangler før denne tabellen
> kan komplettteres.

| Scenario | Dato/tid (CET) | Reference / orderId | Resultat | Notater |
|----------|----------------|---------------------|----------|---------|
| Vipps ePayment capture | _ | _ | ☐ OK / ☐ Avvik | _ |
| Vipps ePayment refund | _ | _ | ☐ OK / ☐ Avvik | _ |
| Klarna fraud accept | _ | _ | ☐ OK / ☐ Avvik | _ |
| Klarna capture | _ | _ | ☐ OK / ☐ Avvik | _ |
| Klarna refund | _ | _ | ☐ OK / ☐ Avvik | _ |
| Vipps Recurring agreement aktivert | _ | _ | ☐ OK / ☐ Avvik | _ |
| Vipps Recurring første charge kapret | _ | _ | ☐ OK / ☐ Avvik | _ |

### Payload-shape-discrepancies oppdaget
> Logg her enhver event hvor handleren ikke fant felt der den forventet det,
> eller hvor `payment_events.eventType`/`reference` ble feil. Inkluder full
> JSON fra `payment_events.rawPayload` slik at fix kan gjøres i
> `vipps-webhook-handler.ts` / `klarna-webhook-handler.ts`.

```
(tom — fyll ut ved første avvik)
```
