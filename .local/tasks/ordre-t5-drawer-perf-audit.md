# Ordre-drawer ytelse, audit-tidslinje og rydding

## What & Why
`OrdreDetaljDrawer.tsx` (1525 linjer) refetcher all detalj-data hver gang den åpnes (uten `staleTime`), inneholder gamle mock-data som kan leake, mangler memoization på rad-rendering, og har ingen samlet tidslinje for sensitive handlinger (etikett, refusjon, status-endring) — det gjør revisjon vanskelig. ARIA-dekningen på custom-dropdowns er svak, og refusjons-modalen viser ikke tydelig hvem som godkjente. Vi rydder drawer-en isolert fra liste-siden.

## Done looks like
- Drawer prefetcher detalj-data ved hover på rad (300 ms-debounce), `staleTime: 30s`. Skim av 10 ordre = ≤ 1 ekte fetch per ordre.
- Splittet React Query-key i `core` (rask, cacheable) og `tracking-history` (lazy, lytter på realtime-event fra T2).
- Notater-listen og rad-komponenter er `React.memo` med stabile callbacks.
- Demo-data-blokken (l. 90–115) er fjernet; tom-state viser ekte feilstatus med retry-knapp.
- Ny "Hendelser"-tab i drawer som viser én tidslinje av `order_event`-rader (etikett generert av X, refundert av Y, status endret av Z) med diff. Henter fra backend-T1-event-tabellen.
- Custom-dropdowns (kolonne, valuta, status-velger) har korrekt `aria-haspopup`, `aria-expanded`, `role="listbox"` / `menuitemradio`, og tastatur-nav (piltaster + enter + esc).
- Refusjons-modal viser hvem (admin-e-post) som er aktør og logger handlingen til `order_event` ved bekreftelse.

## Out of scope
- Liste-side-endringer (egen sak).
- Selve event-tabellen — den lages i backend-saken; denne saken bare leser fra den.
- Tracking-poll-automasjon (egen sak; denne saken subscriber kun på event-en).

## Steps
1. **Prefetch + staleTime** — `queryClient.prefetchQuery` på rad-hover, `useOrderDetail` med `staleTime: 30_000`. Splitt queries hvis nødvendig.
2. **Memoization** — Pakk inn rad-komponenter (notater, items, hendelser) i `React.memo`; bruk `useCallback` for handlers.
3. **Fjern demo-data** — Slett mock-blokken; vis `<DrawerErrorState onRetry={refetch} />` ved feil.
4. **Hendelser-tab** — Ny tab i drawer-navigasjonen som henter `/api/admin/orders/:id/events` og viser kronologisk liste med actor + diff. Tomt-state hvis ingen events.
5. **ARIA-rydding** — Audit alle custom-dropdowns; legg til riktige roller, tastatur-nav, fokus-trap når åpen.
6. **Refusjons-aktør** — Vis innlogget admin i modal-tittel; ved POST sett `actor_id`/`actor_email` i payload (backend skriver event).
7. **Realtime-subscription** — Lytt på `order.tracking_updated` (fra T2) og `order.event_added` (fra T1) for å invalidere relevante query-keys uten polling.

## Relevant files
- `client/src/pages/admin/_shell/OrdreDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/Ordre.tsx`
- `client/src/hooks/useAdminApi.ts`
