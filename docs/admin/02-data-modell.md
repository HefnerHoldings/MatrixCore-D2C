# Datamodell

Dette dokumentet beskriver alle tabeller relatert til ordre, kunder, sporing og rapportering.

Skjemaet ligger i `shared/schema/` fordelt på 6 filer:
- `core.ts` — sessions, page_views, conversions
- `orders.ts` — orders, customers, subscriptions, abandoned_carts, pending_conversions
- `marketing.ts` — campaigns, ad_spend, partners
- `intelligence.ts` — AI/ML-tabeller
- `system.ts` — visitors, dropout, fraud
- `content.ts` — innhold

---

## 1. Brukerlag

### `visitor_profiles`
Teknisk fingeravtrykk-profil per besøkende.

| Felt | Type | Beskrivelse |
|---|---|---|
| `visitorId` | text PK | Unik klient-ID |
| `ipAddress` | text | IP |
| `browserName` | text | Nettleser |
| `deviceBrand` | text | Enhet (iPhone, Samsung, …) |
| `vpnSuspected` | boolean | Heuristikk |

### `sessions`
Én besøksøkt.

| Felt | Type | Beskrivelse |
|---|---|---|
| `id` | uuid PK | Sesjons-ID |
| `visitorId` | text FK → visitor_profiles | |
| `utmSource/Medium/Campaign/Term/Content` | text | UTM-tags ved start |
| `gclid` / `fbclid` | text | Klikk-ID-er |
| `referrer` | text | |
| `landingPage` | text | |
| `startedAt` / `endedAt` | timestamp | |

### `page_views`
Hver enkelt sidevisning.

| Felt | Type | Beskrivelse |
|---|---|---|
| `sessionId` | uuid FK | |
| `url` | text | |
| `viewedAt` | timestamp | |
| `dwellTime` | integer | Tid på siden |

---

## 2. Adferdslag

### `touchpoints`
Generiske handlinger.

| Felt | Type | Beskrivelse |
|---|---|---|
| `sessionId` | uuid FK | |
| `actionType` | text | F.eks. `cta_click`, `scroll_depth_50` |
| `payload` | jsonb | Fri-form data |

### `funnel_events`
Bare nøkkelstegene i kjøpsreisen (5–6 stk.).

| Felt | Type | Beskrivelse |
|---|---|---|
| `sessionId` | uuid FK | |
| `step` | text | `landing` / `product_view` / `checkout_start` / `phone_entered` / `purchase` |
| `occurredAt` | timestamp | |

---

## 3. Salgslag

### `orders`
En *intensjon om kjøp*.

| Felt | Type | Beskrivelse |
|---|---|---|
| `id` | uuid PK | |
| `wooOrderId` | text | Foreign-ID fra WooCommerce |
| `customerId` | uuid FK → customers | |
| `visitorId` | text | Teknisk attribusjon |
| `sessionId` | uuid | |
| `orderValue` | numeric | Total beløp (NOK, kroner — ikke øre) |
| `currency` | text | Default `NOK` |
| `status` | text | Se [06-status-pipeline.md](./06-status-pipeline.md) |
| `wooStatus` | text | Rå status fra Woo |
| `phone` / `email` | text | |
| `utmSource/Medium/Campaign/…` | text | Bestillingskilde (last-touch i sesjon) |
| `gclid` / `fbclid` | text | |
| `fraudScore` | integer | 0–100 |
| `fbPurchaseFired` | boolean | (legacy) Om Meta CAPI er firet |
| `metaConversionFiredAt` | timestamp | (planlagt) |
| `googleConversionFiredAt` | timestamp | (planlagt) |
| `createdAt` / `updatedAt` | timestamp | |

### `customers`
Aggregert kjøperprofil.

| Felt | Type | Beskrivelse |
|---|---|---|
| `id` | uuid PK | |
| `phone` | text UNIQUE | Primærnøkkel for matching |
| `email` | text | |
| `firstName` / `lastName` | text | |
| `totalOrders` | integer | |
| `totalRevenue` | numeric | Sum av salg |
| `clv` | numeric | Beregnet CLV |
| `firstOrderAt` | timestamp | |
| `lastOrderAt` | timestamp | |
| `firstUtmSource/Medium/Campaign` | text | First-touch (livstid) |
| `lastUtmSource/Medium/Campaign` | text | Last-touch (oppdateres) |
| `rfmSegment` | text | RFM-klassifisering |
| `fraudScore` | integer | |
| `subscriptionStatus` | text | |

