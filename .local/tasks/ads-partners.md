# Ads Partners — Komplett partnerkampanje- og sporingssystem

## What & Why
Bygge en ny hovedseksjon «Ads Partners» i admin med alt rundt annonsepartnere: kampanjestyring, kreativ-building, landingssidetesting, automatisk sporings-URL-generator, visningspiksel, detaljerte rapporter, og live AI-analyse med scoring og anbefalinger. I tillegg: en helt ny, fullverdig partner-portal med sidebar-navigasjon, ads builder, URL-builder, rapporter og AI-analyse — inspirert av moderne SaaS-dashboard-design (Discover Hub, Innsikt Workspace, Deal Detail, Enrich Hub, Analytics Hub-stil) med Ditt Selskap-logo.

Nåværende system har en enkel PartnereTab under Markedsføring som kun administrerer partnerkontoer med UTM-kilder, en separat AdsManagerTab fokusert på Meta/Facebook-kampanjer, og en minimalistisk partnerportal med bare KPI-kort og tabeller. Det nye systemet er en dedikert hovedseksjon fordi: (1) partner-kampanjer er fundamentalt annerledes enn egne ads, (2) partnere trenger eget arbeidsrom med kampanjeoppsett og rapporter, (3) Markedsføring-seksjonen er allerede overbelastet med 7 underseksjoner.

### Kampanjehierarki: Kampanje → AdSet → Ad

**Kampanje** har:
- Prismodell/type: CPM (visninger), CPC (klikk), CPA (konvertering), flat fee
- Tilknyttet partner (hvem eier/kjører denne)
- Budsjett og tidsperiode
- Mål-landingsside(r) — med mulighet for å teste flere landingssider

**AdSet** definerer annonseformat og inneholder varianter:
- **Native**: Bilde + overskrift + ev. beskrivelse + CTA. Content feed / anbefalingswidget-stil
- **Display**: Bannere. Ett adset kan ha flere størrelser (300x250, 728x90, 160x600, 320x50 osv). Hvert banner har sin kreativ og sin sporings-URL + visningspiksel
- **Content**: Sponset innhold/artikkel hos publisher. Spores per plasseringstype — tekstlink, boks/widget, inline CTA, sidebar-boks. Hvert plasseringspunkt får unik tracking-URL

**Ad (variant)**: Selve annonsen med kreativt innhold, valgt landingsside, og automatisk generert sporings-URL + visningspiksel

### Sporingsmetode per type

**Alle typer:**
- Automatisk UTM-URL per ad-variant: `https://betakaroten.plus/lp/[landingsside]?utm_source=[partner]&utm_medium=[type]&utm_campaign=[kampanje]&utm_content=[variant-id]&ad_format=[native|display|content]`
- Backup click-redirect via `/api/t/c/[click-id]` for Safari UTM-stripping — redirect logger UTMs server-side før videresending
- UTMs fanges umiddelbart ved landing av eksisterende useUtmCapture-hook og lagres i session

**Native ads tillegg:**
- Visningspiksel (1x1 GIF) per variant for impressions

**Display ads tillegg:**
- Visningspiksel per banner-størrelse med `&ad_size=300x250` parameter
- Impression-deduplisering via unik impression-ID

**Content ads tillegg:**
- Unik UTM per plasseringstype: `&placement=textlink|box|inline_cta|widget|sidebar`
- Visningspiksel i artikkelen for leser-telling vs klikk

### Landingsside-testing
Hver kampanje kan ha flere landingssider som testes mot hverandre:
- Admin/partner definerer et sett med landingssider per kampanje (f.eks. `/`, `/fordeler`, `/lp/sol`, `/lp/hud`)
- Ulike ad-varianter kan peke til ulike landingssider for å teste hvilken kombinasjon som konverterer best
- URL-builderen viser automatisk riktig landingsside-URL per variant
- Rapportene viser ytelse per landingsside: konverteringsrate, bounce rate, tid på side, scroll-dybde
- AI-analysen sammenligner og anbefaler beste kombinasjoner av ad-variant + landingsside

### Live AI-analyserapport
Et dedikert analysepanel som bruker OpenAI til å:
- **Score** hver kampanje, adset og ad-variant (0-100) basert på tilgjengelige data:
  - Med kostnad: ROAS, CPA, verdi per besøk, kostnad per konvertering
  - Uten kostnad: konverteringsrate, CTR, engasjement (tid, scroll, sider per sesjon), bounce rate
- **Rangere** — sortert liste med tydelig «best value for money» merking
- **Anbefale** klart med handlingspunkter: "Pause variant C (lav CTR, 0.2%), øk budsjett for variant A (best ROAS: 4.2x)"
- **Sammenligne** landingssider: "Landingsside /lp/sol gir 23% bedre konvertering enn /lp/hud for native-formatet"
- **Sammenligne** annonsetyper: "Native gir bedre CTR (0.38%) enn display (0.11%) for denne kampanjen"
- **Oppdateres live** — henter fersk data og gir oppdaterte anbefalinger ved hvert besøk
- Vises som en AI-rapport med klare, prioriterte handlingspunkter — ingen vag analyse, bare konkrete råd

