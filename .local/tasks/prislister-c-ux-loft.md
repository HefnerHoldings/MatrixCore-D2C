# Prislister — UX-løft (Spor C)

## What & Why
Siden bruker rå `useState/useEffect/fetch` (ingen cache-deling), tildelinger krever rå UUID-copy-paste, lister kan ikke redigeres eller slettes, og B2B-prislister med 50-500 linjer må fylles inn 1-og-1 fordi det ikke finnes CSV-import. Denne løfter siden til samme nivå som resten av NerveShell.

## Done looks like
- Tildeling av kunde gjøres via autosuggest (skriv navn → få liste over kunder)
- Hver prisliste kan endres (navn, valuta, customerType, isActive), slettes, og deaktiveres uten sletting
- Admin kan importere linjer fra CSV (drag-drop, valider headers, dry-run-forhåndsvisning, confirm)
- Siden bruker `useAdminApi`-hooks (React Query) — refetcher automatisk ved mutasjon
- Tom-tilstand bruker `EmptyState`-komponenten med tydelig CTA
- Nav-ikonet `<span>≡</span>` byttes til `lucide-react`-ikon
- Valuta-velger på "Ny prisliste" (NOK/EUR/SEK/USD)
- Kunde- og org.nr-felt har radio-velger så admin tydelig velger ett av to

## Out of scope
- Backend-endring i resolve/lookup-logikken (Spor B)
- Synlighets-bug (Spor A)
- Audit-logging og tester (Spor D)

## Steps
1. **`usePriceLists`-hook** — Legg til hooks i `useAdminApi.ts` for list, detail, create, update, delete (av selve listen), CRUD på items og assignments. Riktig invalidation per mutasjon.
2. **Migrer Prislister.tsx** — Bytt rå fetch til de nye hookene. Behold KPI-er men bruk toast/`Sonner` for feedback.
3. **Edit/slett/aktiver for prislister** — Server: legg til `PATCH /api/admin/sales/price-lists/:id` (Zod-validert) og `DELETE /api/admin/sales/price-lists/:id`. UI: en kontekst-meny/drawer per liste med rename + isActive-toggle + slett-knapp (med bekreftelse).
4. **Kunde-autosuggest** — Bytt "Kunde-ID"-feltet til en autosuggest-komponent som kaller `searchCustomersForSales` (samme som NyOrdreModal bruker), viser kunde-/firma-navn, og lagrer UUID under panseret.
5. **CSV-import** — Modal med drag-drop-felt, parser `productName,productSlug,sku,unitPriceExVatOre,minQty`-headers, viser dry-run-tabell (X nye linjer, Y duplikater), lar admin trykke "Importer". Backend: nytt endepunkt `POST /api/admin/sales/price-lists/:id/items/bulk` som tar array og insert-ignorer dupes. Returner `{inserted, skipped}`.
6. **Radio + valuta + EmptyState + ikon** — Radio-knapp "Tildel via" (kunde / org.nr), valuta-dropdown på opprett, `EmptyState`-komponent for tom liste, lucide-ikon i nav.
7. **Smoke** — Test redigering, sletting, autosuggest-tildeling, og CSV-import med både gyldig og ugyldig fil.

## Relevant files
- `client/src/pages/admin/_shell/Prislister.tsx`
- `client/src/pages/admin/_shell/_shell.tsx:205`
- `client/src/hooks/useAdminApi.ts`
- `client/src/components/admin/EmptyState.tsx`
- `client/src/pages/admin/_shell/NyOrdreModal.tsx` (for autosuggest-mønster)
- `server/routes/sales-engine.ts:456-534`
- `server/storage/sales-engine.ts:21-95`
