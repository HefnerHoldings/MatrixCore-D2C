# Rabatt R-2: UI-gap + quick wins

## What & Why
Backend støtter allerede produkt-/kategori-targeting, audit-historikk, channels og brukstidsserie — men UI eksponerer det knapt. Kjør en UI-løft som låser opp eksisterende verdi uten å røre backend. Inkluderer to-tre quick wins (filter, eksport, top-omsetning) som tar admin-opplevelsen fra "liste av koder" til "operativ rabatt-konsoll".

## Done looks like
- Admin kan velge produkter/kategorier fra dropdown med søk (ikke lime inn rå UUIDer)
- Detalj-drawer viser tidsserie-graf for innløsninger siste 30/90 dager
- Hovedlisten har filter (status, type, front, dato-range) og fritekst-søk
- "Topp 10 koder etter omsetning"-widget på Rabatter-siden
- "Eksport til CSV"-knapp som laster ned alle innløsninger
- Audit-historikk i drawer (hvem opprettet/endret/pauset, med tidsstempel)
- Forhåndsvisning-knapp som åpner storefront i ny fane med koden pre-applisert via query-param

## Out of scope
- Nye rabatt-typer eller automatiske rabatter — egen task
- Datamodell-endringer (gjøres i R-1)
- Batch-generering — egen task

## Steps
1. **Produkt-/kategori-velger** — Multi-select i RabattSkaper-modalen som henter fra eksisterende `/api/admin/products` og `/api/admin/categories`. Når `scope` byttes, vis riktig velger.
2. **Tidsserie-graf** — Bruk eksisterende chart-komponent (samme som brukes på dashbordet) i drawer; data fra ny endpoint `/api/admin/discount-codes/:id/usage-timeseries?days=30` som aggregerer fra `discount_code_uses` (R-1).
3. **Filter-bar i hovedlisten** — Status-chip (alle/aktiv/utløpt/pauset), type-dropdown, front-dropdown, dato-range, fritekst-søk på kode/beskrivelse. State i URL-query for delbarhet.
4. **Topp 10-widget** — Kort over tabellen: liste av koder sortert på omsetning siste 30 dager, hentet fra ny aggregasjon-endpoint.
5. **CSV-eksport** — Knapp i header som genererer CSV med kolonner: kode, ordre-id, kunde-e-post, beløp, dato, status. Server-side strømming for å håndtere store datasett.
6. **Audit-historikk** — Vis logg fra eksisterende `audit_log`-tabell filtrert på `entity_kind='discount_code'`. Hvis mangler, hekt på i admin-routes hvor mutasjoner skjer.
7. **Forhåndsvisning** — Knapp i drawer som åpner `STOREFRONT_PUBLIC_URL/?preview_code=XXX` (front-spesifikk URL fra `fronts`-tabellen). Storefront-template må respektere `preview_code`-param og kalle apply automatisk.
8. **i18n** — Alle nye strenger inn i `nb.json`/`en.json` med riktig namespace (`admin:rabatt:*`).

## Constraints
- Ikke bryt eksisterende screen-tester (`Rabatter.tsx` har snapshot-tester).
- Bruk `formatCurrency()` (ØRE), aldri `formatNok()` (deprecated for ØRE-felter).
- React 19, TanStack Query med `staleTime: Infinity` — husk eksplisitt `invalidateQueries` etter mutasjoner.
- Audit-historikk: hvis tabell mangler kolonner, lag idempotent ensure-funksjon (samme mønster som `admin-i18n-translate.ts`).

## Relevant files
- `client/src/pages/admin/_shell/Rabatter.tsx`
- `client/src/pages/admin/_shell/RabattSkaper.tsx`
- `client/src/pages/admin/_shell/RabattKodeDetaljDrawer.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/admin-discount-codes.ts`
- `artifacts/storefront-template/src/`
- `artifacts/storefront-royal-tan/src/`
- `client/src/locales/nb.json`
- `client/src/locales/en.json`
