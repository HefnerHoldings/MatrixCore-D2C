# Komplett SEO-verktøy og søkeordssporing i admin

## What & Why

Basert på grundig analyse av Google Search Central-dokumentasjonen (developers.google.com/search/docs) og gjennomgang av hva vi allerede har, er dette en oppgave som lukker de viktigste gapene mellom det Google anbefaler og det admin-panelet tilbyr i dag. Hovedfokusene er:

1. **Søkeordssporing med land-filter (Norge)** — En dedikert søkeordsliste som automatisk samler inn søkeord fra alle publiserte artikler og fra GSC-trafikkdata, og sjekker posisjon topp-100 i Norge.

2. **Manglende strukturert data** — `/erfaringer`-siden mangler `AggregateRating`/`Review`-schema. Artikler mangler konsekvent `datePublished`. Breadcrumbs brukes i JSON-LD men kun på artikler.

3. **Sitemap-korrigeringer** — Google ignorerer `<priority>` og `<changefreq>` (dokumentert i offisielle docs), og `<image:caption>` og `<image:title>` er deprecatert. Disse bør fjernes for å overholde spesifikasjonen.

4. **Core Web Vitals-overvåking** — Admin har ingen visning av LCP/INP/CLS-data. CrUX API kan brukes for å hente feltdata.

5. **Intern lenke-analyse i admin** — `internal-linker.ts` finnes men er ikke eksponert i admin-UI med en oversikt over lenkestruktur og forbedringsforslag.

