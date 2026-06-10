# Moduler-siden: liste-visning og favoritt-pinning

## What & Why
Med 100+ moduler er kort-grid lite info pr piksel for power-users. En tabell/liste-visning med kolonner (navn · kategori · type · status · sist kjørt · åpne) gir mye mer info uten å scrolle. Samtidig finnes det allerede et favoritt-system i kommando-paletten (`userFavorites`/`toggleFavoritePath`) — moduler-siden bør gjenbruke det så bruker kan pinne 3–5 ofte-brukte moduler øverst og finne dem igjen umiddelbart, uavhengig av kategori.

Denne oppgaven er fil-isolert fra det andre redesign-arbeidet: alt nytt kode-ware bor i egne filer, og innslaget i Moduler.tsx begrenser seg til en `[Kort | Liste]`-toggle + en pinning-stripe + et betinget render-kall. Det minimerer merge-risiko mot parallell-oppgaven.

## Done looks like
- En `[Kort | Liste]`-toggle i toppen av Moduler-siden (ved siden av filter-baren). Default = Kort. Valget speiles i URL (`?vis=kort|liste`).
- I **Liste-modus** rendres alle filtrerte moduler i én tabell-lignende komponent med kolonner: glyph + navn, kategori (med farge-prikk), type-pill, status-prikk + label, sist kjørt (formatert relativt), åpne-knapp (eller ekstern-lenke). Sorterbar pr. kolonne; persistent sortering i URL (`?sort=navn:asc`).
- **Favoritt-pinning** — knapp på hvert kort/rad: stjerne-toggle som legger modulens admin-rute til `userFavorites` (samme hook som kommando-paletten bruker). Pinnede moduler vises som en horisontal "Pinnede"-stripe helt øverst på siden (over "Trenger oppmerksomhet"-stripa fra parallell-oppgaven hvis den lander først, ellers øverst). Stripen viser glyph + navn + status-prikk, klikk åpner ruten direkte.
- **Nylig brukt-stripe** (valgfritt om plass tillater) — viser de siste 5 modulene brukeren åpnet via siden. Lagres i `localStorage` pr. innlogget bruker.
- Alle nye elementer har `data-testid`: `toggle-vis-kort`, `toggle-vis-liste`, `tabell-moduler`, `tabell-rad-<id>`, `tabell-sort-<kolonne>`, `btn-pin-<id>`, `stripe-pinnede`, `stripe-nylig`.
- Liste-modus respekterer alle eksisterende filtre (søk, type, kategori) og URL-speiling.
- Norsk hverdagsspråk, ingen emojis. Tilgjengelig keyboard-nav (Tab gjennom rader, Enter åpner).
- `npm run typecheck` rent og eksisterende `Moduler.routes.test.ts` fortsatt grønn.

## Out of scope
- Backend-endringer (endepunkter, cache, favoritt-lagring i DB) — vi gjenbruker `userFavorites`-hook-en som lagrer i `localStorage`/server-side via eksisterende kall.
- Selve kort-redesignen, kategori-navigatoren og A–O-fargemappingen — håndteres av parallell-oppgave.
- Drag-og-slipp-omsortering av pinnede (samme drag-handle som kommando-paletten har) — kan bli en follow-up.

## Steps
1. **View-mode state + URL** — Legg til `viewMode: "kort" | "liste"` state i Moduler-siden, persistér i URL via samme `parseFilters`/`serializeFilters`-mønster som finnes i dag (utvid med `vis`-key). Default = "kort".
2. **Toggle-komponent** — Liten `[Kort | Liste]`-segment-knapp som passer inn i eksisterende filter-bar-rad.
3. **ModulListe-komponent** — Ny fil `client/src/pages/admin/_shell/matrixcore/ModulListe.tsx`. Bygger en tabell (eller flex-grid) fra samme `filtrerteModuler` + `healthById`-data som kort-visningen bruker. Sorterbar header, glyph-kolonne, kategori-prikk + navn, type-pill, status, sist kjørt, åpne-knapp.
4. **Sortering i URL** — Ny `sort`-param med format `kolonne:retning`. Lagring og parsing parallelt med eksisterende filter-håndtering.
5. **Favoritt-integrasjon** — Importer `useFavorites`/`toggleFavoritePath`-hook fra der kommando-paletten bruker den (`_shell.tsx`). Legg til stjerne-toggle på både kort (ny prop på `ModulKort`) og rad. Bygg "Pinnede"-stripe som rendres øverst når `userFavorites` overlapper med moduler på siden.
6. **Nylig brukt-stripe** (valgfritt) — Når bruker klikker "Åpne" på en modul, push id-en til en `localStorage`-key `matrixcore:moduler:nylig` (max 5, FIFO). Render som en chip-rad over "Pinnede".
7. **Conditional render i Moduler.tsx** — Når `viewMode === "liste"`, bytt ut hele grupperings-blokken med `<ModulListe>`. Behold "Trenger oppmerksomhet"- og "Pinnede"-stripene synlige i begge modus.
8. **Tester** — Legg til en enkel test som verifiserer at toggle endrer URL og at `tabell-moduler` rendres i liste-modus. Behold eksisterende route-test.

## Relevant files
- `client/src/pages/admin/_shell/matrixcore/Moduler.tsx`
- `client/src/pages/admin/_shell/shared/_shell.tsx`
- `client/src/hooks/useModuleHealth.ts`
