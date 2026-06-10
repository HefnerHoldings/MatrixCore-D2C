# Moduler-siden: kort-forenkling, layout-konsolidering, A–O-farger

## What & Why
Etter forrige redesign har siden tre parallelle navigasjons-systemer som konkurrerer (backend A–O øverst, tilstand-stripe i midten, kategori-chips i filter-baren), backend A–O-kortene har fortsatt enhetlig violet aksent og samme Sparkles-ikon (follow-up #2942), hub-route-kortene har samme kategori-ikon for alle moduler i kategorien, og hvert kort har 8–11 visuelle elementer. Resultatet er at brukeren må scanne 48+ klikk-mål før et valg og 100+ kort i grid samtidig når intet filter er valgt.

Denne oppgaven gjør tre ting samtidig på samme fil-flate så vi slipper merge-konflikter: forenkler kortet, konsoliderer navigasjonen, og fikser backend-fargene.

## Done looks like
- **Én kategori-navigator** øverst som er både filter og oversikt: rad/sidebar med ikon, navn, antall, og en kompakt tilstand-bar (grønn/gul/grå-andel) pr. kategori. Tilstand-stripe-kortet og kategori-chip-radene fra filter-baren er borte; deres jobb er overtatt av denne ene komponenten.
- **Progressive disclosure som default**: når "Alle" er valgt, vises hver kategori som en sammendragsrad (ikon + navn + antall + tilstand-bar + 3 topp-modul-tittler) som ekspanderer ved klikk. Når en kategori er filtrert, vises kun den i full kort-form. Ekspandering-state speiles i URL (`?aapne=ehandel,marketing`).
- **Trenger oppmerksomhet-stripe** helt øverst: viser inntil 8 moduler med `lastError`, `envOk:false` eller `derivedHealth: "advarsel"` som klikkbare chips. Skjules når lista er tom.
- **Backend A–O-blokken er fjernet som standard-seksjon**. A–O-statusen og ekstra-doku (oppsett, env-vars, avhengigheter) flettes inn på de tilsvarende hub-route-modulene. Hver berørt hub-route-modul får et lite "A"-glyph ved tittelen i tillegg til kategori-aksenten. En liten "Se backend-oversikt"-knapp åpner en drawer/dialog som viser den kuraterte A–O-listen for de som vil ha det.
- **Backend-modulene får riktig kategori-farge**: hver `BackendModul` har et `kategori`-felt som mapper til en av de 16 KATEGORIER, og kortet bruker kategori-aksenten i venstre-kant i stedet for enhetlig violet. Følger #2942.
- **Kortet er komprimert til 4–5 elementer**: lead-glyph (A–O-bokstav for backend-koplede, ellers modul-glyph utledet fra første bokstav/ord i tittel) + tittel + status-prikk + 1-linje beskrivelse + actions. Tag-pills, "Hybrid"-badge og "bygger på N"-tekst flyttes til hover-popover/dialog. Live-helse-raden komprimeres til én linje: `● Aktiv · 4t · Tenant: På` med resten i tooltip.
- **Hub-route-kortene har distinkt glyph** pr. modul (ikke samme kategori-ikon for alle i kategorien). Bruker første bokstav i tittel eller et derivert mini-ikon, og kategori-fargen forblir aksenten.
- Alle eksisterende `data-testid` beholdes der mulig (`card-backend-*`, `card-modul-*`, `btn-aktiver-*`, `btn-aapne-*`, `btn-doku-*`, `filter-kategori-*`, `tilstand-stripe`, `stripe-kategori-*`, `live-pill-*`). Nye elementer får egne testid-er (`needs-attention`, `kategori-row-*`, `kategori-toggle-*`, `glyph-modul-*`).
- Norsk hverdagsspråk, ingen emojis. URL-filter (`?q=`, `?type=`, `?kat=`, `?aapne=`) fortsatt vedlikeholdt.
- `Moduler.routes.test.ts` (3/3) og `npm run typecheck` grønne.

## Out of scope
- Liste-visning (Kort/Liste-toggle) og favoritt-pinning — håndteres av parallell-oppgave.
- Endring av `/api/admin/matrixcore/modules/health`-endepunktet eller cache-invalideringen.
- Endring av `Funksjoner.tsx`-aktiveringsflyten (allerede ferdig i #2936).
- Helt nytt design-system; vi gjenbruker `ACCENTS`, eksisterende kort-komponenter og NerveShell-skallet.

## Steps
1. **Backend-modul-kategorisering** — Legg til et `kategori: string`-felt på `BackendModul`-typen (en av de 16 KATEGORI-id-ene). Fyll inn riktig kategori for hver av A–O i katalogen. Sørg for at samme `kategori` brukes både til aksent-farge på kortet og til hvilken hub-route-blokk modulen flettes inn i.
2. **Flett A–O inn på hub-route-moduler** — Lag en mapping fra A–O-modul → hub-route-modul-id-er som tilhører den. Hub-route-modul får et valgfritt `backendLetter`-glyph som vises ved siden av tittel. Behold A–O-dialogen (oppsett, env-vars, avhengigheter) tilgjengelig via "Detaljer"-knappen som nå sitter på hub-route-kortet når `backendLetter` finnes.
3. **Fjern separat A–O-grid som default-seksjon** — Erstatt med en kompakt "Se backend-oversikt"-knapp i toppen som åpner en drawer/dialog som lister A–O i kuratert rekkefølge.
4. **Trekk ut `ModulKort`-komponenten til egen fil** under `client/src/pages/admin/_shell/matrixcore/ModulKort.tsx`. Same med `BackendLiveHealthRow`. Komprimer kortet (4–5 elementer i hovedvisning, resten i hover/popover). Tags og "bygger på N" flyttes inn i hover-overlay/dialog.
5. **Per-modul glyph** — Lag en utleder som returnerer `{ icon?, text? }` for hver modul (backend-bokstav når satt, ellers første bokstav i tittel eller et derivert glyph). Erstatt dagens kategori-ikon-på-alle-kort.
6. **Kategori-navigator** — Lag én komponent som erstatter både tilstand-stripe-Card og kategori-chip-radene i filter-baren. Inneholder pr. kategori: ikon + navn + antall + tilstand-bar + klikk-filtrering. Visuelt enten en sidebar eller en sticky topp-rad.
7. **Progressive disclosure** — Når `kategoriFilter === "alle"`, render hver kategori som en sammendragsrad (kollapsert) som ekspanderer ved klikk. Speil ekspandert-sett til URL via `?aapne=`. Når en enkelt kategori er filtrert, vis den i full kort-form som i dag.
8. **Trenger oppmerksomhet-stripe** — Aller øverst: en card med inntil 8 chips for moduler med error/env-mangel/advarsel. Klikk på chip åpner modulens dialog eller ruter direkte. Skjul hele card-en når lista er tom.
9. **Kompakt live-helse-rad** — Reduser raden i kortet til én linje: `● Aktiv · 4t · Tenant: På`. Mer detalj (full feilmelding, fullt env-mangler-liste) i `title=`-tooltip eller modul-dialog.
10. **Tester** — Oppdater eksisterende selector-tester der `data-testid` flyttes/fjernes. Behold `card-backend-*` for moduler som fortsatt har dedikert backend-doku (via "Se backend-oversikt"-drawer).

## Relevant files
- `client/src/pages/admin/_shell/matrixcore/Moduler.tsx`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
- `client/src/pages/admin/_shell/matrixcore/Moduler.routes.test.ts`
- `client/src/hooks/useModuleHealth.ts`
- `client/src/pages/admin/_shell/shared/_shell.tsx`
