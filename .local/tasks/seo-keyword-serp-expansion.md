# Søkeord SERP-visning og utvidbar historikk

## What & Why
Forbedre søkeordssporingen slik at brukeren ser hvilken URL som rangerer på hvilken plass i søkeresultatene (topp 100), kan klikke på et søkeord for å se full posisjonsutviklingshistorikk som en graf, og tydelig forstår hvilken metode som brukes for rangsjekking.

I dag lagrer bakenden bare din domenes posisjon og URL — ikke hele SERP-listen. Sparkline-grafen er 80×24 px og ikke interaktiv. Ingen utvidbar detaljvisning finnes.

## Done looks like
- Hvert søkeord i KeywordTracker kan klikkes/utvides for å vise en detaljpanel under raden
- Detaljpanelet inneholder:
  - En full linjegraf (Recharts) av posisjonsutviklingen over tid (alle historiske sjekkpunkter)
  - En fullstendig SERP-liste for siste sjekk: posisjon 1–100 med URL, tittel og domene — din side er tydelig uthevet
- Toppsurvariabelen viser tydelig "Sjekker topp 100 Google-resultater (NO)" og kilden per søkeord (DataForSEO / Google Search Console / AI-estimat)
- Bakenden lagrer SERP-snapshot (alle 100 resultater med url, tittel, domene, posisjon) per søkeord per sjekk i et nytt `serpSnapshot` JSONB-felt på `keyword_rankings`-tabellen
- DataForSEO-kallet returnerer allerede 100 resultater (`depth: 100`) — nå sendes alle items til SERP-snapshot, ikke bare din domenes treff

## Out of scope
- Endringer i SEOAuditTab
- KeywordsTab (separat komponent fra KeywordTracker)
- Lagring av SERP-historikk eldre enn 90 dager
- Konkurrentanalyse-dashboard (eget prosjekt)

## Tasks
1. **Schema og DB** — Legg til `serpSnapshot` JSONB-kolonne på `keyword_rankings`-tabellen for å lagre hele SERP-listen (array av {position, url, title, domain}) per sjekk.
2. **Bakend: lagre SERP-data** — Oppdater `checkKeywordRankings` i `server/dataforseo.ts` til å returnere alle organiske SERP-items (ikke bare domenematchen), og oppdater rutehandler/storage til å skrive dette til `serpSnapshot`-feltet ved rangsjekk.
3. **API: hent SERP-snapshot og historikk** — Legg til/oppdater API-endepunkt slik at `trackedKeywords`-responsen inkluderer full `positionHistory` og et `latestSerp` (siste serpSnapshot) for hvert søkeord.
4. **Frontend: utvidbar søkeordrad** — Gjør søkeordradene i `KeywordTracker.tsx` klikkbare. Ved utvidelse vises: (a) linjegraf over posisjonshistorikk med Recharts, (b) scrollbar SERP-liste (topp 100) med posisjonsnummer, URL, domene og fremheving av din side, (c) kildebadge (DataForSEO / GSC / AI) og "Sjekker topp 100 resultater (NO)"-tekst.

## Relevant files
- `server/dataforseo.ts`
- `shared/schema.ts`
- `server/storage.ts`
- `server/routes/seo-tools.ts`
- `client/src/components/admin/KeywordTracker.tsx`
