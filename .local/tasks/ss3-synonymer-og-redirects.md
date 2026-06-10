# SS-3: Synonymer, redirects og admin-CRUD

## What & Why
"Tabletter" og "kapsler" splitter trafikken; "tan oil" gir 0 treff selv om vi har en sol-kategori. Vi trenger synonym- og redirect-tabeller koblet til FTS-pipelinen fra SS-1, med admin-UI for vedlikehold og AI-assist som foreslår synonymer ut fra no-results-clustre.

## Done looks like
- Admin kan opprette, redigere og slette synonym-grupper (f.eks. `tabletter ↔ kapsler ↔ piller`) og se dem virke umiddelbart i søket.
- Admin kan opprette redirects: en query (eller mønster) sender brukeren til en bestemt URL (kategori/produkt/artikkel) i stedet for resultatlisten.
- Søke-servicen fra SS-1 ekspanderer queryen via synonymene før FTS, og søke-endepunktet returnerer redirect-URL hvis en match finnes.
- En "Foreslå synonymer fra no-results"-knapp clustrer 7-dagers no-results og bruker LLM til å foreslå nye grupper, som admin kan godta med ett klikk.
- Synonym- og redirect-aktivitet logges (hvem, når, hva) for audit.

## Out of scope
- Endring av FTS-vektorer (SS-1 har gjort jobben).
- Klient-UI-endringer (SS-2 har levert disse).
- Attribusjon, dashboard-redesign (SS-4/SS-5).

## Steps
1. **DB-tabeller** — Nye tabeller `search_synonyms` (id, front_id nullable for global, terms text[], updated_by, updated_at) og `search_redirects` (id, front_id nullable, query_norm unique pr. front, target_url, match_mode `exact|prefix`, updated_by, updated_at). Drizzle-skjema + `db:push --force`.
2. **Hekt på FTS** — Utvid søke-servicen til å hente alle synonym-grupper for fronten (cachet via `SharedCache`), ekspandere queryen før `tsquery`-bygging, og sjekke redirects før resultat-bygging — hvis match, returnér `{ redirect: { url } }` i stedet for produkter.
3. **Admin-routes** — `GET/POST/PATCH/DELETE /api/admin/search/synonyms` og `/redirects` med `requireAdmin` + mutation-limit, frontId-scoping (samme regel som multi-rabatt: front-scopet admin må sende `frontId`).
4. **Admin-UI** — Ny fane "Synonymer & Redirects" inni `/admin/nettbutikk/sokeanalyse` (eller egen side under nettbutikk-hub). To tabeller med inline-edit, søk og pagination. Følg eksisterende NerveShell-mønster.
5. **AI-assist** — "Foreslå synonymer"-knapp henter siste 7 dager med no-results-queries (volum > terskel), sender clusteret til OpenAI med en strukturert prompt ("hvilke av disse er samme intent?"), viser forslag i et godkjenn-modus.
6. **Cache-invalidering** — Ved CRUD: invalidér søke-cache via samme `SharedCache`-mønster som storefront-list-cache.
7. **Tester** — Synonym-ekspansjon, redirect-prioritet, cache-invalidering, frontId-scoping.

## Relevant files
- `client/src/pages/admin/_shell/Sokeanalyse.tsx`
- `server/routes/admin-search-analytics.ts`
- `server/services/ai-prompts-store.ts`
- `shared/schema/admin-modules.ts`
- `server/services/search-analytics-events-ensure.ts`
