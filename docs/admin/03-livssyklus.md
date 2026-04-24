# Livssyklus — fra annonseklikk til firet konvertering

Dette dokumentet beskriver hele reisen og når data skapes/oppdateres.

---

## 1. Hele flyten på én side

```
KLIKK PÅ ANNONSE
   │  URL: ?utm_source=facebook&fbclid=AbC123
   ▼
useUtmCapture (klient)
   ├─ tildeler visitorId
   ├─ lagrer UTM/gclid/fbclid i sessionStorage
   └─ sender POST /api/analytics/pageview
         │
         ▼
   SESSION + PAGEVIEW opprettes
         │
         ▼ (bruker surfer)
   TOUCHPOINTS + FUNNEL_EVENTS logges fortløpende
         │
         ▼ (bruker fyller ut telefon)
   ABANDONED_CART (hvis avbrutt)
         │
         ▼ (bruker fullfører checkout)
   POST /api/order/create
         │
         ├─→ FraudEngine vurderer
         ├─→ ORDER opprettes (status: pending eller fraud_held)
         ├─→ CUSTOMER opsertes (telefon = nøkkel)
         ├─→ PENDING_CONVERSION opprettes (status: pending)
         └─→ Background-jobb sender til WooCommerce
              │
              ▼
   WOO LAGER WOO-ORDRE
         │
         ▼ (Woo bekrefter)
   POST /api/woo/webhook
         │
         ├─ status = processing/completed
         │     ├─→ Order.status oppdateres
         │     ├─→ PENDING_CONVERSION.status = fired
         │     ├─→ CONVERSION opprettes
         │     ├─→ Meta CAPI Purchase event fires
         │     └─→ Google Enhanced Conversion fires
         │
         ├─ status = cancelled/failed
         │     └─→ PENDING_CONVERSION.status = cancelled
         │
         └─ FraudEngine markerer i ettertid
               └─→ PENDING_CONVERSION.status = fraud_blocked
```

---

## 2. Steg-for-steg

### Steg 1 — Annonseklikk
Bruker klikker en Meta- eller Google-annonse med UTM + klikk-ID i URL.

### Steg 2 — Landing
- `useUtmCapture`-hook (i `client/src/hooks/useUtmCapture.ts`) kjører ved første sidelasting
- Henter UTM-tags og `gclid`/`fbclid` fra URL
- Lagrer i `sessionStorage` som `royaltan_utm_data`
- Tildeler ny `visitorId` hvis ikke finnes
- Sender `POST /api/analytics/pageview`

### Steg 3 — Sesjon-opprettelse
Server-side i `server/routes/tracking.ts`:
- Oppretter rad i `sessions` med UTM-attribusjon
- Oppretter rad i `page_views`
- `traffic-classifier.ts` klassifiserer trafikken (`paid`, `organic`, …)

### Steg 4 — Surfing
For hver handling:
- `touchpoints` får en rad
- Hvis det er et nøkkelsteg (`product_view`, `checkout_start`, …) → også `funnel_events`

### Steg 5 — Telefon innfylt
Når bruker fyller telefon i checkout-skjemaet:
- Funnel-event `phone_entered` logges
- Hvis bruker forlater siden uten å fullføre → `abandoned_carts` oppretter rad med `recoveryToken`
- Recovery-e-post sendes etter X minutter (via `abandoned-cart-scheduler.ts`)

### Steg 6 — Bestilling sendt
`POST /api/order/create` (i `server/routes/orders.ts`):
1. Validerer input
2. **Auto-tagging:** Hvis `fbclid` finnes uten utm_source → setter `utmSource = 'facebook'`
3. **FraudEngine** scorer:
   - IP-historikk
   - Telefon-/adresse-mønster
   - VPN-mistanke
   - Hvis høy risiko → status = `fraud_held`, ellers `pending`
4. **`upsertCustomerByPhone`** finner/oppretter kunde:
   - Hvis ny: setter `firstUtm*` permanent
   - Alltid: oppdaterer `lastUtm*`, `totalOrders`, `lastOrderAt`
