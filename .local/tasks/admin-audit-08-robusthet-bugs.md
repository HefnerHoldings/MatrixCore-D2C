# Robusthet — NaN, race conditions, evig skeleton

## What & Why
Audit avdekket en samling konkrete logikk-feil som gjør at admin-UI
oppfører seg uforutsigbart i kant-tilfeller: visning av "NaN%" i
progress-barer ved tom data, optimistic updates som aldri rulles
tilbake ved 409-feil, race conditions i Stripe-toggles, evig
skeleton-spinner ved 500-feil, drawer-state som henger igjen i
URL-en, og knapper som bare logger til konsollen uten å gjøre noe.

## Done looks like
- `Setup.tsx` viser "—" i progress når `totalSteps === 0` (ingen NaN)
- `AnalyseDashboard` EMQ-score viser "—" når `totalTracked === 0`
- `Abokampanjer.tsx` ruller tilbake optimistic state ved feil
  (TanStack Query `onError`-handler)
- `StripeBetalinger.tsx` toggles bruker `cancelQueries` før mutasjon
  så samtidige klikk ikke skaper inkonsistent UI
- `KundeVerkstedet` viser feil-banner med "Prøv igjen"-knapp
  istedenfor evig skeleton når `/api/admin/customers` returnerer 500
- `useOverlayParam` rydder URL-parameteren ved drawer-bytte og close
- "Submit"-knappen i `VisualJourneyDesktop.tsx:527` kobles til ekte
  mutasjon (eller fjernes hvis usupportert)
- Console.log-onClick i `Anmeldelser.tsx` filtre erstattes med ekte
  state-oppdatering
- "TODO: legg inn ..."-strenger i `ArtikkelEditorFullskjerm.tsx` skjules
  for prod (eller fjernes som dead UI)
- GA4 mutation invalidates riktig query-key
  `["ga4-metrics", ga4Days]` (med samme antall args)

## Out of scope
- Generell error-boundary-arkitektur (separat task hvis ønsket)
- Refaktor av `useOverlayParam` til wouter-native query-state

## Steps
1. **Defensive divisjoner** — Søk etter `Math.round` og `/` i
   beregninger og legg på guard mot 0/NaN. Vis "—" i UI.
2. **Korrekt optimistic-rollback** — `Abokampanjer` og
   `StripeBetalinger` får TanStack Query `onMutate` (cancel queries +
   snapshot), `onError` (rollback), `onSettled` (invalidate).
3. **Feiltilstand i lange lister** — `KundeVerkstedet`,
   `AnalyseDashboard` og lignende får `isError`-grein som viser
   feil-banner med "Prøv igjen"-knapp.
4. **Drawer-URL-hygiene** — Fix `useOverlayParam` så `onClose` setter
   parameter til `undefined` (ikke tom streng), og bytte mellom drawers
   rydder forrige parameter.
5. **Wire opp eller fjern dead onClick** — Submit i `VisualJourneyDesktop`,
   filtre i `Anmeldelser`. TODO-strenger i `ArtikkelEditorFullskjerm`
   fjernes eller skjules bak `dev-only`-flagg.
6. **Riktig query-key-invalidering** — `AnalyseDashboard` GA4-mutasjon
   må invalidere både `["ga4-status"]` og `["ga4-metrics"]`-prefiks
   (TanStack `predicate`-form for prefiks-match).
7. **Hjelp-tour-trigger** — Allerede dekket i task #03, men dobbeltsjekk
   at trigger fra hjelp-knappen virker etter denne taskens endringer.

## Relevant files
- `client/src/pages/admin/_shell/Setup.tsx:177,313`
- `client/src/pages/admin/_shell/AnalyseDashboard.tsx:60-63,146,165,185-188`
- `client/src/pages/admin/_shell/Abokampanjer.tsx:230`
- `client/src/pages/admin/_shell/StripeBetalinger.tsx`
- `client/src/pages/admin/_shell/KundeVerkstedet.tsx`
- `client/src/pages/admin/_shell/useOverlayParam.ts`
- `client/src/pages/admin/_shell/VisualJourneyDesktop.tsx:527`
- `client/src/pages/admin/_shell/Anmeldelser.tsx`
- `client/src/pages/admin/_shell/ArtikkelEditorFullskjerm.tsx:121,192,198,221`
