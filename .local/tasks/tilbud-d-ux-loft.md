# Tilbud — UX-løft og React Query-migrering (Spor D)

## What & Why
Tilbud-siden bruker rå `useState/useEffect/fetch` (mister cache-deling med resten av admin), har ingen detalj-visning, ingen pagination/sortering, og inkonsistent ikon-bruk. Dette løfter siden til samme nivå som resten av NerveShell.

## Done looks like
- Siden bruker `useAdminApi`-hooks (React Query) — refetcher automatisk ved mutasjon, deler cache med Ordre-siden
- Klikk på en rad åpner en detalj-drawer med kunde-info, linjer (qty/pris/MVA), totals, OSS/IOSS-merking, betalings-info og notater
- "Til ordre"-knapp vises ikke for tilbud som allerede er konvertert (`convertedOrderId` satt)
- Admin kan sortere på opprettet/utløper/beløp og navigere via pagination (50 pr side)
- Tom-tilstand bruker `EmptyState`-komponenten med "Opprett tilbud"-CTA som åpner NyOrdreModal
- Nav-ikonet `<span>✎</span>` byttes til `lucide-react`-ikon i tråd med øvrige nav-elementer

## Out of scope
- Backend-endringer utover å eksponere total-antall for pagination (kan kreve `?offset=`/`?limit=`-respons med `total`)
- E-postmal eller public-flow (Spor B)
- Audit-historikk i drawer (kan komme senere når Spor C er på plass)

## Steps
1. **`useSalesOffers`-hook** — Legg til hook i `useAdminApi.ts` med React Query, status-filter, søk, pagination. Inkluder mutation-hooks for send/cancel/convert med riktig invalidation.
2. **Migrer Tilbud.tsx** — Bytt rå fetch til de nye hookene. Behold KPI-er men flytt feedback til toast hvis det finnes.
3. **OfferDetaljDrawer** — Ny komponent som henter `/api/admin/sales/offers/:id` og viser full info i en drawer (gjenbruker stilen fra `MedlemDetaljDrawer.tsx`).
4. **Pagination + sortering** — Server: utvid `listSalesOffers` med `sortBy`, `sortDir`, `offset`, og returner `{offers, total}`. Frontend: enkel pagination-bar + sortér-pil i kolonneoverskrifter.
5. **Skjul "Til ordre" for konverterte** — Vis i stedet "Se ordre →"-lenke til `/admin/nettbutikk/ordre/:convertedOrderId`.
6. **Tom-tilstand + nav-ikon** — Bruk `EmptyState`-komponenten og bytt nav-ikon til `lucide-react` (f.eks. `FileText` eller `Quote`).
7. **Smoke** — Test pagination/sortering/drawer manuelt + at React Query-cachen invaliderer riktig etter Send/Konverter.

## Relevant files
- `client/src/pages/admin/_shell/Tilbud.tsx`
- `client/src/pages/admin/_shell/MedlemDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/_shell.tsx:204`
- `client/src/components/admin/EmptyState.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/sales-engine.ts:183-189`
- `server/storage/sales-engine.ts:146-165`
