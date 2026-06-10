# Sider — fjern mockdata, hekt på ekte API

## What & Why
`Sider.tsx` er i dag 100 % hardkodet mock (`sider`, `abTester`, `maler`-arrays) — listen "Sider — alle 28", filter-chips og A/B-tabellen viser oppdiktede tall. Brukeren tror det er ekte. Migrer hele siden til ekte data og hekt opp de døde knappene.

## Done looks like
- "Sider"-listen viser virkelige `pages`/`landing_pages` fra databasen
- Filter-chips (Alle / Hovedsider / Landingssider / Juridiske / Hjelp & FAQ / AI-genererte) filtrerer ekte data og viser ekte antall
- "Visninger 7 d" og "Konvertering" hentes fra eksisterende analytics-aggregat
- "+ Ny side", "⊕ Importer side" og "Rediger →" åpner ekte flyt
- "A/B-tester aktive"-kortet bruker `useExperiments()` (samme som `AbTestOppsetter`), lenker til /admin/innhold/abtest
- "Sidemal-bibliotek" leser fra eksisterende mal-tabell eller blir fjernet hvis ingen tabell finnes
- Tom-tilstand vises når det ikke er sider ennå

## Out of scope
- A/B-test-opprettelse (egen oppgave)
- LandingsBygger-endringer
- Endring av schema for `pages`-tabellen

## Steps
1. **Inventér eksisterende API** — Finn hvilket endepunkt som lister sider/landingssider og analytics for visninger/konvertering. Hvis et felt mangler, utvid eksisterende route i `content-articles`-stilen.
2. **Hook + types** — Legg til `usePages`, `usePageStats`, `usePageTemplates` i `useAdminApi.ts`. Bruk samme React Query-mønster som de andre innhold-hookene.
3. **Migrér Sider.tsx** — Bytt ut alle hardkodede arrays mot hookene. Implementer søk/filter mot ekte data. Legg på loading/empty/error-state.
4. **Hekt opp knapper** — `btn-new-page`, `btn-import-page`, `btn-edit-page-{i}`, `btn-all-ab-tests`, `btn-browse-templates` får ekte onClick (navigasjon eller modal).
5. **Tester** — Komponent-test for filter-logikk og en integrasjonstest for det nye endepunktet hvis et nytt opprettes.

## Relevant files
- `client/src/pages/admin/_shell/Sider.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/content-articles.ts`
- `client/src/pages/admin/_shell/AbTestOppsetter.tsx`
