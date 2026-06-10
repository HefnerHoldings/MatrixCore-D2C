# Interne abonnementer — plan-editor med faser og lojalitetsnivåer

## Mål
I dag finnes endepunkter for å opprette/redigere `subscription_plans` med tilhørende `subscription_plan_phases` og `loyalty_tiers`, men det finnes ingen UI for det. Plan-redigering må skje via SQL eller API-kall.

## Scope
Bygg en ny side `Abonnementsplaner` under nettbutikk-hub (rute: `/admin/nettbutikk/abo-planer`).

### Liste-view
- Tabell: navn, frekvens, grunnpris, antall faser, antall aktive abonnementer (joinet på `subscriptions.plan_id`), aktiv (boolean toggle).
- "Ny plan"-knapp som åpner editor i create-modus.

### Editor (drawer eller fullskjerm)
1. **Grunninfo**: navn, beskrivelse, frekvens (dag/uke/mnd/år), grunnpris (øre), aktiv (toggle).
2. **Pris-faser** (sortert etter `sequence`):
   - Liste med rader: rekkefølge, antall sykluser, type (`fixed` / `percent_off` / `free`), verdi.
   - "Legg til fase"-knapp.
   - Drag-and-drop for å endre rekkefølge (eller opp/ned-piler).
   - Slett-knapp per fase.
3. **Lojalitetsnivåer**:
   - Liste: minimum-sykluser, rabatt-prosent, label.
   - "Legg til nivå"-knapp.

### Lagring
- Ved "Lagre": send hele plan + faser + tiers i én PATCH/POST. Backend erstatter alle faser/tiers.
- Validering: minst én fase, ingen overlapp i fase-rekkefølge, gyldig prosent (0-100).
- "Slett plan" disabled hvis det finnes aktive abonnementer på planen — vis advarsel med antall.

## Hooks
- `useSubscriptionPlans()` (alle planer)
- `useSubscriptionPlan(id)` (én plan med faser/tiers)
- `useUpsertSubscriptionPlan` (POST eller PATCH avhengig av om id er satt)
- `useDeleteSubscriptionPlan`

## Akseptanse
- Opprette ny plan med 3 faser (gratis 1 syklus, 50% rabatt 2 sykluser, full pris) → vises i listen og kan velges av en abo via change-plan.
- Endre fase-rekkefølge → reflekteres i database.
- Slett-forsøk på plan med aktive abos → blokkeres med advarsel.

## Avhenger av
- Ingen (selvstendig). Kan bygges parallelt med abo-admin-01/02.

## Filer som berøres
- `client/src/pages/admin/_shell/Abonnementsplaner.tsx` (ny)
- `client/src/pages/admin/_routes.ts` (ny rute)
- `client/src/pages/admin/_shell/_shell.tsx` (nav-oppføring i nettbutikk-hub)
- `client/src/hooks/useAdminApi.ts`
