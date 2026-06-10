# Abo pris-grunnmur og plan-versjonering

## What & Why
`subscription_plans.base_price` er deklarert som `integer` uten enhets-suffix. Backend-services og kommentarer (`subscription-pricing.ts:47`, `subscription-campaign-resolver.ts:54`) sier feltet er **kroner** (179 = 179 kr). Admin-UI (`Abonnementsplaner.tsx:104,186`) behandler det samtidig som **øre** og deler/multipliserer med 100. Felt-navn `amountOre` i `subscription-pricing.ts:163` forsterker forvirringen. Resultatet er en latent 100x feilfakturerings-bug som vil treffe så snart noen endrer pris i prod, eller når Ditt Selskap går live.

I tillegg har eksisterende abonnementer ingen plan-versjonering: endrer admin `base_price` på en aktiv plan, blir alle kunder omfakturert ved neste renewal uten varsel, uten godkjenning, uten audit. Det er forretnings-kritisk for grandfathering og lovbestemt prisendrings-varsling.

Saken rydder enheten og innfører plan-versjonering i én operasjon for å unngå dobbel migrasjon.

## Done looks like
- `subscription_plans.base_price_ore` (omdøpt fra `base_price`) er offisielt øre i hele kodebasen. Alle kommentarer som sa "kroner" er rettet.
- Alle pricing-/resolver-/renewals-services regner i øre. Returnerte felt heter `amountOre` konsekvent.
- Admin-UI viser kroner med `formatCurrency(ore, currency)` (samme helper som Ordre-T3) og lagrer øre.
- Ny `subscription_plan_versions`-tabell med immutable snapshot (`base_price_ore`, `phases_snapshot`, `created_at`, `created_by`).
- `subscriptions.plan_version_id` peker til frosset versjon. Ny abo får nyeste versjon; eksisterende abo beholder sin.
- Plan-editor viser tydelig: "Endring lager ny versjon. Eksisterende abo: behold gammel pris (grandfather) eller migrer til ny ved neste fornying (krever 30 d varsel)."
- Migrasjons-test som verifiserer at eksisterende rader ikke endres i verdi (de er allerede øre — det er kommentarene som lyver).
- Kunder med ny pris får e-post 30 dager før neste fornying (re-bruker dunning-malsystemet fra A2 hvis tilgjengelig, ellers stub).

## Out of scope
- Selve dunning-state-maskinen (egen sak A2).
- Bulk-migrering av historiske abo til nye versjoner (admin-utløst per versjon, ikke automatisk).
- Multi-valuta-konvertering.

## Steps
1. **Skjema-rydding** — Rename `base_price` → `base_price_ore` via direkte `ALTER TABLE` (Drizzle blokkerer rename). Opprett `subscription_plan_versions` med snapshot-felt og `subscriptions.plan_version_id`-FK.
2. **Backfill** — Lag versjon 1 for hver eksisterende plan; sett `subscriptions.plan_version_id` til den.
3. **Kode-sweep** — Fjern alle "kroner"-kommentarer i pricing/resolver. Søk-erstatt: alle uses av `plan.basePrice` → `plan.basePriceOre`. Rett pricing-aritmetikken (i øre allerede, så kun navne-rydding).
4. **Plan-editor** — Bruk `formatCurrency` for visning, lagre øre. Vis versjon-historikk og diff i editor.
5. **Versjon-flyt** — POST `/api/admin/subscription-plans/:id/versions` lager ny versjon. Modal i UI som spør "Eksisterende abo: behold (grandfather) / migrer ved neste fornying (krever 30d varsel)".
6. **Renewal-resolver** — Endre `subscription-renewals.ts` til å lese pris fra `plan_version_id` i stedet for `plan_id` direkte.
7. **Pris-varsel** — Når en plan-versjon migrerer eksisterende abo, kø e-post 30 d før første fornying med ny pris.
8. **Migrasjons-test + snapshot-test** — Verifiser at eksisterende abo viser korrekt pris før og etter migrasjonen.

## Relevant files
- `shared/schema/orders.ts:104-220`
- `server/services/subscription-pricing.ts`
- `server/services/subscription-campaign-resolver.ts`
- `server/scheduler/subscription-renewals.ts`
- `server/services/subscription-actions.ts`
- `client/src/pages/admin/_shell/Abonnementsplaner.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/subscriptions-admin.ts`
