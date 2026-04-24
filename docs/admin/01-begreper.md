# Begreper — sentral ordliste

Dette er master-ordlista. All annen dokumentasjon, alle UI-labels og all rapportering skal bruke disse definisjonene.

---

## Brukere og besøk

### Visitor (besøkende)
En unik teknisk fingeravtrykk-identitet (IP, nettleser, enhet, VPN-sjekk).
- **Tabell:** `visitor_profiles`
- **Nøkkel:** `visitorId` (lagres i `sessionStorage`)
- **UI-label:** "Besøkende"

### Session (besøk)
Én besøksøkt fra en visitor. Kan inneholde mange sidevisninger.
- **Tabell:** `sessions`
- **Trigger:** Første pageview etter periode med inaktivitet
- **UI-label:** "Besøk"

### PageView (sidevisning)
Én sidelasting.
- **Tabell:** `page_views`
- **UI-label:** "Sidevisning"

---

## Adferd og tracking

### Touchpoint (handling)
Hva enn brukeren gjør — klikk, scroll, form-input, mediavisning.
- **Tabell:** `touchpoints`
- **UI-label:** "Handling"

### Funnel-steg (FunnelStep)
Én av de 5–6 nøkkelstegene i kjøpsreisen:
1. `landing` — kom til siden
2. `product_view` — så et produkt
3. `checkout_start` — startet checkout
4. `phone_entered` — fylte inn telefon
5. `purchase` — fullførte kjøp
- **Tabell:** `funnel_events`
- **UI-label:** "Funnel-steg"

### Abandoned cart (forlatt handlekurv)
Bruker som ga fra seg telefon/e-post i checkout, men ikke fullførte.
- **Tabell:** `abandoned_carts`
- **UI-label:** "Forlatt handlekurv"

---

## Salg og ordre

### Bestilling (Order)
En *intensjon om kjøp* — bruker har klikket "Bestill" i checkout.
- **Tabell:** `orders`
- **Når:** Umiddelbart ved checkout-submit
- **UI-label:** "Bestilling"
- **Inkluderer alle statuser:** `pending`, `fraud_held`, `processing`, `completed`, `cancelled`, `failed`, `refunded`

### Salg (paid Order)
En bestilling som er **bekreftet betalt** av Woo (status `processing` eller `completed`).
- **Datakilde:** `orders WHERE status IN ('processing', 'completed')`
- **UI-label:** "Salg"
- **Brukes til:** All omsetningsrapportering

### Sporet konvertering (TrackedConversion)
Et event som **er firet til Meta CAPI eller Google Enhanced Conversions**.
- **Tabell:** `conversions`
- **Når:** Etter at delayed-conversion har verifisert at ordren er gyldig
- **UI-label:** "Sporet konvertering"
- **Subset av Salg** — kun det som faktisk er rapportert til ad-plattformene

### Konverteringskø (PendingConversion)
Mellomtilstand mellom bestilling og firet konvertering.
- **Tabell:** `pending_conversions`
- **Statuser:**
  - `pending` → "Venter på bekreftelse"
  - `fired` → "Sendt til Meta/Google"
  - `cancelled` → "Avlyst (ordre kansellert)"
  - `fraud_blocked` → "Blokkert (svindelmistanke)"
- **UI-label:** "Konverteringskø"

---

## Kunder og verdier

### Kunde (Customer)
Aggregert kjøperprofil. Identifiseres primært via telefon, sekundært via e-post.
- **Tabell:** `customers`
- **UI-label:** "Kunde"

### Abonnement (Subscription)
Recurring billing-relasjon (Woo Subscriptions).
- **Tabell:** `subscriptions`
- **UI-label:** "Abonnement"

### CLV (Customer Lifetime Value)
Forventet samlet omsetning fra én kunde over tid.
- **Felt:** `customers.clv`
- **UI-label:** "Kundeverdi (CLV)"

### RFM-segment
Recency / Frequency / Monetary — kundesegmentering basert på siste kjøp, kjøpsfrekvens og pengebruk.
- **Felt:** `customers.rfmSegment`
- **UI-label:** "RFM-segment"

---

## Omsetning — fire varianter

### Bruttoomsetning
Alt kunden betalte (inkl. frakt og mva).
- **Formel:** `SUM(orderValue)` for salg
- **UI-label:** "Bruttoomsetning"

### Nettoomsetning
Eks. mva.
- **Formel:** `SUM(orderValue) / 1.25`
- **UI-label:** "Nettoomsetning (eks. mva)"

### Produktomsetning
Bare produkter — uten frakt og mva.
- **Formel:** `SUM(orderValue - shipping - tax)`
- **UI-label:** "Produktomsetning"

### Realisert vs forventet
- **Realisert omsetning:** Bare salg (`processing`/`completed` — se `PAID_ORDER_STATUSES` i `shared/admin-labels.ts`)
- **Forventet omsetning:** Inkluderer `pending`-bestillinger

---

## Annonser og kampanjer

### Ad Spend (annonsekostnad)
Hva som er brukt på annonsering.
- **Tabell:** `ad_spend`
- **Kilde:** Importert fra Meta/Google eller manuelt registrert

### ROAS (Return on Ad Spend)
Omsetning ÷ annonsekostnad.
- **Formel:** `revenue / spend`
- **UI-label:** "ROAS"

