# Checkout-pipeline (Task #225)

Checkout er én sammenhengende sekvensiell pipeline der alle gates kjøres
serielt og atomisk. Hvis noen del feiler, ruller hele transaksjonen tilbake.

## Tre checkout-typer

Resolveren `resolveCheckoutPolicy(productId, marketCode, frontId)`
bestemmer hvilken type som skal vises:

| Type            | Brukstilfelle                                        |
| --------------- | ---------------------------------------------------- |
| `form_invoice`  | Norsk faktura-only-skjema (mest brukt — tlf+adresse) |
| `form_payment`  | Skjema med betalings-valg (faktura, vipps, kort)     |
| `cart`          | Full handlekurv med flere SKU-er                     |

## Prioritet (mest spesifikk vinner)

```
product_checkout_overrides[productId, marketCode]
  → product_checkout_overrides[productId, null]
    → market_policies[marketCode].defaultCheckoutType
      → fronts[frontId].defaultCheckoutType
        → "form_invoice" (system-default)
```

Samme prioritet brukes for `allowedPaymentMethods`. Tom liste betyr "arve
fra forrige nivå".

## Sekvens (én ordre, fra `POST /api/checkout/submit`)

```
1.  bot-vern v1                 honeypot, submit-tid, IP/phone rate-limit
2.  validering                  zod-schema mot input
3.  normalisering               normalizePhone/Email/Address/Name
4.  policy-resolve              checkout-type + tillatte betalingsmetoder
5.  identitets-graf-record      noder + kanter, mutasjons-signaler
6.  fraud-score                 graf-score + fraud-engine-score
7.  blacklist-sjekk             phone_blacklist hit → +100 → blokk
8.  geo-sjekk                   norsk leveranse + utenlandsk IP → +20
9.  SMS-verifiserings-policy    krever 422 + verifikasjon hvis policy slår
10. kreditt-sjekk (kun faktura) live mot invoice_ledger
11. fraud-blokk                 score 91+ → 403 + kun forskuddsbetalings-PSP
12. consents + fingerprint      audit-log
13. ordre-opprettelse           transaksjonell DB-skriv
14. tracking-gate-status        sett basert på score-bånd
15. respons                     ordreId, trackingGateStatus, requirePsp?
16. (kun PSP-metoder) PSP-launch  klient kaller /api/checkout/psp-session
                                  → vipps/stripe redirect, klarna iframe
```

Score-bånd:

| Score   | Status               | Tracking-firewall    |
| ------- | -------------------- | -------------------- |
| 0–60    | accept               | approved → fyrer     |
| 61–90   | review (manuell)     | pending_review → kø  |
| 91+     | block                | rejected → discard   |

## Endepunkter

| Method | Path                                    | Formål                        |
| ------ | --------------------------------------- | ----------------------------- |
| POST   | `/api/checkout/draft`                   | Opprett draft (steg 1, klient) |
| GET    | `/api/checkout/draft/:id`               | Hent draft til facade-render  |
| GET    | `/api/checkout/policy`                  | Resolved policy (productId+marketCode+frontId) |
| POST   | `/api/checkout/sms/request`             | Be om SMS-kode                |
| POST   | `/api/checkout/sms/confirm`             | Bekreft kode → token          |
| POST   | `/api/checkout/submit`                  | Kjør pipelinen (alle gates)   |
| POST   | `/api/checkout/psp-session`             | Lag PSP-sesjon for ferdig ordre (vipps/klarna/stripe) |
| GET    | `/api/order/:id/tracking-state`         | Browser-guard polling         |

## PSP-launch (steg 16)

Når kunden velger en betalingsmetode som ikke er `invoice`, lager
`POST /api/checkout/submit` ordren med `paymentStatus = psp_pending`.
Klienten må deretter kalle `POST /api/checkout/psp-session` med ordrens
id og valgt provider (`vipps` / `klarna` / `stripe`). Responsen styrer
hva fasaden gjør:

| Provider | Modus     | Klient-handling                                          |
| -------- | --------- | -------------------------------------------------------- |
| vipps    | redirect  | `window.location.assign(redirectUrl)` → Vipps-app/web    |
| klarna   | redirect  | `htmlSnippet` injiseres i en container (Klarna-widget)   |
| stripe   | redirect  | `window.location.assign(redirectUrl)` → Stripe Checkout  |
| stripe   | intent    | `clientSecret` + `publishableKey` → Stripe Elements      |

For Klarna setter ruteren `metadata.pushUrl` =
`/api/webhooks/klarna/<frontId>` automatisk slik at Klarna sin push-
notification bekrefter ordren via `klarna-webhook-handler` og flipper
`payments.status` til `succeeded`. Vipps gjør tilsvarende via sin
ePayment-webhook (`/api/webhooks/vipps/<frontId>`) — `successUrl`
sendes som `returnUrl` slik at kunden lander på `/c/takk/<orderId>`
etter betaling.

## Standalone kundefasade

Ny rute `/c/:frontSlug/:orderDraftId` rendrer riktig komponent basert
på resolved policy:

* `FormInvoiceCheckout` — kun-faktura-skjema
* `FormPaymentCheckout` — skjema med betalings-valg
* `CartCheckout` — full handlekurv

Per-front branding hentes fra T1-resolveren (`x-front-slug`).

## Atomisk transaksjon

`CheckoutPipeline.create(input)` bruker én transaksjon for steg 5–14:
identitets-graf, fingerprint, consents, ordre. Hvis fraud-blokk eller
kreditt-blokk gir avbrudd, ruller transaksjonen tilbake og ingenting
skrives utenom audit-logger (`credit_check_log`, `checkout_attempts`,
`identity_mutation_log`) som er ment som forsøks-spor.

## Eksempel-respons (faktura-blokk med fallback)

```json
{
  "ok": false,
  "code": "credit_blocked_with_fallback",
  "blockReason": "max_overdue_count exceeded",
  "requirePsp": true,
  "providers": ["stripe", "vipps"],
  "orderDraftId": "..."
}
```

## Eksempel-respons (verifisering kreves)

```json
{
  "ok": false,
  "code": "verification_required",
  "verificationId": "...",
  "phoneMasked": "+47 ** ** 77 66",
  "expiresInSec": 600
}
```
