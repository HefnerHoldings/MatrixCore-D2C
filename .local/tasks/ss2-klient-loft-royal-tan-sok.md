# SS-2: Klient-løft for søk (Ditt Produkt + template)

## What & Why
Royal-tan-storefronten har i dag ingen søkefunksjon i det hele tatt, og template-storefronten gjør klient-side substring-match. Etter at SS-1 har levert et ekte FTS-endepunkt, må vi løfte klientene: legge synlig søk i royal-tan-headeren, bytte template-søket til server-FTS, og levere autocomplete + posisjons-tracking slik at vi får inn data SS-4/SS-5 trenger.

## Done looks like
- Royal-tan-headeren har et søke-ikon som åpner en søke-modal med live autocomplete (debounce ~200 ms) og fullside-resultater på `/sok?q=...`.
- Template-storefrontens `/sok` viser server-rangerte resultater med "mente du …?" når trigram-fallback brukes.
- Hver synlige treff sender `search_impression` med posisjon; klikk sender `search_click` med posisjon og query_id.
- Ingen regresjon i eksisterende `search_performed`-/`product_click`-events i admin-aggregat.
- Mobil-oppsett (< 640 px) fungerer like godt som desktop.

## Out of scope
- Synonym-/redirect-CRUD og AI-assist (SS-3).
- Attribusjons-jobb mot ordre (SS-4).
- Dashboard-redesign (SS-5).
- Personalisering / re-rank pr. kunde (SS-6).

## Steps
1. **Royal-tan header-søk** — Legg søke-ikon i headeren, åpne modal med inputfelt og top-5 forslag fra suggest-endepunktet. Enter eller forslag-klikk navigerer til `/sok?q=...`.
2. **Royal-tan /sok-side** — Ny side som kaller `/api/storefront/v1/search` via `sdk` direkte (royal-tan har ingen `useTracking`), viser produktkort, paginering, "mente du …?"-banner ved fuzzy, og tom-tilstand med CTA mot Orb.
3. **Template /sok bytter til server-FTS** — Erstatt klient-substring i `artifacts/storefront-template/src/pages/Sok.tsx` med kall til samme endepunkt via `useTracking`-hook. Behold debounce/UX, men dropp lokal `matches()`-funksjon.
4. **Posisjon i events** — Send `search_impression` (én per synlig treff, batchet) og inkluder `position` i eksisterende `search_click`. Sørg for at server gater nye event-navn (white-list i `STOREFRONT_SEARCH_EVENT_NAMES`-mønster).
5. **Tester** — Storefront-tester (Vitest + jsdom) for modal-flow, autocomplete-debounce, tom-tilstand. Royal-tan har eksisterende test-mønster (`Anmeldelse.test.tsx`); følg det.

## Relevant files
- `artifacts/storefront-royal-tan/src/pages/Home.tsx`
- `artifacts/storefront-royal-tan/src/pages/Category.tsx`
- `artifacts/storefront-royal-tan/src/components/landing`
- `artifacts/storefront-template/src/pages/Sok.tsx`
- `packages/storefront-sdk`
- `server/routes/storefront-v1.ts`
