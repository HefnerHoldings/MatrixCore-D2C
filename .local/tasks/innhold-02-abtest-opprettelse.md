# A/B-test-opprettelse — gjør modalen funksjonell

## What & Why
`AbTestOppsetterOverlay` har `defaultValue`-felter (utvalg, kjøretid, signifikans) og en "Start test"-knapp uten `onClick`. Brukeren kan ikke faktisk opprette et eksperiment fra hubben — listen er ekte, men opprettelsen er fasade.

## Done looks like
- Modalen er en kontrollert form med Zod-validering på klient
- Variant A/B, måling, min utvalg, kjøretid og signifikans lagres til `experiments`-tabellen
- POST `/api/admin/experiments` (eller eksisterende route) opprettes/utvides for å ta imot disse feltene
- Suksess: modal lukker, liste invalideres, det nye eksperimentet vises
- Feil: inline feilmelding i modalen

## Out of scope
- Variant-rendering på storefront
- Statistisk avgjørelse-logikk (eksisterer allerede)

## Steps
1. **Sjekk eksisterende eksperiment-route** — Avklar om create-endepunktet finnes; hvis ikke, lag det med `requireAdmin` + `mutationLimit`.
2. **Form i modalen** — Erstatt `defaultValue` med React-state, valider med Zod, vis feltspesifikke feilmeldinger.
3. **Hook** — Legg til `useCreateExperiment` med invalidering av `useExperiments`-keyen.
4. **Wiring** — `btn-start-test` POST-er, lukker overlay og toaster suksess.
5. **Test** — Integrasjonstest: POST returnerer 201 og rad finnes i `experiments`-tabellen.

## Relevant files
- `client/src/pages/admin/_shell/AbTestOppsetter.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/` (finn eksperiment-routen)
- `shared/schema/` (experiments-skjema)
