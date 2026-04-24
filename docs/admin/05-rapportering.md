# Rapportering — hva betyr hvert tall i admin

Dette er fasitlista for hva hvert KPI-tall faktisk er.

---

## Kontrollsenter (Dashboard)

### Omsetning (hovedwidget)
- **Datakilde:** `orders WHERE status IN ('processing', 'completed')`
- **Beregning:** `SUM(orderValue)`
- **Inkluderer:** Frakt, mva
- **Periode:** Valgt periode (default 30 dager)
- **Sammenligning:** Forrige tilsvarende periode

### Antall salg
- **Datakilde:** Samme som over
- **Beregning:** `COUNT(*)`
- **NB:** Heter "Konverteringer" i dagens UI — dette skal byttes til "Salg"

### Konverteringsrate
- **Beregning:** `antall_salg / unike_besøkende * 100`
- **Datakilde:** `orders` (paid) + `sessions` (distinct visitorId)

### AOV (Snitt ordreverdi)
- **Beregning:** `omsetning / antall_salg`

### Unike besøkende
- **Datakilde:** `COUNT(DISTINCT sessions.visitorId)` for perioden

---

## Salg → Oversikt (Sales Dashboard)

### Brutto omsetning
- **Beregning:** `SUM(orderValue)` — paid ordre
- **Inkluderer:** Frakt, mva

### Produktinntekt
- **Beregning:** `SUM(orderValue - shipping_total - tax_total)`
- **NB:** Krever at frakt og mva er lagret separat — ikke alltid tilgjengelig for eldre ordre

### Fraktinntekt
- **Beregning:** `SUM(shipping_total)` — paid ordre

### Salg per dag (trend-graf)
- **Datakilde:** Group by `DATE(orders.createdAt)`

### Salg per kanal/source
- **Datakilde:** Group by `orders.utmSource`
- **NB:** Bruker bestillingskilde (last-touch i sesjon)

---

## Salg → Bestillinger (ordrelisten)

### Statuser i listen
Se [06-status-pipeline.md](./06-status-pipeline.md) for full beskrivelse.

### "Stranded orders"
- **Definisjon:** Ordre med status `pending` i mer enn 5 minutter
- **Indikerer:** Woo-sync feilet eller henger
- **Handling:** Sjekk `woo_sync_log` for feilmeldinger

---

## Salg → Kanalkvalitet

### Conversion Rate per kanal
- **Beregning:** `paid_orders / unike_visitors_fra_kanal * 100`

### Cancellation Rate
- **Beregning:** `cancelled / (cancelled + completed) * 100`

### Quality Score (0–100)
- Sammensatt mål basert på conversion rate, cancellation rate, fraud-rate og refusjons-rate
- Eksakt formel: se `server/services/ads-service.ts`

### Revenue per kanal
- **Beregning:** `SUM(orderValue)` group by `utmSource`, paid only

---

## Analyse → Sporet konvertering

### Antall sporete konverteringer
- **Datakilde:** `conversions` (ikke `orders`!)
- **Forskjell fra "Salg":** Bare konverteringer som faktisk ble firet til Meta/Google
- **Hvorfor lavere enn salg:** Direct-ordre, fraud-blokkerte ordre, og ordre uten gclid/fbclid sendes ikke

### EMQ Score (Event Match Quality)
- **Datakilde:** `/api/admin/fb/emq` (henter fra Facebook)
- **Skala:** 0–10
- **Tolkning:** >7 er bra; <5 betyr svak match-kvalitet

---

## Analyse → Funnel

### Steg-tall
- **Datakilde:** `funnel_events` group by `step`
- **Periode:** Distinct visitorId i perioden
- **Dropoff:** Forskjellen mellom steg N og steg N+1

---

## Analyse → GA4-sammenligning

### Sessions / Active Users / Page Views
- **Datakilde:** `ga4_daily_cache` (importert via Google Analytics Data API)
- **Sammenligning:** Internt målte tall (`sessions`, `page_views`)

### Hvorfor avvik er forventet
- GA4 mister blokkerte cookie-besøk
- Internt mister vi cross-device før kunden oppgir telefon
- Ad-blockere blokkerer GA4 oftere enn første-parts pixel

---

## Markedsføring → Kampanjer

### Spend
- **Datakilde:** `ad_spend` group by `campaignId` eller `utm_campaign`

### ROAS
- **Beregning:** `attribuert_omsetning / spend`
- **Attribusjon:** Bestillingskilde (last-touch i sesjon) matchet på `utm_campaign`

### CPA
- **Beregning:** `spend / antall_salg_attribuert`

---

## Partner-portal

### Partner-omsetning
- **Datakilde:** `orders` der `status IN ('processing', 'completed')` AND `utmSource IN partner.utmSources`

### Partner-provisjon
- **Beregning:** `partner_omsetning * partner.commissionPercent / 100`

---

## Tabell — hvert ord, hver definisjon

| Tall i admin | Akkurat hva det er | Tabell + filter |
|---|---|---|
| "Omsetning" på Dashboard | Brutto omsetning fra paid ordre | `orders WHERE status IN ('processing','completed')`, SUM(orderValue) |
| "Konverteringer" på Dashboard | Antall paid ordre (skal hete "Salg") | Samme, COUNT |
| "Konverteringer" i Analyse | Firede CAPI-events | `conversions`, COUNT |
| "Bestillinger i dag" | Alle nye ordrer uavhengig av status | `orders WHERE DATE(createdAt) = today` |
| "Salg i dag" | Bare paid-ordre i dag | Som over + status-filter |
| "Forventet omsetning" | Inkluderer pending | `orders WHERE status IN ('pending','processing','completed')` |
| "Realisert omsetning" | Bare betalt | Standard paid-filter |
| "ROAS" | Omsetning / Spend | Begge per kampanje |
| "Conversion rate" | Salg / Visitors | Per kanal |
| "Snittsalg" / "AOV" | Omsetning / antall salg | |

---

## Konvensjoner som skal følges

1. **Hver gang et tall vises:** ha en "i"-tooltip som forklarer formelen
2. **Hver gang en periode brukes:** vis hvilken periode (og forrige) eksplisitt
3. **Hver gang attribusjon brukes:** angi modell (first-touch / last-touch)
4. **Hver gang status-filter brukes:** ikke skjul filteret — vis det som en chip
