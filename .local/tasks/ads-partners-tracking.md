# Ads Partners — Sporingsrapporter og Partnertilgang

## What & Why
Bygge en ny hovedseksjon «Ads Partners» i admin-panelet som samler alt rundt annonsepartnere, sporingsinnsikt og kampanjetilgang på ett sted. I dag er partnere og kampanjer spredt under Markedsføring, og sporingsdataen er begrenset. Partnere trenger full innsikt i trafikken de genererer — besøkende, unike brukere, events, konverteringer, skjemastart, sider besøkt, tid på side — og de må kunne se hvilken annonseveriant som genererer hva. Admin skal ha kontroll over hvilke kampanjer partneren har tilgang til, og om de kun kan lese eller også opprette nye annonser.

Systemet har allerede sessions, pageViews, visitorProfiles, conversions, impressionEvents, adCreativeVariants, adPerformanceSnapshots og partners-tabeller — dette skal gjenbrukes og utvides.

## Done looks like
- Ny hovedkategori «Ads Partners» i admin-sidemenyen med eget ikon
- Underseksjoner: Oversikt, Partnere, Sporingsrapporter, Sporings-URLer
- **Oversikt**: Dashboard med totaltall på tvers av alle partnere og kampanjer — besøkende, unike, konverteringer, inntekt, ROAS
- **Partnere**: Liste over partnere med mulighet for å opprette/redigere. Per partner kan man:
  - Velge hvilke kampanjer de får tilgang til
  - Sette tilgangsnivå per kampanje: «Kun lesetilgang» eller «Kan opprette annonser»
  - Se samlet ytelse for partneren
- **Sporingsrapporter**: Detaljert rapportside filtrert på partner, kampanje og/eller annonseveriant som viser:
  - Totale og unike besøkende (basert på visitorId/fingerprint)
  - Sidevisninger og gjennomsnittlig tid på side
  - Antall sider besøkt per sesjon
  - Events (scroll, CTA-klikk, exit intent)
  - Skjemastart (checkout_start fra conversions/sessions)
  - Konverteringer og konverteringsrate
  - Inntekt og ROAS per annonseveriant
  - Nedbrytning per annonseveriant (utm_content) slik at man ser ytelsen til individuelle ads
  - Tidsperiode-velger (siste 7, 30, 90 dager, egendefinert)
- **Sporings-URLer**: Verktøy for å generere og administrere sporingslenker:
  - Hver ny annonse i en kampanje får automatisk en unik sporings-URL med UTM-parametere (utm_source, utm_medium, utm_campaign, utm_content med unik variant-ID)
  - Valgfri visningspiksel-URL (1x1 transparent piksel) som partner kan plassere hos publisher for å spore visninger uten klikk
  - Kopier-til-utklippstavle for tracking-URL og piksel-kode
- **Partnertilgang utvidet**: Partner-portalen (eksisterende /partner) utvides med de nye rapportdataene — partnere ser kun data for kampanjer de har tilgang til, med full breakdown per annonseveriant
- Partnere med «kan opprette annonser»-tilgang kan lage nye ad-varianter innenfor tildelte kampanjer, og hver ny variant får automatisk sin unike sporings-URL

## Out of scope
- Server-side impression-tracking med tredjepartsintegrasjon (kun enkel piksel-endepunkt)
- Ekstern SSO/OAuth for partnere (beholder passord-innlogging)
- Automatisk budsjettfordeling mellom partnere
- Endring av den eksisterende Markedsføring-seksjonen (Ads Partners er en ny parallell seksjon)

## Tasks
1. **Ny admin-seksjon «Ads Partners»** — Legg til «ads-partners» som ny ActiveTab i admin index med underseksjoner: Oversikt, Partnere, Sporingsrapporter, Sporings-URLer. Flytt ikke eksisterende Partnere-fane, men lag en ny dedikert seksjon.

2. **Utvid partner-skjema med kampanjetilgang og tilgangsnivå** — Utvid partners-tabellen med et felt for tilgangsnivå per kampanje (JSON eller relasjonstabell med kampanje-ID og rolle: «read» / «write»). Oppdater admin-API og partner-opprettelse/redigering.

3. **Sporingsrapport-backend** — Bygg API-endepunkter som aggregerer data fra sessions, pageViews, visitorProfiles, conversions og adPerformanceSnapshots filtrert på UTM-kilde, kampanje og variant. Returner: unike besøkende, totale sidevisninger, snitt tid per side, sider per sesjon, skjemastart, konverteringer, konverteringsrate, inntekt, ROAS. Bryt ned per annonseveriant (utm_content).

4. **Sporingsrapport-UI** — Rapportside med filtre (partner, kampanje, variant, tidsperiode) og datakort/tabeller som viser alle KPIer. Nedbrytning per annonseveriant med sortering.

5. **Sporings-URL-generator og visningspiksel** — Verktøy for å generere UTM-sporingslenker for nye annonser. Automatisk tildeling av unik utm_content-ID. Enkel visningspiksel-endepunkt (GET /api/t/px/:variantId — returnerer 1x1 transparent GIF og logger til impressionEvents). Generer kopierbar HTML-snippet for pikselkode.

6. **Utvid partnerportal med nye data** — Utvid eksisterende partner-API (/api/partner/*) med de nye aggregerte rapportdataene. Respekter tilgangsnivå — partnere med «write»-tilgang kan opprette nye ad-varianter via portalen, med automatisk sporings-URL.

7. **Oversiktsdashboard for Ads Partners** — Hovedoversikt med KPI-kort på tvers av alle partnere og kampanjer, topp-partnere etter ytelse, og aktive kampanjer med status.

## Relevant files
- `client/src/pages/admin/index.tsx:80-143,366-430,492-575`
- `client/src/components/admin/PartnereTab.tsx`
- `client/src/components/admin/AdsManagerTab.tsx`
- `client/src/pages/portal/PortalApp.tsx:1-60`
- `shared/schema/marketing.ts:64-84,129-165,173-188,330-351`
- `shared/schema/core.ts:152-206`
- `shared/schema/orders.ts:292-349`
- `shared/schema/system.ts:755-774`
- `server/routes/partner.ts`
- `server/routes/portal.ts`
- `server/routes/tracking.ts`
- `server/routes/analytics.ts`
- `server/services/analytics-service.ts`
- `server/services/analytics-advanced-service.ts`
- `client/src/hooks/useAnalytics.ts`
- `client/src/hooks/useUtmCapture.ts`
- `client/src/lib/visitor.ts`
