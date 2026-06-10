# Re-do admin i18n cleanup safely

## What & Why
Task #1732 ("Reduce hardcoded Norwegian text in admin components to zero") brukte et regex-basert migrasjonsskript som ødela kildekoden i 27 filer på tegnnivå — `t("ns:key")`-kall ble klippet inn midt i strenger og identifikatorer (f.eks. `"text-stone-700t(\"trackingTab:...\")"` og `() =>{"void onSave(...)} className=...">Lagre"}`). Filene ble gjenopprettet fra commit før Task #1732, men det betyr også at all i18n-progresjon i de filene er borte. Vi trenger en trygg ny gjennomgang som ikke bruker det samme ødelagte skriptet.

## Done looks like
- Admin-komponentene er gradvis migrert til `useTranslation()` uten at det introduseres syntaksfeil.
- `scripts/i18n-lint.mjs` (eller hva linteren heter) viser nedgang i hardkodet norsk uten regresjoner.
- Appen bygger og admin-sider laster uten runtime- eller syntaks-feil etter migrasjonen.

## Out of scope
- Selve linter-skriptet (det fungerer som det skal — det var bare migrasjons-/auto-fix-skriptet som var ødelagt).
- Storefront-tekster.
- Endringer i `nb.json`/`en.json` utover det som trengs for nye nøkler.

## Steps
1. **Identifiser regex-skriptet som ødela ting** — Finn migrasjonsverktøyet brukt i Task #1732 (sannsynligvis under `scripts/` eller `tools/`) og dokumenter feilmønstrene (klipping inn i strenger/identifikatorer). Skriptet skal ikke kjøres på nytt.
2. **Velg trygg strategi** — Enten (a) skriv et nytt AST-basert migrasjonsverktøy (TypeScript-compiler API eller jscodeshift) som kun erstatter hele JSX-tekstnoder og hele attributtverdier, ELLER (b) gjør migrasjonen manuelt fil-for-fil i små batcher med kompilering mellom hver.
3. **Migrer i små grupper** — 5–10 filer om gangen, kjør `npm run typecheck` og last admin-sidene etter hver batch for å fange feil tidlig.
4. **Oppdater nb.json/en.json** — Legg til nye nøkler, unngå duplikater (Task `5e611e58` fjernet sist).

## Relevant files
- `client/src/i18n/locales/nb.json`
- `client/src/i18n/locales/en.json`
- `scripts/check-admin-no-hardcoded-norwegian.mjs`
- `scripts/run-tests.sh`
- De 27 filene gjenopprettet fra `8da014ba^` (alle under `client/src/components/admin/` og `client/src/pages/admin/_shell/`)
