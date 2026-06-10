# Fjern kvittering-mock-data

## What & Why
`KvitteringMal.tsx` slår opp ordrer i `_kvitteringMockData.ts` (Lars Pedersen / #RT-10847 osv.) som primær datakilde, ikke fallback. Når en bruker åpner en kvitterings-URL med en ordre-ID som ikke ligger i mock-mappen, vises hardkodet test-data i admin-UIet. Skal hente ekte ordre fra `/api/admin/orders/:id` via TanStack Query.

## Done looks like
- Kvitteringer i admin viser ekte ordre-data fra databasen
- Ukjent ordre-ID gir tydelig "ordre ikke funnet"-melding (ikke hardkodet fallback-rad)
- `_kvitteringMockData.ts` er slettet og ingen filer importerer fra den
- `OrdreDetaljDrawer.tsx` bruker også samme ekte API-kall (delt query-key med `KvitteringMal`)

## Out of scope
- Endringer i selve `/api/admin/orders/:id`-endepunktet (det finnes allerede)
- PDF-generering / utskrift-format
- Endringer i ordre-listing-tabellen

## Steps
1. **API-hook** — Lag en delt `useAdminOrder(ordreId)` query-hook som henter fra eksisterende ordre-endepunkt med riktig type-mapping mot `OrdreDetalj`-typen i `OrdreDetaljDrawer.tsx`.
2. **KvitteringMal-refaktor** — Bytt ut `detaljerByOrdre`/`fallbackDetalj`-oppslagene med hook-kallet. Vis loader, ekte data, eller "ikke funnet"-melding. Fjern `standardOrdreRecord`-default-redirect.
3. **OrdreDetaljDrawer-refaktor** — Bytt eventuelle mock-oppslag i drawer-komponenten med samme hook for å sikre konsistens.
4. **Slett mock-fil** — Fjern `_kvitteringMockData.ts` og verifiser at typecheck/build passerer.

## Relevant files
- `client/src/pages/admin/_shell/KvitteringMal.tsx`
- `client/src/pages/admin/_shell/OrdreDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/_kvitteringMockData.ts`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/orders.ts`
