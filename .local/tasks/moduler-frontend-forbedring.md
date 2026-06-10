# Moduler-side: visuell og funksjonell forbedring

## What & Why
`/admin/matrixcore/moduler` er i dag vanskelig å lese: alle kortene ser like ut (samme farger, samme typografi, ingen kategori-identitet), "Aktiver"-knappen leder til en side som ikke bryr seg om query-paramet, filter-state forsvinner ved refresh, og avhengighet-grafen mellom backend-moduler vises ikke visuelt. Denne oppgaven gjør siden raskere å scanne, kobler aktiverings-flyten skikkelig, og slår sammen de to ulike kort-stilene (backend A–O og hub-route-kortene) til én konsistent komponent.

## Done looks like
- Hver kategori har egen aksent-farge og ikon som vises på kort, kategori-overskrift og kategori-chip når den er aktiv.
- Backend-moduler A–O og auto-genererte hub-route-moduler bruker én og samme kort-komponent med konsistent typografi, padding og knappestil.
- Status-indikator er en farget prikk + label på venstre side, lett synlig under scanning (ikke 9px-tekst i hjørnet).
- 16 kategori-chips er gruppert i to rader eller flyttet inn i en popover/dropdown så filter-baren ikke blir et grått tape.
- "Aktiver"-knappen på en backend-modul leder til Funksjoner-siden og scroller/highlighter den valgte funksjons-bryteren (basert på `?modul=`).
- Søk, type-filter og kategori-filter speiles i URL slik at refresh og deling av lenker beholder filtret.
- Når man hover på et kort med avhengigheter, dimmes alt unntatt forutsetningene; det blir også vist en "blokkert av X"-varsel hvis X har status "Ikke startet".
- De fem grå stat-kortene er erstattet av én "tilstand-stripe" pr. kategori (grønn/gul/grå andel av levert/delvis/ikke startet) som gir mer handlingsbar info per blokk.
- Siden bruker live helse-data fra `/api/admin/matrixcore/modules/health` (egen oppgave leverer endepunktet); UI degraderer pent til "ukjent" hvis endepunktet returnerer 404 eller feil.
- Alle interaktive elementer beholder eller får `data-testid`. Norsk hverdagsspråk, ingen emojis.

## Out of scope
- Selve helse-endepunktet (`/api/admin/matrixcore/modules/health`) — leveres av parallell-oppgave.
- Endring av `Funksjoner.tsx` ut over å lese `?modul=`-param og scrolle/highlighte riktig toggle.
- Per-tenant aktivering/deaktivering fra denne siden (kun visning av tilstand fra hook-en).

## Steps
1. **Kategori-system** — Utvid `KATEGORIER` med `accent` (Tailwind-fargenavn fra eksisterende `ACCENTS`-palett i shell-en) og `icon` (lucide-react). Vurder å redusere fra 16 til 8–10 toppnivå-kategorier med under-tags, eller behold 16 og gruppere chips i to rader.
2. **Felles `ModulKort`-komponent** — Lag én komponent som erstatter både `BackendModulKort` og det inline hub-route-kortet. Tar lead-glyph (bokstav A–O eller kategori-ikon), tittel, kategori, status (valgfri), type, beskrivelse, tags, actions. Bruker venstre `border-l-4` i kategori-fargen og status-prikk med label venstrejustert.
3. **Tilstand-stripe** — Erstatt de fem stat-kortene med en horisontal bar pr. kategori som viser fordeling levert/delvis/ikke startet (basert på backend-modul-data + valgfri helse-hook).
4. **Filter-bar** — Gruppér 16 kategori-chips i to rader eller bytt til popover, og legg type+søk+kategori-filter i URL via `wouter` location.
5. **Aktiver-flyt** — Les `?modul=` i `Funksjoner.tsx`, scroll til + highlight riktig toggle. Behold knappetekst "Aktiver" og fjern villedende fallback.
6. **Avhengighet-overlay** — På hover av kort med `avhengerAv`, dimm uvedkommende kort og marker forutsetningene; vis en "blokkert av X"-merkelapp på kort som har avhengighet med status "Ikke startet".
7. **Helse-hook (frontend-side)** — Lag `useModuleHealth.ts` som henter `/api/admin/matrixcore/modules/health` med React Query, returnerer `{ moduleId → { lastRunAt, lastError, envOk } }`, og degraderer til tom map ved 404/feil så siden ikke krasjer hvis endepunktet ikke er deployet ennå.
8. **Tester** — Sørg for at unit-tester på `ALLE_MODULER` (rute-validering) fortsatt passerer; oppdater eksisterende selector-tester om `data-testid` endrer seg.

## Relevant files
- `client/src/pages/admin/_shell/matrixcore/Moduler.tsx`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
- `client/src/pages/admin/_shell/matrixcore/Funksjoner.tsx`
- `client/src/pages/admin/_shell/shared/_shell.tsx`
- `client/src/pages/admin/_routes.ts`
