# Ads Partners — Partner-portal (Ditt Selskap Ads Portal)

## What & Why
Bygge en helt ny partner-portal som erstatter den nåværende enkle PartnerDashboard. Den nye portalen er et eget produkt — «Ditt Selskap Ads Portal» — med eget design, sidebar-navigasjon, og Ditt Selskap-branding. Partnere logger inn og ser kun sine egne kampanjer med full rapportinnsikt, ads builder, URL-builder og AI-analyse.

Nåværende portal er en minimal side med top-header, 8 KPI-kort, en trendgraf, en trakt, og to tabeller. Den nye portalen er en fullverdig SaaS-applikasjon inspirert av moderne dashboard-design (Discover Hub, Innsikt Workspace, Deal Detail, Enrich Hub, Analytics Hub-stil).

### Design-språk
- Mørk bakgrunn: #0C0C0C (body) / #1a1a1a (content area) / #242424 (cards/sidebar)
- Gull-aksenter: #D4AF37 for primærhandlinger, aktive nav-elementer, KPIer
- Sekundære farger: emerald for konverteringer, amber for warnings
- Ditt Selskap-logo i sidebar-header (fra attached_assets/image_1775993868860.png — kopier til public/images/)
- Sidebar-navigasjon med ikoner og labels — kollapserbar på mobil
- Card-baserte layouts med border-stone-700/50, rounded-lg (IKKE rounded-xl/2xl/full)
- Flat design, ingen shadows
- Font: System sans-serif (som resten av appen)
- Drill-down-mønster: Klikk på kampanje → se adsets → klikk på adset → se varianter

### Portal-seksjoner (sidebar-navigasjon)

1. **Oversikt** — KPI-dashboard:
   - KPI-kort: Besøkende, unike besøkende, sidevisninger, konverteringer, konv.rate, inntekt, CTR, ROAS (hvis kostnad)
   - Daglig trend-graf (besøk + konverteringer)
   - Konverteringstrakt (landing → produktvisning → checkout → kjøp)
   - Topp kampanjer-tabell (sortert på inntekt)
   - Periode-velger: 7/30/90 dager, egendefinert
   - Inspirert av Analytics Hub-stil

2. **Kampanjer** — Kampanjeoversikt:
   - Liste over tildelte kampanjer med status-badge, type (CPM/CPC/CPA/flat), format-type, ytelse-sammendrag
   - Klikk → kampanjedetalj med adsets-liste
   - Klikk adset → variant-liste med ytelse per variant
   - Per variant: sporings-URL, visninger, klikk, CTR, konverteringer, inntekt
   - Landingsside-info per variant
   - Inspirert av Deal Detail-stil med hierarkisk drill-down

3. **Ads Builder** (kun for write-partnere) — Opprett nye annonser:
   - Velg kampanje → velg adset → opprett ny variant
   - Native: Last opp bilde, skriv overskrift, beskrivelse, CTA, velg landingsside → automatisk sporings-URL + piksel genereres
   - Display: Last opp banner per størrelse, velg landingsside → URL + piksel per størrelse
   - Content: Velg plasseringstype, skriv beskrivelse → tracking-URL per plassering
   - Forhåndsvisning av annonsen
   - Inspirert av Enrich Hub-stil med steg-for-steg tilnærming

4. **URL Builder** — Alle sporings-URLer samlet:
   - Filtrert per kampanje/adset
   - Per variant: tracking-URL + kopier-knapp, piksel HTML-snippet + kopier-knapp
   - For display: per-størrelse URLer og piksler
   - For content: per-plassering URLer
   - Visuelt tydelig med monospace-font for URLer
   - Inspirert av Enrich Hub data-enrichment-tilnærming

5. **Rapporter** — Detaljerte sporingsrapporter:
   - Filter: kampanje, adset, variant, tidsperiode
   - KPI-kort med alle metrics
   - Variant-tabell med nedbrytning
   - Landingsside-sammenligning
   - Daglig trend
   - Konverteringstrakt
   - Inspirert av Innsikt Workspace-stil

6. **AI Analyse** — Live AI-scoringsrapport:
   - Scope begrenset til egne kampanjer
   - Scoring-tabell (0-100) per kampanje, adset, variant
   - Rangering fra best til dårligst
   - Fargekodede anbefalinger (grønn/gul/rød)
   - Landingsside-anbefalinger
   - Type-sammenligning
   - Handlingspunkter
   - «Oppdater»-knapp

### Tilgangsstyring
- Read-partnere ser: Oversikt, Kampanjer (read-only), URL Builder, Rapporter, AI Analyse
- Write-partnere ser alt inkl. Ads Builder
- Sidebar viser/skjuler «Ads Builder» basert på tilgangsnivå
- All data er begrenset til partnerens tildelte kampanjer via campaignAccess

### Login-side
- Beholde mørk design med Ditt Selskap-logo i stedet for BarChart3-ikon
- «Ditt Selskap Ads Portal» som tittel
- Ellers samme login-flow som nå

## Done looks like
- Ny fullverdig partner-portal med sidebar-navigasjon og Ditt Selskap-logo
- 6 seksjoner: Oversikt, Kampanjer, Ads Builder, URL Builder, Rapporter, AI Analyse
- Drill-down fra kampanje → adset → variant
- Ads builder for write-partnere med auto-generert sporings-URL og piksel
- URL Builder med copy-paste for alle URLer og piksler
- Rapporter med filtre, KPIer, variant-nedbrytning og landingsside-sammenligning
- AI-analyse med scoring, rangering og handlingspunkter
- Tilgangsstyring basert på read/write per kampanje
- Ditt Selskap-branding (logo, «Ditt Selskap Ads Portal» tittel)
- Responsivt design (sidebar kollapserbar på mobil)

## Out of scope
- Admin-seksjon (dekkes av egen oppgave)
- Backend/datamodell (dekkes av oppgave 1 og 2)
- Endring av eksisterende admin-portal

## Tasks
1. **Layout og navigasjon** — Ny sidebar-basert layout med Ditt Selskap-logo, 6 nav-elementer med ikoner, kollapserbar på mobil. Login-side med Ditt Selskap-branding. Route-basert seksjonsveksling.

2. **Oversikt-seksjon** — KPI-kort, daglig trend-graf, konverteringstrakt, topp-kampanjer, periode-velger.

3. **Kampanjer-seksjon** — Kampanjeliste med drill-down til adset-detalj og variant-detalj. Per-variant ytelsesdata og sporings-URL.

4. **Ads Builder** — Steg-for-steg opprettelse av nye ad-varianter (native/display/content) med auto-generert sporings-URL og piksel. Kun synlig for write-partnere.

5. **URL Builder** — Samlet oversikt over alle sporings-URLer og piksler med kopier-knapper. Filtrering per kampanje/adset.

6. **Rapporter og AI Analyse** — Sporingsrapporter med filtre og nedbrytning. AI-analyse med scoring og anbefalinger begrenset til egne kampanjer.

## Relevant files
- `client/src/pages/PartnerDashboard.tsx`
- `server/routes/partner.ts`
- `attached_assets/image_1775993868860.png`