### Auto URL Tracking Builder
Per adset genereres automatisk alle sporings-URLer:
- Admin/partner velger kampanje → adset → ser alle ads med ferdigbygde URLer
- Kopier-knapp for tracking-URL (ett klikk)
- Kopier-knapp for visningspiksel HTML-snippet (ett klikk)
- For display: én URL + piksel per bannerstørrelse — alle listevisning med kopier-knapp
- For content: én URL per plasseringstype — alle listevisning med kopier-knapp
- Alt copy-paste-klart, ingen manuell UTM-bygging nødvendig

### Partner-portal — helt ny design
Nåværende portal er en enkel side med top-header og KPI-kort. Ny portal blir en fullverdig SaaS-applikasjon med sidebar-navigasjon, inspirert av de 5 canvas-designene (Discover Hub, Innsikt Workspace, Deal Detail, Enrich Hub, Analytics Hub):

**Design-språk:**
- Mørk bakgrunn (#1a1a1a / #0C0C0C) med kort i #242424
- Gull-aksenter (#D4AF37) for primærhandlinger og KPIer
- Ditt Selskap-logo i sidebar-header (fra attached_assets/image_1775993868860.png)
- Sidebar-navigasjon med ikoner og labels (ikke bare top-header som nå)
- Card-baserte layouts med rike datavisualiseringer
- Drill-down fra oversikt til detalj (kampanje → adset → variant)
- Ingen rounded-xl/2xl — kun rounded/rounded-lg, flat design

**Portal-seksjoner (sidebar-navigasjon):**
1. **Oversikt** — KPI-dashboard med besøkende, konverteringer, inntekt, konv.rate. Trendgraf. Topp-kampanjer. Konverteringstrakt. (Likt Discover Hub / Analytics Hub-stil)
2. **Kampanjer** — Liste over tildelte kampanjer med status, type, ytelse. Drill-down til kampanjedetalj med adsets og variants. (Likt Deal Detail-stil med hierarkisk visning)
3. **Ads Builder** (kun for write-partnere) — Opprett nye ad-varianter innenfor tildelte kampanjer/adsets:
   - Native: Last opp bilde, skriv overskrift, beskrivelse, CTA → får automatisk sporings-URL + piksel
   - Display: Last opp banner per størrelse → får URL + piksel per størrelse
   - Content: Definer plasseringstype → får tracking-URL per plassering
4. **URL Builder** — Samlet oversikt over alle sporings-URLer og piksler per kampanje/adset/variant. Copy-paste-klart. (Likt Enrich Hub-stil med data-enrichment-tilnærming)
5. **Rapporter** — Detaljerte sporingsrapporter filtrert på kampanje/adset/variant/tidsperiode. Nedbrytning per variant, per landingsside. Engasjement-metrics. (Likt Innsikt Workspace-stil)
6. **AI Analyse** — Live AI-scoringrapport begrenset til egne kampanjer. Scoring, rangering, anbefalinger med handlingspunkter.

**Tilgangsstyring:**
- Read-partnere ser: Oversikt, Kampanjer (read-only), URL Builder, Rapporter, AI Analyse
- Write-partnere ser alt inkl. Ads Builder
- Data er alltid begrenset til tildelte kampanjer

### Admin-navigasjonsstruktur
Ny hovedkategori «Ads Partners» i sidebar (mellom Markedsføring og Analyse), med underseksjoner:
- **Oversikt**: KPI-dashboard på tvers av partnere — besøkende, konverteringer, inntekt, ROAS, topp-partnere, aktive kampanjer
- **Partnere & Kampanjer**: Administrer partnere (opprett/rediger/tilgangsnivå) og opprett kampanjeoppsett for dem. Hierarkisk visning kampanje → adsets → ads. Ads builder her også for admin. Velg landingssider per kampanje. Tilgangsnivå per kampanje (read/write)
- **URL Builder**: Samlet oversikt over alle genererte sporings-URLer og piksler. Kopier alt for en hel kampanje/adset
- **Sporingsrapporter**: Filtrert på partner/kampanje/adset/variant/tidsperiode med alle KPIer, nedbrytning per variant, landingsside-sammenligning
- **AI Analyse**: Live AI-scoringrapport med anbefalinger per kampanje, adset, variant. Landingsside-sammenligning. Handlingspunkter. Typevurdering (native vs display vs content)

Eksisterende Partnere-underseksjon under Markedsføring fjernes (flyttes hit). Eksisterende KampanjerTab/AdsManagerTab under Markedsføring beholdes for egne Meta/Google-kampanjer.

## Done looks like
- Ny «Ads Partners» hovedkategori i admin med eget ikon
- Kampanjehierarki kampanje→adset→ad med støtte for native/display/content-formater
- Per-adset auto URL tracking builder med copy-paste for alle URLer og piksler
- Visningspiksel-endepunkt med deduplisering og publisher-logging
- Backup click-redirect for Safari UTM-stripping
- Landingsside-testing med ytelsesdata per landingsside per variant
- Live AI-analyserapport som scorer kampanjer/adsets/ads og gir klare anbefalinger med handlingspunkter
- Detaljerte sporingsrapporter med alle KPIer og nedbrytning per variant/landingsside
- Helt ny partner-portal med sidebar-nav, 6 seksjoner, Ditt Selskap-logo, ads builder, URL builder, rapporter og AI-analyse
- Tilgangsstyring: read/write per partner per kampanje
- Eksisterende Partnere-tab under Markedsføring erstattet av ny seksjon

## Out of scope
- Tredjepartsintegrasjon for impression-verifisering (Moat/IAS/DoubleVerify)
- Ekstern SSO/OAuth for partnere
- Automatisk budsjettfordeling / programmatic buying
- Endring av eksisterende Meta/Google-kampanjestyring under Markedsføring
- Real-time bidding (RTB)

## Tasks
1. **Datamodell: AdSets, kampanjetype, landingssider, partnertilgang** — Ny adsets-tabell (format: native/display/content, banner-størrelser for display, plasseringstyper for content). Ny landing_pages-tabell koblet til kampanje for LP-testing. Utvid kampanjer med prismodell (CPM/CPC/CPA/flat), partner-tilknytning, og landingsside-sett. Utvid partners med tilgangsnivå per kampanje (read/write) via campaign_access JSONB. Utvid ad_creative_variants med adset-referanse, format-metadata, og landingsside-referanse.

2. **Sporings-URL og visningspiksel-system** — Auto URL-builder logikk som genererer UTM-sporingslenker per ad-variant basert på kampanje/adset/format/landingsside-kontekst. Click-redirect-endepunkt (/api/t/c/:clickId) for Safari-sikker sporing. Visningspiksel-endepunkt (/api/t/px/:variantId) med impression-deduplisering, størrelses-parameter for display, plasseringslogging, og 1x1 transparent GIF-respons.

3. **Sporingsrapport-backend og AI-analyse** — API-endepunkter som aggregerer sessions/pageViews/touchpoints/conversions/impressionEvents filtrert på partner/kampanje/adset/variant/landingsside/tidsperiode. Alle KPIer inkl visninger, CTR, unike besøkende, engasjement, landingsside-ytelse. AI-analyse-endepunkt som bruker OpenAI til å score (0-100) og rangere kampanjer/adsets/variants, sammenligne landingssider og annonsetyper, og generere prioriterte handlingspunkter — scorer basert på ROAS/CPA hvis kostnad finnes, ellers konvertering/engasjement.

4. **Admin-seksjon «Ads Partners» frontend** — Ny hovedkategori i admin med underseksjoner (Oversikt, Partnere & Kampanjer, URL Builder, Sporingsrapporter, AI Analyse). Kampanjestyring med hierarkisk UI (kampanje→adset→ad) og ads builder. Partner-admin med kampanjetilgang og tilgangsnivå. URL Builder med kopier-knapper per variant/størrelse/plassering. Sporingsrapport-UI med filtre/KPIer/tabeller/grafer og landingsside-sammenligning. AI-analyserapport med live scoring, rangering og handlingspunkter. Flytt partnere fra Markedsføring hit.

5. **Partner-portal: Ny fullverdig SaaS-portal** — Helt ny PartnerDashboard med sidebar-navigasjon og 6 seksjoner (Oversikt, Kampanjer, Ads Builder, URL Builder, Rapporter, AI Analyse). Ditt Selskap-logo i sidebar. Mørk design med gull-aksenter (#D4AF37). Drill-down fra kampanje til adset til variant. Ads builder for write-partnere (native/display/content med auto URL + piksel). URL Builder med copy-paste. Rapporter med nedbrytning per variant/landingsside. AI-analyse begrenset til egne kampanjer. Tilgangsstyring basert på read/write per kampanje. Inspirert av Discover Hub / Innsikt Workspace / Deal Detail / Enrich Hub / Analytics Hub design-språk.

## Relevant files
- `client/src/pages/admin/index.tsx:80-143,492-575,675-757`
- `client/src/components/admin/MarkedsforingSeksjon.tsx`
- `client/src/components/admin/PartnereTab.tsx`
- `client/src/components/admin/AdsManagerTab.tsx`
- `client/src/components/admin/ABTestingTab.tsx`
- `client/src/pages/PartnerDashboard.tsx`
- `shared/schema/marketing.ts:64-84,129-165,173-188,330-351`
- `shared/schema/core.ts:152-206`
- `shared/schema/orders.ts:292-349`
- `shared/schema/system.ts:755-774`
- `server/routes/partner.ts`
- `server/routes/tracking.ts`
- `server/routes/analytics.ts`
- `server/services/analytics-service.ts`
- `client/src/hooks/useUtmCapture.ts`
- `client/src/hooks/useABTest.ts`
- `client/src/lib/visitor.ts`
- `attached_assets/image_1775993868860.png` — Ditt Selskap logo for partner portal
