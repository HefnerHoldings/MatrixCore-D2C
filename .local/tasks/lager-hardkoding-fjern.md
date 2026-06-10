# Fjern hardkoding i Lager.tsx

## What & Why
`Lager.tsx` har hardkodede arrays for lagerlokasjoner og status-meldinger som vises som fallback hvis API-data mangler. Brukeren ser dermed falske lokasjoner ("Hovedlager Oslo" osv.) i stedet for ekte data fra `warehouses`-tabellen. Skal hente alt via eksisterende warehouse- og inventory-API.

## Done looks like
- Lager-siden viser kun ekte data fra `/api/admin/warehouses` og `/api/admin/inventory/*`
- Tomt lager → "Ingen lokasjoner registrert"-melding med "Opprett lokasjon"-CTA
- Ingen hardkodede arrays i komponentfilen
- Loader vises mens data hentes; feil vises som retry-knapp

## Out of scope
- Endringer i lager-API eller schema
- Ny CRUD for warehouses (skal allerede finnes)
- Multi-warehouse balanseringslogikk

## Steps
1. **Inventarisering** — Identifiser alle hardkodede arrays/objekter i `Lager.tsx` og hvilke API-endepunkter de skal erstattes med.
2. **Query-hooks** — Bruk eksisterende eller lag manglende TanStack-Query-hooks for `useWarehouses()` og `useInventoryAlerts()` mot ekte endepunkter.
3. **Refaktor render** — Bytt fallback-arrays med query-data, loader, tomt-state og feil-state.
4. **Verifiser API-dekning** — Hvis et endepunkt mangler, lag minimal route i `server/routes/admin-warehouses.ts` (eller tilsvarende) som returnerer ekte rader.

## Relevant files
- `client/src/pages/admin/_shell/Lager.tsx`
- `server/routes/admin-warehouses.ts`
- `server/services/inventory-service.ts`
- `client/src/hooks/useAdminApi.ts`
- `shared/schema/warehouses.ts`