### CPA (Cost per Acquisition)
Annonsekostnad per salg.
- **Formel:** `spend / sales_count`
- **UI-label:** "CPA"

### EMQ (Event Match Quality)
Facebook CAPI-kvalitetsmål — hvor godt et event ble matchet til en bruker.
- **Skala:** 0–10
- **UI-label:** "EMQ-score"

---

## Attribusjon

### First-touch (første kontakt)
Den aller første kilden kunden ble vunnet via. Lagres på kunden, endres aldri.
- **Felter:** `customers.firstUtmSource/Medium/Campaign`
- **UI-label:** "Første kontakt"

### Last-touch (siste kontakt)
Den siste kilden før kunden bestilte. Oppdateres ved hver ordre.
- **Felter:** `customers.lastUtmSource/Medium/Campaign`
- **UI-label:** "Siste kontakt"

### Bestillingskilde (Order source)
Last-touch innen den spesifikke sesjonen som førte til bestillingen.
- **Felter:** `orders.utmSource/Medium/Campaign`, `gclid`, `fbclid`
- **UI-label:** "Bestillingskilde"

---

## Trafikk-kategorier

| Internt navn | UI-label |
|---|---|
| `ai_search` | "AI-søk (ChatGPT m.fl.)" |
| `organic` | "Organisk søk" |
| `social` | "Sosiale medier (organisk)" |
| `paid` | "Betalt annonsering" |
| `direct` | "Direkte trafikk" |
| `referral` | "Henvisning" |

---

## Svindel og kvalitet

### Fraud Score
0–100 risikoscore beregnet av FraudEngine.
- **Felt:** `orders.fraudScore`
- **UI-label:** "Svindelscore"

### Channel Quality Score
0–100 sammensatt indikator for hvor "ekte" trafikken fra en kilde er.
- **UI-label:** "Kanalkvalitet"

### Cancellation Rate
Andel kanselleringer.
- **Formel:** `cancelled / (completed + cancelled)`
- **UI-label:** "Kanselleringsrate"

---

## Plattform-spesifikt

### CAPI (Conversions API)
Facebook/Meta sin server-til-server konverterings-API.
- **UI-label:** "Meta CAPI"

### Enhanced Conversions
Google Ads sin tilsvarende server-til-server konverterings-API.
- **UI-label:** "Google Enhanced Conversions"

### GCLID / FBCLID
Klikk-ID-er fra Google og Facebook annonser. Brukes for nøyaktig attribusjon.
- **UI-label:** "Annonse-klikk-ID"

---

## Sammendrag — det viktigste skillet

> **Bestilling** ≠ **Salg** ≠ **Sporet konvertering**

- En **bestilling** opprettes med en gang noen klikker "Bestill" — uavhengig av betaling
- Et **salg** er en bestilling som faktisk ble betalt
- En **sporet konvertering** er et salg som er rapportert til Meta/Google for optimalisering

Alle tre vises i admin, men aldri samme sted med samme label.

---

## Admin-seksjoner (navigasjon)

Admin er konsolidert til **6 hovedseksjoner**. Disse navnene skal brukes konsekvent i UI, dokumentasjon og samtaler:

### Dashboard
Forsiden med KPI-er og snarveier til de viktigste oppgavene.
- **UI-label:** "Dashboard"

### Salg
Alt som gjelder ordrer, kunder, attribusjon og svindel.
- **Undergrupper:** Oversikt, Ordreliste, Kunder, UTM & Attribusjon, Svindel
- **UI-label:** "Salg"

### Innhold
Alt redaksjonelt innhold pluss vurdering av innhold/produkter.
- **Undergrupper:** Artikler (Bibliotek, Kalender, SEO, Sider), Autopilot (Pipeline, Søkeord & Planer, Innstillinger & AI-minne, Resultater), Vurderinger (Autopilot Review, Anmeldelser)
- **UI-label:** "Innhold"

### Markedsføring
Kampanjer, kreativt arbeid, partnere/annonser og ytelsesanalyse av annonser.
- **Undergrupper:** Kampanjer, Kreativ, Partnere & Annonser, Ytelse
- **UI-label:** "Markedsføring"
- **Merk:** Tidligere selvstendige seksjoner *Kreativ Intelligens*, *Ads-Partners* og *Ytelsesanalyse* er nå undergrupper her.

### Innsikt
Trafikk, SEO/AI-synlighet, innholdsytelse og rapporter.
- **Undergrupper:** Trafikk (Trafikk, Besøkere, Sporing), Innhold & SEO (Innholdsytelse, SEO Rapport, LLM Rapport, AI-synlighet), Rapporter
- **UI-label:** "Innsikt"
- **Merk:** Erstatter den gamle seksjonen *Analyse*. *Anmeldelser* er flyttet til Innhold → Vurderinger.

### System
Drift, innstillinger, brukere/kommunikasjon og verktøy.
- **Undergrupper:** Drift & Innstillinger (Drift, Innstillinger), Brukere & Kommunikasjon (Portal, Kommunikasjonslogg, E-postmaler), Verktøy (URL Builder, Begreper)
- **UI-label:** "System"
- **Merk:** *URL Builder* finnes kun her — ikke under Markedsføring eller Kreativ Intelligens.