5. **`order` opprettes** i DB
6. **`pending_conversion` opprettes** med status `pending`
7. **Returnerer success** til klient (kunden ser takk-side umiddelbart)
8. **Background-jobb** (`order-background-processor.ts`) sender til Woo

### Steg 7 — Woo-bekreftelse
`POST /api/woo/webhook` (i `server/woo-webhook.ts`):
- `order.created` / `order.updated` mottas
- Status mappes:
  - Woo `processing` → lokal `processing`
  - Woo `completed` → lokal `completed`
  - Woo `cancelled` → lokal `cancelled`
  - Woo `failed` → lokal `failed`
  - Woo `refunded` → lokal `refunded`

### Steg 8 — Konvertering fires
`delayed-conversion.ts` triggers ved `processing`/`completed`:
1. Sjekker at `pending_conversion.status === 'pending'` (idempotens)
2. Bekrefter at `fraudScore < terskel`
3. Sender til Meta CAPI (`server/facebook.ts`):
   - Event `Purchase`, value, currency, hashed phone/email
   - Inkluderer `fbclid` for matching
4. Sender til Google Enhanced Conversions (`server/google-ads.ts`):
   - Inkluderer `gclid`, hashed PII
5. Setter `pending_conversions.status = fired`
6. Oppretter rad i `conversions` (= "sporet konvertering")
7. Setter `orders.fbPurchaseFired = true`

### Steg 9 — Etterspill
- Hvis Woo melder `cancelled` etter at konvertering er firet:
  - Refusjons-event sendes ikke automatisk i dag (forbedringsforslag)
- `customer-intelligence.ts` synker daglig fra Woo for å fange status-endringer som webhooks misser

---

## 3. Idempotens og sikkerhetsnett

| Mekanisme | Hvor | Hva den beskytter mot |
|---|---|---|
| `wooOrderId` UNIQUE-constraint | `orders` | Dobbeltimport fra Woo |
| `pending_conversions.eventId` | sendes til Meta/Google | Dobbeltfiring av samme konvertering |
| `orders.fbPurchaseFired` | flag | Refiring til Meta |
| `woo-retry.ts` | bakgrunns-job | Webhook-failure-recovery |
| `customer-intelligence.ts daglig sync` | scheduler | Mangledne webhooks |

---

## 4. Hva kan gå galt

| Risiko | Konsekvens | Avbøtende |
|---|---|---|
| Klient mister sessionStorage (Safari ITP) | Tap av attribusjon | Mindre kritisk siden gclid/fbclid er i URL |
| Webhook fra Woo feiler | Konvertering fires aldri | Daglig sync fanger opp |
| Meta CAPI feiler | Tap av optimering for én ordre | Pending_conversion logger feil; manuell retry |
| FraudEngine false positive | Ekte ordre blokkeres | Manuell review i Salg → Svindel-fanen |
| Bruker bytter telefon | Ny customer-rad opprettes | E-post brukes som sekundær matching |

---

## 5. Tidslinje-eksempel

```
T+0s   Klikk på Facebook-annonse
T+0s   Lander på /produkt/x?utm_source=facebook&fbclid=ABC
T+1s   useUtmCapture lagrer i sessionStorage
T+1s   pageview registrert
T+45s  Bruker går til /bestill
T+90s  Skriver telefonnummer → funnel_event 'phone_entered'
T+120s Klikker "Bestill"
T+120s POST /api/order/create
T+121s ORDER opprettet (pending), PENDING_CONVERSION opprettet
T+121s Bruker ser takk-side
T+123s Background-jobb POSTer til Woo
T+125s Woo svarer med wooOrderId
T+126s wooOrderId lagres på order
T+180s Woo-betaling går gjennom → status=processing
T+181s Woo-webhook: status=processing
T+181s ORDER status oppdatert
T+181s PENDING_CONVERSION fired
T+182s Meta CAPI Purchase event sendt
T+182s Google Enhanced Conversion sendt
T+182s CONVERSION-rad opprettet (= "sporet konvertering")
```