### `subscriptions`
Recurring billing.

| Felt | Type | Beskrivelse |
|---|---|---|
| `wooSubscriptionId` | text | |
| `customerId` | uuid FK | |
| `status` | text | active / on-hold / cancelled |
| `recurringAmount` | numeric | |
| `nextPaymentDate` | timestamp | |
| `totalRenewals` | integer | |

### `abandoned_carts`
Forlatte handlekurver.

| Felt | Type | Beskrivelse |
|---|---|---|
| `visitorId` | text | |
| `phone` / `email` | text | |
| `recoveryToken` | text UNIQUE | Brukes i recovery-URL |
| `emailSent` | boolean | |
| `recovered` | boolean | Ble hentet via lenken |
| `convertedOrderId` | uuid FK → orders | Hvis det ble en bestilling |

### `pending_conversions`
Mellomtilstand før firing til ad-plattformer.

| Felt | Type | Beskrivelse |
|---|---|---|
| `orderId` | uuid FK → orders | |
| `wooOrderId` | text | |
| `eventId` | text | Idempotens-ID for Meta/Google |
| `status` | text | `pending` / `fired` / `cancelled` / `fraud_blocked` |
| `firedAt` | timestamp | |
| `firedTo` | text | `meta` / `google` / `both` |

### `conversions`
Bekreftede konverteringsevents firet til ad-plattformer.

| Felt | Type | Beskrivelse |
|---|---|---|
| `id` | uuid PK | |
| `sessionId` | uuid FK | |
| `visitorId` | text | |
| `orderId` | uuid FK → orders | |
| `value` | numeric | Beløpet som ble rapportert |
| `utmSource/Medium/Campaign` | text | Som lå på sesjonen |
| `firedAt` | timestamp | |

---

## 4. Marketing-lag

### `ad_campaigns`
Kampanjehierarki.

| Felt | Type | Beskrivelse |
|---|---|---|
| `name` | text | |
| `partnerId` | uuid | (valgfri) — knytter til en partner |
| `utmSource/Medium/Campaign` | text | Standardiserte tags |
| `totalSpend` | numeric | |
| `totalConversions` | integer | |
| `totalRevenue` | numeric | |
| `roas` / `cpa` | numeric | |

### `ad_spend`
Daglig annonsekostnad.

| Felt | Type | Beskrivelse |
|---|---|---|
| `date` | date | |
| `platform` | text | `meta` / `google` / `tiktok` |
| `campaignId` | uuid FK | |
| `spend` | numeric | |
| `impressions` / `clicks` / `conversions` | integer | |

### `ad_creative_variants`
A/B-testede annonsekreative.

| Felt | Type | Beskrivelse |
|---|---|---|
| `campaignId` | uuid FK | |
| `imageUrl` / `headline` / `body` | text | |
| `roas` / `cpa` / `ctr` | numeric | |

### `partners`
Partner-/affiliate-program.

| Felt | Type | Beskrivelse |
|---|---|---|
| `name` | text | |
| `utmSources` | text[] | Hvilke kilder som krediteres partneren |
| `commissionPercent` | numeric | |

---

## 5. Sentrale relasjoner

```
visitor_profiles ─< sessions ─< page_views
                              ├─< touchpoints
                              ├─< funnel_events
                              └─< orders ─< pending_conversions
                                       └─> conversions
                                       └─> customers
customers ─< subscriptions
abandoned_carts ─> orders (når den konverterer)
ad_campaigns ─< ad_spend
ad_campaigns ─< ad_creative_variants
partners ─< ad_campaigns (via partnerId)
```

---

## 6. Indekser å være obs på

For ytelse er disse indeksene kritiske (verifiseres ved oppstart i `server/db.ts`):

- `orders(status)` + `orders(createdAt)`
- `orders(visitorId)` for cross-session lookup
- `orders(phone)` for kunde-matching
- `sessions(visitorId, startedAt)`
- `conversions(orderId)` UNIQUE
- `pending_conversions(status, createdAt)` for retry-jobben

---

## 7. Migreringsnotater

- **Øre vs kroner:** Tidligere ble beløp lagret i øre (heltall). Migrert til kroner (numeric) i `ore-to-kroner-migration.ts`. Sjekk denne filen ved import av historiske data.
- **`fbPurchaseFired`:** Eldre ordre kan mangle dette flagget; behandles som `false`.
