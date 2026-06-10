# CDP utvidelse (Kategori H)

## What & Why
CDP MVP-1 (#2440) leverte event-stream + audience-export. Customer-Hub har identity-graph, segmenter, merge med to-stegs bekreftelse, og kommentarer/notater. Det som gjenstår: probabilistic identity resolution (score-basert merging på device/IP/fingerprint), predictive scoring (churn, CLV, neste kjøp), drag-drop segment-builder med live count, og full event-explorer-UI.

## Done looks like
- Probabilistic identity: når en anonym besøker har samme IP/device/fingerprint som en kjent kunde med >0.8 sannsynlighet, foreslås merge automatisk i admin-kø.
- Predictive scoring: churn-probabilitet (siste-30-dgr-aktivitet), CLV-prediksjon (12 mnd fremover), neste-kjøp-tidspunkt. Scores oppdateres nattlig.
- Scores tilgjengelige som segment-kriterier ("kunder med churn-risk > 70 %").
- Drag-drop segment-builder: boolean-trær (AND/OR/NOT), live count under bygging, lagre/duplikere segment.
- Event-explorer: full søk i event-stream med filter på event-type, dato, bruker, properties. Eksport til CSV.
- Unified Profile API: `GET /api/public/v1/profiles/:customer_id` returnerer full profil inkl. scores.

## Out of scope
- Real-time personalization-engine (recommendations dekker delvis dette).
- Server-side GTM-erstatning.
- Event-replay til Snowflake/BigQuery (egen leveranse).

## Steps
1. **Datamodell** — `cdp_identity_match_candidates` (score, signaler), `cdp_predictions` (customer_id, model, score, computed_at), `cdp_segments_v2` (boolean-tree JSON), `cdp_event_index` for explorer i `shared/schema/cdp.ts`.
2. **Identity-matcher** — Job som ser etter overlappende signaler, beregner score, foreslår merge til admin-kø.
3. **Churn-modell** — Logistic regression (eller TensorFlow.js) på siste-30-dgr-aktivitet, oppdateres nattlig per kunde.
4. **CLV-modell** — Pareto/NBD eller enklere RFM-basert prediksjon med kalibrering mot historikk.
5. **Neste-kjøp-modell** — Survival analysis basert på kjøps-intervaller, gir forventet neste-kjøp-dato + konfidens.
6. **Drag-drop segment-builder** — React-komponent i admin med tree-editor, live-count via debounced query, lagre som JSON.
7. **Event-explorer** — Admin-side med filter-builder, server-side query mot indeksert event-table, CSV-eksport.
8. **Unified Profile API** — Public endpoint som aggregerer alle CDP-data for én kunde, returnerer JSON + ETag for caching.

## Relevant files
- `server/services/cdp/`
- `packages/cdp-sdk-js/`
- `shared/schema/cdp.ts`
- `client/src/pages/admin/_shell/`
- `server/api-public/`
