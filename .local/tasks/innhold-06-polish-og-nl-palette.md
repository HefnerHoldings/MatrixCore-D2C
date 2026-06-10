# Polish — Tema-dedup, ⌘K-palette, confirm-modal, krysslenker

## What & Why
Sluttpolering av hele Innhold-huben:
- `Tema.tsx` og `Temaer.tsx` finnes parallelt — dødskode må bort.
- `/nl-command` finnes på serveren men har ingen UI — bygg ⌘K-palette i NerveShell.
- Native `confirm()` brukes i Autopilot-trigger og pipeline-slett — bryter NerveShell-stil.
- KvalitetsDashboard mangler krysslenke "X artikler ville blitt gated av Autopilot-terskel ≥ N".
- Charts i InnholdsStudio mangler tom-tilstand med CTA.
- i18n-nøkler er auto-genererte og uleselige (`statsneedsReview`, `itemslength`).

Avhenger av at oppgavene for InnholdsStudio-CTAs og backend-utvidelser er ferdige (modal-fundament + nl-command-invalidering må finnes først).

## Done looks like
- Én av Tema/Temaer er slettet, ruten peker på den gjenværende
- ⌘K åpner kommando-palette globalt i admin; aksepterer NL-tekst og POST-er til `/nl-command`
- Confirm-modal komponent erstatter alle `confirm()`-kall i Innhold-huben
- KvalitetsDashboard har "Gated av Autopilot"-banner med antall + lenke
- Volume / types / published-week-charts viser tom-tilstand med "Start pipeline →"-CTA
- 10–15 verste auto-genererte i18n-nøkler er manuelt omdøpt til lesbare nøkler

## Out of scope
- Generell omdøping av alle 500+ i18n-nøkler
- Ny ⌘K-funksjonalitet utenfor Innhold-huben

## Steps
1. **Tema-dedup** — Verifisér hvilken som er aktiv via routes, slett den andre, oppdater eventuelle imports.
2. **⌘K-palette** — Bygg `CommandPalette` i `_shell/`, mount globalt, `kbd`-shortcut, POST til `/nl-command`, vis resultat-handlinger inline.
3. **Confirm-modal** — Lag `useConfirm()`-hook + komponent, erstatt `confirm()`-kall i `InnholdsAutomatikk` og InnholdsStudio.
4. **Krysslenke kvalitet→autopilot** — Bruk Autopilot-config sin `qualityGateThreshold` til å vise gated-antall i KvalitetsDashboard.
5. **Tom-tilstander** — Legg til `<EmptyChart />` for de tre InnholdsStudio-chartene.
6. **i18n-rensing** — Identifisér og omdøp 10–15 verste nøkler; oppdater nb.json/en.json + alle call-sites.

## Relevant files
- `client/src/pages/admin/_shell/Tema.tsx`
- `client/src/pages/admin/_shell/Temaer.tsx`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_shell/InnholdsStudio.tsx`
- `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx`
- `client/src/pages/admin/_shell/KvalitetsDashboard.tsx`
- `client/src/locales/nb.json`
- `client/src/locales/en.json`
