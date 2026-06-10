# Backend dashboard-feed-endepunkter

## What & Why
Bygg den siste runden med backend-endepunkter som de 5 hub-ene trenger for å vise ekte
data i sandkassen. Dette er foundation-task — alt videre i sprinten avhenger av at disse
endepunktene leverer typed JSON bak `requireAdmin`. Etablerer også at `useAdminApi.ts` i
sandkassen vokser til å dekke alle hub-domenene, ikke bare Nettbutikk.

## Done looks like
- Følgende endepunkter svarer 200 med ekte DB-data når man kaller dem fra sandkassen via
  Vite-proxy:
  - `GET /api/admin/activity-stream?limit=20` — siste ordre + nye kunder + reviews i
    samme tidsorden, normalisert til `{ id, kind, ts, label, sub, hub, link }`.
  - `GET /api/analytics/top-products?range=today|week|month&limit=10` — produktnavn,
    kategori, units, revenue, trend (siste 7 datapunkter), lagerstatus.
  - `GET /api/analytics/channel-split?days=30` — per-kanal: orders, revenue, share,
    delta vs forrige periode (Direct, Google, Meta/Instagram, Klarna, e-post, organisk).
  - `GET /api/admin/inventory/alerts` — produkter med lavt eller utløpende lager
    (basert på Woo-synk-tabell hvis den finnes; ellers tom liste + `synced=false`-flagg).
  - `GET /api/admin/content/stats` — totalt artikler, publisert, i kø, til review,
    sist publisert.
  - `GET /api/admin/marketing/stats` — aktive kampanjer, total spend 30d, ROAS, åpne
    annonser, e-post-flows aktive.
  - `GET /api/admin/integrations/stats` — antall kilder per status (live/ok/warn/down),
    sync-feil siste 24t, webhooks aktive.
  - `GET /api/admin/system/stats` — varsler ulest, audit-events 24t, automatiseringer
    aktive.
- `useAdminApi.ts` utvidet med tilsvarende hooks (`useActivityStream`,
  `useTopProducts`, `useChannelSplit`, `useInventoryAlerts`, `useContentStats`,
  `useMarketingStats`, `useIntegrationsStats`, `useSystemStats`).
- Alle endepunkter bak `requireAdmin`. Ingen mock-fallback i koden — feiler eksplisitt.
- Fail-loud i hookene: `data | isLoading | isError | error`-pattern likt det som ble
  etablert i runde 10.

## Out of scope
- Frontend-konsum av disse endepunktene (kommer i N2–N6).
- WebSocket / live push (vanlig polling med React Query er ok her).
- WooCommerce-lagersynk-jobben (egen mulig task senere — N1 leverer kun
  `synced=false`-flagg når lokal lager-tabell er tom).
- Caching-laget (kan komme senere; React Query stale-time holder for nå).

## Steps
1. **Inventoriser eksisterende endepunkter** — kartlegg hvilke aggregat-endepunkter som
   allerede finnes i `analytics.ts`, `intelligence.ts`, `orders.ts`, `content-articles.ts`,
   `marketing-*`, `notifications.ts`. Gjenbruk eller utvid før du bygger nytt.
2. **Bygg manglende endepunkter** — legg dem i den mest logiske eksisterende fila per
   domene (activity-stream + inventory-alerts i `intelligence.ts`; top-products +
   channel-split i `analytics.ts`; content/marketing/integrations/system stats i
   respektive `*-admin.ts`-filer). Alle bak `requireAdmin`.
3. **Validér med Drizzle-spørringer** — bruk eksisterende schema, ingen nye tabeller.
   Hvis en aggregering krever joins, dokumenter ytelses-impact i en kort kommentar.
4. **Utvid `useAdminApi.ts`** — legg til 8 nye hooks med konsistent typing og strikt
   fail-loud (samme mønster som de 6 fra runde 10).
5. **Verifiser end-to-end** — kall hver hook fra en throwaway debug-side i sandkassen
   (eller curl direkte), bekreft typed data + admin-gating.

## Relevant files
- `server/routes/intelligence.ts`
- `server/routes/analytics.ts`
- `server/routes/orders.ts`
- `server/routes/content-articles.ts`
- `server/routes/marketing-admin.ts`
- `server/routes/marketing-center.ts`
- `server/routes/notifications.ts`
- `artifacts/mockup-sandbox/src/hooks/useAdminApi.ts`
- `shared/schema.ts`
- `replit.md`
