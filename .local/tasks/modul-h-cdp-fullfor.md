# Modul H — CDP fullføres

## What & Why
CDP MVP-1 (#2440) leverte event-stream, audience-export, identity-graph og duplikat-merge. Gjenstående er Unified Profile API for tredjeparts-apper, drag-drop segment-builder, predictive scoring utover RFM (churn-ML, neste-kjøp) og full event-explorer-UI.

## Done looks like
- Tredjeparts-app kan hente komplett kundeprofil (identitet + events + segmenter + scores) via ett API-kall via public BaaS-laget.
- Drag-drop segment-builder lar admin lage komplekse segmenter (kombiner attributter, events, tidsvindu) uten SQL.
- Churn-score og neste-kjøp-sannsynlighet beregnes nattlig og eksponeres på kundeprofil og som segment-filter.
- Event-explorer-UI viser full event-strøm pr. kunde med filter og søk.
- Modul-kortet viser "Levert" for H.

## Out of scope
- Custom ML-modeller utover churn + neste-kjøp.
- Reverse-ETL til nye destinasjoner utover de allerede leverte (Meta, Google, TikTok, Klaviyo).

## Steps
1. **Unified Profile API** — Nytt endepunkt under public BaaS (avhenger av A) som returnerer komplett profil + events + segmenter + scores med paginering og scope.
2. **Drag-drop segment-builder** — UI med blokker (attribut/event/tidsvindu) som kompilerer til SQL/Typesense-filter. Forhåndsvisning av antall.
3. **Predictive scoring** — TensorFlow.js-modell trent nattlig på churn (siste 90 dager) og neste-kjøp-vindu. Score skrives til `customer_scores` og brukes som segment-filter.
4. **Event-explorer-UI** — Tabell + tidslinje pr. kunde med event-type-filter, søk i payload, eksport.
5. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `server/services/cdp/`
- `shared/schema/cdp.ts`
- `docs/utvidelser/H-cdp.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
