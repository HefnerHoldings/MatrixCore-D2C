# Ads Partners — Datamodell og Sporingsinfrastruktur

## What & Why
Etablere datamodellen og sporingsinfrastrukturen for hele Ads Partners-systemet. Dette er fundamentet som alle andre oppgaver bygger på — uten riktig datamodell kan verken admin-seksjon, partnerportal, rapporter eller AI-analyse fungere.

Nåværende system har kampanjer → kreative → varianter (2 nivåer), men mangler AdSet-nivået som definerer annonseformat (native/display/content). Partners-tabellen har bare enkel UTM-source-tilknytning uten kampanjenivå-tilgang eller read/write-rettigheter.

### Nye tabeller

**ad_sets** — mellom kampanjer og varianter:
- id, campaignId (ref ad_campaigns), name, format (native/display/content)
- For display: bannerSizes array (["300x250", "728x90", "160x600", "320x50"])
- For content: placementTypes array (["textlink", "box", "inline_cta", "widget", "sidebar"])
- status, targeting (JSONB), budget (valgfritt sub-budsjett)

**campaign_landing_pages** — for landingsside-testing:
- id, campaignId (ref ad_campaigns), url (f.eks. "/", "/fordeler", "/lp/sol"), label, isDefault
- Brukes til å knytte ad-varianter til ulike landingssider

### Utvidelser av eksisterende tabeller

**ad_campaigns** utvides med:
- pricingModel: enum (cpm/cpc/cpa/flat)
- partnerId: referanse til partners-tabellen (hvilken partner eier kampanjen)
- costPerUnit: integer (kostnad per enhet i øre — CPM: per 1000 visninger, CPC: per klikk, CPA: per konvertering)

**partners** utvides med:
- campaignAccess: JSONB — array av { campaignId, accessLevel: "read" | "write" }
- Erstatter nåværende enkel campaignIds-array

**ad_creative_variants** utvides med:
- adSetId: referanse til ad_sets
- landingPageId: referanse til campaign_landing_pages (hvilken landingsside denne varianten peker til)
- adFormat: text (native/display/content — denormalisert fra adset for raskere oppslag)
- bannerSize: text (for display-varianter, f.eks. "300x250")
- placementType: text (for content-varianter, f.eks. "textlink")

**impression_events** utvides med:
- adSetId, bannerSize, placementType, publisherDomain
- impressionId: unik ID for deduplisering

### Sporings-URL og visningspiksel-system

**Auto URL-builder logikk:**
- Genererer UTM-sporingslenker per ad-variant basert på kampanje/adset/format/landingsside
- Format: `https://betakaroten.plus[landingsside]?utm_source=[partner-slug]&utm_medium=[format]&utm_campaign=[kampanje-slug]&utm_content=[variant-id]&ad_format=[native|display|content]`
- For display: `&ad_size=[størrelse]`
- For content: `&placement=[type]`

**Click-redirect-endepunkt** (`/api/t/c/:clickId`):
- Logger UTM-parametere server-side
- Redirecter til landingssiden med UTMs intakt
- Safari-sikker backup: selv om Safari stripper UTMs, er de allerede logget

**Visningspiksel-endepunkt** (`/api/t/px/:variantId`):
- Returnerer 1x1 transparent GIF
- Logger: variantId, campaignId, adSetId, IP, user-agent, referer (publisher-domene), banner-størrelse, plasseringstype
- Deduplisering: sjekker impressionId-parameter — ignorerer duplikater innen 1 time
- Query-params: `?iid=[impressionId]&size=[bannerSize]&placement=[placementType]`

### Viktige regler
- Behold eksisterende ID-typer (UUID varchar). Ikke endre primary key-typer
- Bruk `npm run db:push --force` for schema-synk
- Logger-signaturen er `logger.warn/info/error(tag, message, context?)` — tre separate argumenter
- Alle monetære verdier i hele kroner (NOK), ikke dele på 100

## Done looks like
- Ny ad_sets-tabell med format-type, banner-størrelser og plasseringstyper
- Ny campaign_landing_pages-tabell for LP-testing
- Utvidet ad_campaigns med prismodell og partner-tilknytning
- Utvidet partners med kampanje-tilgangsnivå (read/write per kampanje)
- Utvidet ad_creative_variants med adset-referanse, landingsside og format-metadata
- Utvidet impression_events med deduplisering og format-data
- Sporings-URL-generator funksjon som bygger korrekte UTM-URLer per variant
- Visningspiksel-endepunkt (/api/t/px/:variantId) med 1x1 GIF, deduplisering og logging
- Click-redirect-endepunkt (/api/t/c/:clickId) for Safari-sikker sporing
- Alle API-ruter for CRUD på adsets, landing pages, og utvidede kampanjer/varianter

## Out of scope
- Frontend/UI (dekkes av egne oppgaver)
- AI-analyse (dekkes av egen oppgave)
- Aggregerte rapportendepunkter (dekkes av egen oppgave)

## Tasks
1. **Datamodell** — Opprett ad_sets og campaign_landing_pages tabeller. Utvid ad_campaigns, partners, ad_creative_variants og impression_events med nye felter. Kjør db:push.

2. **CRUD API-ruter** — Endepunkter for å opprette/lese/oppdatere/slette adsets og landing pages. Utvide eksisterende kampanje- og variant-endepunkter med nye felter. Partner-tilgangs-CRUD (sett read/write per kampanje).

3. **Sporings-URL-generator** — Server-side funksjon som bygger UTM-sporingslenke for en gitt variant, inkl. landingsside, format-spesifikke parametere. Eksponeres som API-endepunkt og brukes av URL Builder UI.

4. **Visningspiksel-endepunkt** — GET /api/t/px/:variantId som returnerer 1x1 transparent GIF, logger impression med alle metadata, og dedupliserer basert på impressionId innen 1 time.

5. **Click-redirect-endepunkt** — GET /api/t/c/:clickId som logger klikk og UTM-data server-side, deretter redirecter til riktig landingsside med UTMs.

## Relevant files
- `shared/schema/marketing.ts:64-84,129-165,173-188,330-351`
- `shared/schema/system.ts:755-774`
- `server/routes/tracking.ts`
- `server/routes/partner.ts`
- `server/storage.ts`
- `client/src/hooks/useUtmCapture.ts`
