# SS-1: Server-FTS-fundament

## What & Why
I dag søker både template-storefront og royal-tan-storefront med klient-side substring-match mot nedlastet katalog. Det skalerer ikke, finner ikke synonymer eller typo, og leser bare `name` + `shortDescription`. Vi bygger fundamentet: ekte Postgres full-text-search (tsvector + GIN), trigram-fuzzy (pg_trgm), normalisert søke-endepunkt og rate-limiting på track-endpoint, så alle senere oppgaver (klient-løft, synonymer, attribusjon, dashboard, A/B) kan bygge på samme grunnmur.

## Done looks like
- Produkter har en automatisk vedlikeholdt søke-vektor som dekker navn, kort beskrivelse, beskrivelse, tags og kategori med korrekte vekter (A/B/C).
- Et nytt server-endepunkt på storefront-API-et returnerer produkter rangert etter relevans, med fuzzy-toleranse for typo, og kan filtrere på front og kategori.
- Et nytt suggest-/autocomplete-endepunkt returnerer topp 5 forslag (produkter + populære søk) på under 100 ms.
- Track-endepunktet for søk har rate-limit pr. visitor_hash + IP slik at spam ikke forurenser aggregatet.
- Eksisterende klient-substring-søk i template fortsatt fungerer (ingen regresjon) — bytte til server-FTS skjer i SS-2.
- En kort doc-side under `docs/architecture/` beskriver scoring-formelen og hvordan synonymer/redirects vil hekte seg på senere.

## Out of scope
- Klient-UI-endringer i royal-tan eller template (SS-2).
- Synonym- og redirect-tabeller + admin-CRUD (SS-3).
- Utvidet event-modell, attribusjon, dashboard-redesign (SS-4/SS-5).
- ElasticSearch / Meilisearch — vi blir på Postgres FTS inntil videre.

## Steps
1. **DB-fundament** — Aktiver `pg_trgm`-extension idempotent. Legg til generert `search_vector tsvector` på `products` med setweight A/B/C for navn/kort-beskrivelse/beskrivelse + tags/kategori, GIN-indeks på vektoren og GIN-trgm-indeks på `name`. Sørg for at endringene er reflektert i Drizzle-skjema og at `db:push --force` går rent.
2. **Søke-service** — Ny `server/services/storefront-search-service.ts` som tar `q`, `frontId`, `limit`, `offset`, evt. kategori, normaliserer query (lowercase, strip diakritikk), bygger `plainto_tsquery('norwegian', ...)`, kombinerer `ts_rank` med trigram-similarity for fuzzy-fallback når FTS gir 0 treff, og returnerer `{ products[], tookMs, hadTypoCorrection, totalCount }`.
3. **Storefront-endepunkter** — Eksponér `GET /api/storefront/v1/search` og `GET /api/storefront/v1/search/suggest` i `server/routes/storefront-v1.ts`. Suggest returnerer maks 5 (mix av produkter og populære `query_norm` fra `search_analytics_events`). Begge respekterer eksisterende front-resolusjon og feature-flags-mønster.
4. **Rate-limit på track** — Legg rate-limit på `POST /api/storefront/v1/track` for `search_performed`-events (pr. visitor_hash + IP, f.eks. 30/min). Bruk samme rate-limit-utility som checkout-pipeline for konsistens.
5. **Tester** — Vitest-dekning for søke-service: eksakt treff, stem (`tabletter` → `tablett`), trigram-fallback ved typo, tomt resultat, front-scoping, rate-limit-trigger.
6. **Doc** — Skriv `docs/architecture/15-storefront-search.md` som beskriver vektor-vekter, scoring, rate-limit, og hvordan SS-3/SS-4 utvider modellen.

## Relevant files
- `artifacts/storefront-template/src/pages/Sok.tsx`
- `server/routes/storefront-v1.ts`
- `server/routes/admin-search-analytics.ts`
- `server/services/search-analytics-events-ensure.ts`
- `shared/schema/admin-modules.ts`
- `shared/contracts/storefront-v1.ts`
- `scripts/db-push-noninteractive.sh`