### Hva vi allerede har (og IKKE skal røre)
- SEOAuditTab med 25+ sjekker og auto-fix
- GSC OAuth2-integrasjon og dashboard (Task #13)
- IndexNow push-integrasjon
- Sanntids SEO-scorer i artikkelstudio (seo-scorer.ts)
- SEOHead-komponent med canonical, OG, hreflang
- Article JSON-LD med BreadcrumbList, FAQPage, HowTo
- Product JSON-LD på /, /teknologi, /virkestoffer
- Kannibaliseringsanalyse (cannibalization-analyzer.ts)
- Intern lenke-forslag (internal-linker.ts)
- Bildepipeline med motifrotasjon (Task #14)
- Komplett sitemap-system med 6 underkart (Task #13)

## Done looks like

### A) Søkeordssporing
- Ny admin-seksjon "Søkeordssporing" under SEO-fanen
- Automatisk innsamling av søkeord fra:
  - Alle publiserte artiklers `searchPhrase` og `keywords`-felt
  - GSC-trafikkdata (søkeord som allerede gir trafikk)
  - Manuelt tillagte søkeord via admin
- For hvert søkeord vises: siste posisjon (Norge), forrige posisjon, endring (opp/ned/uendret), klikk, visninger, CTR
- Land-filter satt til Norge (NOR) som standard
- Historisk posisjonsgraf per søkeord (siste 30 dager)
- Fargekoding: grønn (pos 1-10), gul (11-20), oransje (21-50), rød (51-100), grå (>100)
- Mulighet for å legge til/fjerne søkeord manuelt
- Kobling mellom søkeord og artikkel som ranker for det

### B) Strukturert data-forbedringer
- `/erfaringer`: Legg til `AggregateRating`-schema basert på faktiske anmeldelser
- Artikler: Sørg for at `datePublished` alltid er med i Article-schema
- Fjern FAQPage-schema fra artikler som ikke er helse/myndighets-sider (Google begrenser dette til autoritative kilder fra 2025)

### C) Sitemap-korrigeringer (Google-spec compliance)
- Fjern `<changefreq>` og `<priority>` fra alle sitemap-filer (Google ignorerer dem offisielt)
- Fjern deprecaterte `<image:caption>` og `<image:title>` fra bilde-sitemap — beholde bare `<image:loc>`
- Verifiser at alle `<lastmod>`-verdier er nøyaktige (ikke fiktive datoer)

### D) Core Web Vitals-panel
- Ny seksjon i SEO-fanen som viser LCP, INP, CLS-verdier
- Hent data via CrUX API (Chrome UX Report) for betakaroten.plus
- Visuelt: grønn/gul/rød indikator per metrikk med Google's terskelverdi
- Oppdateres daglig eller ved manuell refresh

### E) Intern lenke-oversikt
- Admin-seksjon som viser: antall interne lenker per artikkel, artikler uten interne lenker, artikler med færrest innkommende lenker
- "Foreslå lenker"-knapp per artikkel som bruker eksisterende `internal-linker.ts`
- Oversikt over orphan pages (sider uten innkommende interne lenker)

## Out of scope

- Endringer i GSC OAuth-flyt eller IndexNow (fungerer allerede)
- Endringer i bildepipelinen (nettopp oppgradert i Task #14)
- Endringer i seo-scorer.ts (fungerer allerede i artikkelstudio)
- Kannibaliseringsanalyse-UI (kan være egen oppgave)
- Tredjeparts rank-tracker-integrasjoner
- Link building / outreach-verktøy

## Tasks

### 1. Søkeordssporing — backend og datamodell
- Utvid `keywordRankings`-tabellen (eller lag ny `trackedKeywords`-tabell) med felt for: manuelt tillagt, land-filter, aktiv/inaktiv, tilknyttet artikkel-ID
- API-endepunkt: `GET /api/admin/keywords/tracked` — henter alle sporede søkeord med siste posisjon
- API-endepunkt: `POST /api/admin/keywords/tracked` — legg til søkeord manuelt
- API-endepunkt: `DELETE /api/admin/keywords/tracked/:id` — fjern søkeord
- API-endepunkt: `POST /api/admin/keywords/sync` — samle inn søkeord fra alle publiserte artikler + GSC og oppdater posisjoner
- GSC-kallet filtreres på `country=NOR` for å få Norge-spesifikke data
- Scheduler-jobb som kjører daglig: samler nye søkeord fra publiserte artikler, henter posisjonsdata fra GSC (siste 28 dager, filtrert Norge)

### 2. Søkeordssporing — admin-UI
- Ny komponent `KeywordTracker.tsx` integrert i SEO-fanen
- Tabell med alle sporede søkeord: søkeord, posisjon, endring, klikk, visninger, CTR, tilknyttet artikkel
- Fargekoding per posisjon (grønn/gul/oransje/rød/grå)
- Søk og filter-funksjon
- "Legg til søkeord"-felt med autocomplete fra artikkelens keywords
- "Synk nå"-knapp for manuell oppdatering
- Posisjonsgraf per søkeord (sparkline eller mini-chart med siste 30 datapunkter)
- Admin-designregler: flat, stone-palett, ingen rounded-xl/lg, ingen skygger

### 3. Strukturert data-forbedringer
- `/erfaringer`: Legg til `AggregateRating`-schema med dynamisk data fra `productReviews`-tabellen (gjennomsnittlig rating, antall anmeldelser)
- Artikler: Verifiser at `datePublished` er satt fra `publishedAt`-feltet i Article JSON-LD
- Fjern `FAQPage`-schema fra artikler (Google har begrenset dette til kun helse/myndighets-autoritative sider fra 2025)

### 4. Sitemap Google-spec compliance
- Fjern `<changefreq>` og `<priority>` fra alle sitemap-filer (pages, blog, categories, landing)
- Fjern deprecaterte `<image:caption>` og `<image:title>` fra `generateImagesSitemap()` og blog-sitemap
- Fjern `Crawl-delay: 1` fra robots.txt (ikke standard, ignoreres av Google)
- Verifiser at `<lastmod>` er riktig og konsistent

### 5. Core Web Vitals-panel og intern lenke-oversikt
- CrUX API-integrasjon: `POST https://chromeuxreport.googleapis.com/v1/records:queryRecord` med `url=https://betakaroten.plus` — krever kun API-nøkkel, ingen OAuth
- Admin-seksjon med LCP/INP/CLS-verdier og grønn/gul/rød fargekoding
- Intern lenke-oversikt: Ny seksjon som viser lenkestatistikk per artikkel, orphan pages, og "foreslå lenker"-knapp som kaller eksisterende `internal-linker.ts`
- Backend-endepunkt: `GET /api/admin/internal-links/stats` — returnerer lenketelling per artikkel

## Relevant files

- `shared/schema.ts` — keywordRankings-tabell, artikler
- `server/google-search-console.ts` — GSC API-klient, syncGSCData, fetchSearchPerformance
- `server/routes/marketing.ts` — eksisterende GSC-ruter
- `client/src/components/admin/SEOAuditTab.tsx` — SEO-fanen i admin
- `client/src/components/admin/KeywordsTab.tsx` — eksisterende søkeord-UI
- `server/sitemap.ts` — alle sitemap-generatorer
- `server/internal-linker.ts` — intern lenke-forslag
- `client/src/pages/erfaringer.tsx` — erfaringer-side (mangler AggregateRating)
- `client/src/pages/article.tsx` — artikkel-side JSON-LD
- `server/scheduler/content-jobs.ts` — scheduler for automatiske jobber
