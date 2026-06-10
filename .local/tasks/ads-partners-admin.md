# Ads Partners — Admin-seksjon

## What & Why
Bygge den nye «Ads Partners» hovedkategorien i admin-panelet med alle underseksjoner. Dette er kontrollsenteret der admin oppretter og administrerer partnere, setter opp kampanjehierarkier (kampanje → adset → ad), velger landingssider, genererer sporings-URLer, og ser rapporter og AI-analyse for alle partnere.

Nåværende Partnere-underseksjon under Markedsføring er en enkel tabell med partnerkontoer. Den flyttes og erstattes med en fullverdig seksjon.

### Admin-navigasjonsstruktur
Ny hovedkategori «Ads Partners» i sidebar, plassert mellom Markedsføring og Analyse:
- Ikon: Handshake eller Users (fra Lucide)
- Underseksjoner i SECTION_SUB_ITEMS:

1. **Oversikt** — KPI-dashboard på tvers av alle partnere: totale besøkende, konverteringer, inntekt, ROAS, topp 5 partnere etter inntekt, aktive kampanjer, ytelse per kampanjetype (native/display/content)

2. **Partnere & Kampanjer** — To-delt visning:
   - Venstre: Partnerliste med opprett/rediger/deaktiver. Per partner: sett kampanjetilgang med tilgangsnivå (read/write) per kampanje
   - Høyre: Kampanjehierarki-builder:
     - Kampanje: Navn, prismodell (CPM/CPC/CPA/flat), kostnad per enhet, budsjett, partner, landingssider
     - AdSet: Format (native/display/content), banner-størrelser (display), plasseringstyper (content)
     - Ad (variant): Kreativt innhold, valgt landingsside → automatisk sporings-URL vises

3. **URL Builder** — Samlet oversikt over alle genererte sporings-URLer og piksler:
   - Filtrert per kampanje/adset
   - Per variant: Tracking-URL med kopier-knapp, visningspiksel HTML-snippet med kopier-knapp
   - For display: per-størrelse URLs og piksler
   - For content: per-plasseringstype URLs
   - «Kopier alle for dette adsettet» bulk-funksjon

4. **Sporingsrapporter** — Filtrerte rapporter med:
   - Filterbar: partner, kampanje, adset, variant, tidsperiode (7/30/90/egendefinert)
   - KPI-kort: besøkende, konverteringer, inntekt, CTR, ROAS, konv.rate
   - Tabell: nedbrytning per variant med alle metrics
   - Landingsside-sammenligning (konv.rate, bounce, tid per LP)
   - Daglig trend-graf
   - Konverteringstrakt

5. **AI Analyse** — Live AI-scoringsrapport:
   - Velg partner/kampanje-scope
   - Scoring-tabell (0-100) med rangering per kampanje, adset, variant
   - Fargekodede anbefalinger (grønn: øk, gul: observer, rød: pause)
   - Landingsside-sammenligning fra AI
   - Type-sammenligning (native vs display vs content)
   - Handlingspunkter med konkrete forslag
   - «Oppdater analyse»-knapp som henter ferske data

### Designregler
- Admin flat design: Ingen rounded-xl/lg/2xl/full, ingen shadows. Stone-palett
- Ingen blå aksenter. Gull #D4AF37 for primær
- Dark #1C1C1C panel-stil
- KPI-kort er flate med border-stone-700/50

### Flytt Partnere fra Markedsføring
Fjern «Partnere» fra SECTION_SUB_ITEMS under Markedsføring. Legg til redirect/alias i subSectionMap slik at /admin/markedsforing/partnere → /admin/ads-partners/partnere.

## Done looks like
- «Ads Partners» hovedkategori i admin sidebar med ikon
- 5 underseksjoner: Oversikt, Partnere & Kampanjer, URL Builder, Sporingsrapporter, AI Analyse
- Kampanjehierarki-builder med drill-down kampanje → adset → variant
- Partner-admin med kampanjetilgang og read/write per kampanje
- URL Builder med kopier-knapper for alle URLer og piksler
- Sporingsrapporter med filtre, KPIer, tabeller, grafer og landingsside-sammenligning
- AI-analyse med scoring, rangering og handlingspunkter
- Partnere fjernet fra Markedsføring-seksjonen

## Out of scope
- Partner-portalen (dekkes av egen oppgave)
- Datamodell/backend (dekkes av oppgave 1 og 2)
- Endring av eksisterende Kampanjer/AdsManager under Markedsføring

## Tasks
1. **Navigasjon og seksjon-oppsett** — Legg til «Ads Partners» som ny hovedkategori i admin index med ikon og 5 underseksjoner. Opprett AdsPartnersSeksjon.tsx wrapper-komponent med sub-routing. Fjern Partnere fra Markedsføring SECTION_SUB_ITEMS, legg til redirect-alias.

2. **Oversikt-dashboard** — KPI-kort med totaler (besøkende, konverteringer, inntekt, ROAS), topp-partnere tabell, aktive kampanjer liste, ytelse per type (native/display/content).

3. **Partnere & Kampanjer** — Partner-administrasjon (opprett/rediger/tilgangsnivå) og kampanjehierarki-builder (kampanje→adset→ad med format-spesifikke felter og landingsside-valg). Automatisk sporings-URL-visning per variant.

4. **URL Builder** — Samlet visning av alle sporings-URLer og piksler filtrert per kampanje/adset. Kopier-knapper per variant, per størrelse, per plassering. Bulk-kopiering per adset.

5. **Sporingsrapporter** — Filter-UI, KPI-kort, variant-tabell, landingsside-sammenligning, daglig trend-graf, konverteringstrakt.

6. **AI Analyse** — AI-scoringsrapport med scope-velger, scoring-tabell, fargekodede anbefalinger, landingsside- og type-sammenligning, handlingspunkter.

## Relevant files
- `client/src/pages/admin/index.tsx:80-143,117-125,149-275,492-575`
- `client/src/components/admin/MarkedsforingSeksjon.tsx`
- `client/src/components/admin/PartnereTab.tsx`
- `client/src/components/admin/AdsManagerTab.tsx`
