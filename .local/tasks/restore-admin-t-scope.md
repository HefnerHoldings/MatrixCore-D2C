# Gjenopprett `const { t } = useTranslation()` i 145 admin-komponenter

## Bakgrunn
Task #1732 sitt regex-skript byttet ut hardkodede norske tekster med `t("ns:key")`-kall i 272 filer, men la **ikke** alltid inn `const { t } = useTranslation();` i komponent-scope. Reverten i tidligere oppgave fanget bare syntaksfeilene (klippet kode), ikke disse "syntaktisk gyldige men referanseløse" `t`-kallene. Resultat:

- **145 filer** har bare `t(...)`-kall der `t` ikke er i scope (144 har `useTranslation` importert allerede; 1 mangler hele importen).
- **414 bare `t(...)`-kallsteder** totalt på tvers av disse filene.
- Klient-test-suiten har **32 feilende tester i 13 filer** med samme symptom: `ReferenceError: t is not defined`.
- Reelle sider som vil krasje når de monteres med relevant data-state (bekreftet eksempler: `KommandoPalett.tsx:560`, `RapportBygger.tsx:719`, `InnholdsStudio.tsx:936`, `client/src/components/admin/MarketingTab.tsx`, `Annonser.tsx`, m.fl.).

Server, mockup-sandbox, storefront og selve i18n-baseline (2988/2998) er allerede grønne — denne oppgaven gjelder kun klient-scope-feilen.

## Done looks like
- Alle 145 filer har `const { t } = useTranslation();` i riktig scope (én gang per komponent som faktisk bruker `t`).
- `bash scripts/run-tests.sh` fullfører klient-suiten med 0 `ReferenceError: t is not defined`-feil.
- `npm run typecheck` passerer.
- `/admin`-sidene som krasjet (Kommandopalett, Rapport-bygger, Innholds-studio, Markedsføring-tab, Annonser, ...) laster uten `Invalid hook call`/`t is not defined` i browser-konsollen.
- i18n-lint-baseline forblir lik eller går ned (ikke opp).

## Out of scope
- Selve oversettelsene i `nb.json`/`en.json` (hvis en `t("ns:key")`-nøkkel mangler i locale-filen vil den rendre som råtekst-nøkkel — det er en kosmetisk regresjon, ikke en krasj, og skal håndteres av en separat i18n-progresjons-task).
- Re-skriving av åpenbart ødelagte regex-genererte nøkler (f.eks. `rapportBygger:ingenValgBrukerDefaultManifestrowdefaultco`). De skal beholdes som-er foreløpig så `t()`-kallet ikke krasjer; opprydding av nøkkel-navn er separat.
- Storefront-, server- eller mockup-sandbox-kode.
- De 127 filene som allerede HAR `const { t } = useTranslation()` riktig destrukturert.
- De PROPOSED-tasks #1750 (fortsette i18n-migrering) og #1751 (fikse oversatte test-IDer) — egne oppgaver.

## Steps

### 1) Identifiser presis liste (forventet 145 filer)
```bash
for f in $(rg -l "\bt\(\"" client/src/pages/admin/_shell/ client/src/components/admin/); do
  if ! grep -qE "const \{[^}]*\bt\b[^}]*\} = useTranslation" "$f"; then
    echo "$f"
  fi
done > /tmp/files-needing-t-scope.txt
```

### 2) Klassifiser per fil
For hver fil i listen, finn ut:
- Hvilke(n) komponent(er) inneholder bare `t(...)`-kallet?
- Har komponenten allerede `const { t } = useTranslation()` i en annen scope (f.eks. annen funksjon i samme fil)?
- Mangler `import { useTranslation } from "react-i18next"` (gjelder kun 1 fil per scope-tellingen — sannsynligvis test-fil).

### 3) Mekanisk fiks i batcher (10–20 filer per batch)
For hver komponent som har bare `t(...)` uten destruert `t`:
- Legg til `const { t } = useTranslation();` som første linje inne i komponent-funksjonen (etter andre hooks-importer hvis det allerede er hook-kall der; ellers helt øverst i komponent-body).
- **Kritisk:** Aldri legg `t`-destrukturering utenfor en React-funksjonskomponent. Hvis `t(...)` er kalt i en hjelpefunksjon på modul-nivå, må enten:
  (a) hjelpefunksjonen ta `t` som parameter, ELLER
  (b) `t(...)`-kallet flyttes inn i komponenten som bruker den.
- Etter hver batch: `npm run typecheck` + last 2–3 av sidene i admin-preview for å fange feil tidlig.

### 4) Manuell verifikasjon av hot-paths
Etter alle batcher, åpne disse sidene manuelt (de var enten i krasj-loggen eller dekker mye av endringen):
- `/admin` (TilfredshetWidget, allerede fikset — verifiser at den ikke regreserer)
- `/admin/matrixcore/aktivitet`
- `/admin/nettbutikk/produkter`
- `/admin/marked/annonser`
- `/admin/innhold/studio`
- `/admin/koblinger/integrasjoner`
- Kommandopaletten (Cmd/Ctrl+K) — den krasjet i tester og er global

### 5) Re-kjør hele test-suiten
- `bash scripts/run-tests.sh` skal være grønn end-to-end.
- Spesifikt: 13 test-filene som var rød skal nå være grønne (KommandoPalett.favorite-reorder, RapportBygger.filter-editor, m.fl.).

### 6) Dokumenter i `replit.md` Gotchas
Legg til en kort Gotcha om at hvis du ser `ReferenceError: t is not defined`, sjekk om komponenten mangler `const { t } = useTranslation()` i sin egen scope — Task #1732-mønsteret fra historien.

## Relevant files
- 145 admin-filer (full liste genereres i Step 1)
- Mest sannsynlig høy-impact:
  - `client/src/pages/admin/_shell/KommandoPalett.tsx`
  - `client/src/pages/admin/_shell/RapportBygger.tsx`
  - `client/src/pages/admin/_shell/InnholdsStudio.tsx`
  - `client/src/pages/admin/_shell/Annonser.tsx`
  - `client/src/components/admin/MarketingTab.tsx`
  - `client/src/components/admin/CommandChat.tsx`
  - `client/src/pages/admin/_shell/integrasjoner/PayloadBlock.tsx`
- Test-runner: `scripts/run-tests.sh`
- Lint: `scripts/check-admin-no-hardcoded-norwegian.mjs`, `scripts/check-admin-i18n.mjs`
- Karantenert (skal IKKE re-kjøres): `scripts/.quarantined-broken-i18n-migrators/`

## Avhengigheter
- Ingen avhengighet av PROPOSED-tasks #1750/#1751 — kan kjøres uavhengig og bør gjøres før dem siden krasj-fiks går foran videre i18n-arbeid.
