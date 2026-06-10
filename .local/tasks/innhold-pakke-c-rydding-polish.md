# Innhold/SEO Pakke C — Rydding og polish

## What & Why
Innhold-hubben har grodd over tid: 18 menypunkter, redundante tabs flere steder, mock-rester i artikkel-editoren, treg AI-forslag-respons, manglende bulk-handling i alt-tekst-katalog og hardkodede placeholder-URLer i A/B-test-oppsetteren som bryter for andre fronter enn Ditt Produkt. Denne pakken er lavere i forretnings-volum men gir umiddelbar visuell og operativ ro for daglige brukere.

## Done looks like
- Sidemenyen i Innhold-hubben har færre, klart grupperte punkter — redundante seksjoner er fjernet eller slått sammen
- Artikkel-editoren har ingen mock-felter eller placeholder-data igjen
- AI-forslag-endepunktet svarer under 1 sekund i 95% av tilfellene (mot ~3–4 sek i dag)
- Alt-tekst-katalogen støtter bulk-redigering: velg flere bilder, oppdater alt-tekst eller la AI generere for alle valgte
- A/B-test-oppsetteren bruker faktiske produkt-URLer fra valgt front, ikke hardkodede `royaltan.no`-eksempler
- Tab-strukturen i Innholds-studio og Artikler er konsolidert — én konvensjon, ikke tre

## Out of scope
- Helt ny visuell identitet for hubben (følger global design-system-arbeid)
- Migrering av e-post/SMS-maler ut av Innhold-hubben (egen vurdering trengs)
- Caching-lag for AI-forslag (egen ytelse-oppgave hvis 95-percentilen ikke nås uten det)

## Steps
1. **Sidemeny-rydding** — Reduser og grupper punktene i `innholdNav`. Følg `.local/tasks/rydd-innhold-sidemeny.md`.
2. **Tab-konsolidering** — Slå sammen redundante tab-navigasjoner. Følg `.local/tasks/clarify-content-tabs.md` og `.local/tasks/unify-content-tabs.md`.
3. **Editor-mocks fjernet** — Rydd ut gjenværende mock-data i artikkel-editoren. Følg `.local/tasks/innhold-04-editor-fjern-mocks.md`.
4. **Backend-ytelse** — Profiler og optimaliser AI-forslag-endepunktet. Følg `.local/tasks/innhold-05-backend-ytelse-suggestions.md`.
5. **Visuell polish** — Norsk farge-palett og finpuss på kritiske skjermer. Følg `.local/tasks/innhold-06-polish-og-nl-palette.md`.
6. **Alt-tekst bulk** — Bygg bulk-velg-og-oppdater-flyt i alt-tekst-katalogen. Multiseleksjon, AI-generering for alle valgte, ett-klikks-publisering.
7. **A/B-test front-bevisst** — Erstatt hardkodede `royaltan.no`-placeholders med dynamiske URLer fra valgt front.
8. **Anmeldelser-video** — Implementer video-upload-flyten i anmeldelses-køen. Følg `.local/tasks/review-video-upload-flow.md`.
9. **Tester** — Smoke-tester per side for å fange regresjoner i hovednavigasjon og bulk-handlinger.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_shell/InnholdsStudio.tsx`
- `client/src/pages/admin/_shell/Artikler.tsx`
- `client/src/pages/admin/_shell/ArtikkelEditorFullskjerm.tsx`
- `client/src/pages/admin/_shell/AltTekstKatalog.tsx`
- `client/src/pages/admin/_shell/AbTestOppsetter.tsx`
- `client/src/pages/admin/_shell/Anmeldelser.tsx`
- `client/src/pages/admin/_shell/AnmeldelseDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/ReviewKo.tsx`
- `client/src/pages/admin/_shell/innholds-studio/`
- `.local/tasks/rydd-innhold-sidemeny.md`
- `.local/tasks/clarify-content-tabs.md`
- `.local/tasks/unify-content-tabs.md`
- `.local/tasks/innhold-04-editor-fjern-mocks.md`
- `.local/tasks/innhold-05-backend-ytelse-suggestions.md`
- `.local/tasks/innhold-06-polish-og-nl-palette.md`
- `.local/tasks/review-video-upload-flow.md`
