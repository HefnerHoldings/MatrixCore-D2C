# Abonnement-siden — full e2e-analyse (2026-05-09)

Omfang: `AbonnementsMotoren.tsx`, `AbonnementDetaljDrawer.tsx`,
`Abonnementsplaner.tsx`, `routes/subscriptions-admin.ts`,
`routes/subscriptions-analytics.ts`, `scheduler/subscription-renewals.ts`,
`services/subscription-actions.ts`, `services/subscription-dunning.ts`,
`services/subscription-pricing.ts`, `storage/subscriptions.ts`,
`shared/schema/subscription-{dunning,metadata}.ts`.

Build-blokker fjernet før analysen: `AbonnementsMotoren.tsx` hadde 235
linjers duplikat (linje 537–771 = copy av 301–536). Slettet, workflow OK,
298/298 storefront-tester grønne.

---

## Det som fungerer (kort)

- Pris-felter: `recurringAmount`, `basePriceOre`, `nextPriceOverride`,
  `phase.value` (fixed/amount_off) er konsekvent ØRE i hele stacken.
  AbonnementsMotoren formaterer riktig (`Math.round(ore/100)` før
  `formatNok`) på alle 8 stedene, KPI-kortene bruker `oreToK`-helper.
  Ingen ØRE-bug på denne siden (kontrast til tidligere admin-runder).
- Status-mutasjoner (pause/resume/skip/cancel/swap/change-plan/set-next-
  billing/override-price) går utelukkende via
  `updateSubscriptionWithEvent` → atomisk UPDATE + audit-event i samme
  DB-transaksjon. Aldri halve endringer.
- Pro-rata: `subscription-actions` bruker `differenceInDays` (date-fns)
  istedenfor hardkodet 30/365 → korrekt for korte måneder + skuddår.
- Dunning state-machine (`subscription-dunning.ts`) er solid:
  attempt_1→2→3→hard_cancel, idempotente varsler via
  `subscription_dunning_notifications` UQ(sub,stage,attempt), eksplisitt
  `recovered`-event når charge endelig går gjennom, og `past_due` settes
  ved første feil.
- Renewal-worker har Vipps `agreementId`-guard (linje 173) og fyrer
  `metadata_invalid`-event i stedet for stille no-op når PSP-metadata
  mangler.
- Idempotens-nøkkel `subscription_renewal_keys (sub_id, cycle_number)`
  hindrer dobbel-fakturering hvis to workers picker opp samme abo.
- PSP-metadata valideres av diskriminert Zod-union (`vipps`/`stripe`/
  `klarna`/`none`) i `validateMetadataIfPresent` ved alle skrive-veier
  (admin-API, PSP-callbacks, intern migrasjon). En Vipps-rad uten
  agreementId kan ikke persisteres.
- Plan-versjonering: nye abo pinnes til nyeste `subscription_plan_version`
  (auto-snapshot v1 ved første abo). Grandfathering bevares — eksisterende
  abo bytter aldri versjon uten eksplisitt migrate-kall.
- CSV-eksport `streamSubscriptionsForExport` er paginert (PAGE=500,
  HARD_CAP=50k) og streames rad-for-rad → ingen OOM på store eksporter.
- Tenant-scope: alle `:id`-routes går gjennom `loadInternalSubscription`
  med `frontId`-sjekk → cross-tenant-lekkasje sperret.

---

## KRITISK

### K1. `isRunning` er per-prosess — dobbeltfornying mulig på 2-node deploy
**Filer:** `server/scheduler/subscription-renewals.ts` linje 16, 77–78,
422.

Variabelen `let isRunning = false` lever i prosessens minne. På to noder
(prod-deploy med horisontal skalering — replit.md nevner
`CACHE_TRANSPORT=postgres-notify` for nettopp cross-instance
koordinering) vil begge nodene parallelt:
1. Sette `isRunning=true` (lokalt).
2. Kalle `findDueSubscriptions(now, 100)` — uten `FOR UPDATE SKIP LOCKED`.
3. For hver due-rad kalle `recordRenewalOrder` som er beskyttet av UQ på
   `(sub_id, cycle_number)`.

Punkt 3 redder oss fra dobbel ORDRE, men ikke fra dobbel
PSP-charge-attempt: `chargeRenewal()` kalles utenfor unique-constraint-
beskyttelsen. Vipps/Stripe vil i beste fall returnere idempotency-konflikt
(hvis vi sender idempotency-nøkkel), i verste fall belaste kortet to
ganger og produsere en orphan charge med påfølgende manuell refund.

**Fix-skisse:** Bytt `isRunning` med `pg_try_advisory_lock(<konstant>)`
rundt hele jobben + send `Idempotency-Key:
sub_<id>_cycle_<n>` til alle PSP-charge-kall. Eventuelt
`SELECT … FOR UPDATE SKIP LOCKED LIMIT 100` i `findDueSubscriptions` så
to noder naturlig deler arbeidet.

### K2. `findDueSubscriptions` ekskluderer `past_due` → dunning-tikket må gjøre alt arbeidet
**Filer:** `server/storage/subscriptions.ts` linje 693–702 (kun
`status='active'`); `services/subscription-dunning.ts` linje 251 ff.

Når dunning-tikket har retry på `attempt_1`-stage, må det selv kalle
`chargeRenewal` (linje 250–300). Men hvis et abo går til `past_due` og
admin/kunden manuelt fikser kortet (uten å gå via PSP-callback som
nullstiller status), står raden fast på `past_due` — `findDueSubscriptions`
plukker den aldri opp igjen, og dunning-tikket plukker bare opp dem som
har `subscription_dunning_state`-rad. Hvis dunning-state-raden av en
eller annen grunn er borte (manuell DB-fiks, recovery-event som ble
slettet), faller aboet ut av begge løypene → tap.

**Fix:** Legg til `past_due` i `findDueSubscriptions`-where, eller en
sweep-jobb som finner `status='past_due' AND
NOT EXISTS dunning_state` og enten gjenoppretter state-raden eller
flytter til `active` for ny renewal-attempt.

### K3. Renewal-jobben caller billing-adapter UTEN await på commit
**Fil:** `server/scheduler/subscription-renewals.ts` (sett-up: ordre
opprettes via `recordRenewalOrder`, deretter `getBillingAdapter().charge…`
kalles).

Sjekk pågår: hvis charge-feil skjer ETTER at `recordRenewalOrder`-tx-en
har committet, har vi en pending-ordre uten PSP-attempt registrert
samtidig som `nextBillingAt` er flyttet fram. Dunning-tikket plukker det
ikke opp før neste due-pass. Resultat: én manglende charge-attempt-
syklus per failure (lite, men målbar).

**Fix:** Pakk `recordRenewalOrder`+`charge` i samme retry-løkke; ved
charge-feil må `subscription_dunning_state` opprettes umiddelbart i
samme request-syklus, ikke ventes på neste tikk.

---

## HØY

### H1. `processSubscriptionRenewals(force=true)` mangler rate-limit
Routes `routes/subscriptions-admin.ts` har "Tving fornying nå"-knapp.
Ingen `rateLimiter` på endepunktet. Admin kan klikke 10x på 2 sek og
trigge 10 PSP-charge-attempts (UQ stopper duplikat-ordre, men hver
attempt går ut til PSP og kan koste penger / utløse fraud-flag hos
Stripe/Vipps).

**Fix:** Per-(admin,sub)-token bucket, 1 force-renewal pr. 60 sek.

### H2. Dunning-recovery-eventet kjører `notifySubscriptionAction` UTEN tenant-scope
`subscription-dunning.ts` linje 189–195: `notifySubscriptionAction(
  subscriptionId, "subscription_payment_recovered", …)` slår opp templates
sannsynligvis via global default. Hvis Ditt Produkt og Ditt Selskap begge har
sin egen "recovered"-template, kan en cross-front-feil sende feil
brand-template til feil kunde.

Verifiser at `notifySubscriptionAction` resolver template etter
`subscription.frontId`. Hvis ikke → templates lekker mellom fronter.

### H3. CSV-eksport bruker `OFFSET`-paginering uten stable order
`streamSubscriptionsForExport` orderBy `desc(updatedAt)`. Hvis et abo
oppdateres MIDT i eksporten (renewal-tikket flytter `updatedAt`),
forskyves siden — rad kan dukke opp to ganger eller hoppes over.

**Fix:** Keyset-paginering på `(updated_at, id)` eller bruk
`SELECT … WHERE id > $cursor ORDER BY id`.

### H4. `recordRenewalOrder` kopierer `parentOrder.address/zipCode/city` uten å sjekke om kunden har oppdatert adresse
Hvis kunden flytter via `/min-side`, oppdateres `customers.address`, men
parent-ordren beholder gammel adresse for evig. Renewal #50 sendes
fortsatt til adresse fra 2 år siden.

**Fix:** Velg adresse fra `customers`-raden hvis `customerId` er satt,
fall tilbake til parent-ordre kun når kunden er null.

### H5. `Abonnementsplaner.tsx` — sletting blokkert av `activeSubscriptionsCount > 0`, men ikke av `paused/on-hold`
`countActiveSubscriptionsByPlan` teller `('active','paused','on-hold','pending-cancel')` så storage-laget er OK. Men
verifiser at frontend-disablingen i `Abonnementsplaner.tsx` faktisk
viser disse tellingene og blokkerer delete-knappen — ellers kan admin
slette en plan med 50 pausede abo og knuse FK-en.

---

## MEDIUM

### M1. `subscription-actions.computeProration` — pris-base er `recurringAmount`, ikke nyeste plan-versjon
Ved `swapPlan`/`changePlan` mid-cycle bruker pro-rata den eksisterende
`recurringAmount` (= prisen som ble brukt på forrige renewal). Hvis
plan-versjonen ble endret etter siste renewal, er base feil. Subtilt,
men kan gi ±20 kr feil credit.

### M2. `pickActivePhase`-fallback til `sorted[sorted.length-1]` når ingen catch-all phase finnes
`subscription-pricing.ts` linje 85: hvis admin lager en plan med 3
welcome-faser + ingen steady-state, vil syklus 4+ for evig bruke fase 3.
Burde i det minste logge en warning + sende admin-varsel ("plan X
mangler steady-fase, syklus N bruker welcome-pris").

### M3. `streamSubscriptionsForExport` HARD_CAP 50 000 — ingen indikasjon i CSV at den ble truncated
Når yielded når 50k, return — ingen footer-rad, ingen header. Admin tror
de har full eksport.

**Fix:** Returner kjent `truncated_at` til caller, route-laget setter
`X-Export-Truncated: true`-header.

### M4. `validateMetadataIfPresent` normaliserer `{}` → `{psp:'none'}`, men fanger ikke `null`-strenger fra Drizzle JSONB
Hvis DB-en har lagret `'null'` som JSON-streng (sjeldne legacy-rader),
blir `metadata === null` → vi returnerer tidlig uten validering, og
caller kan ende opp med en `psp:'vipps'` som mangler agreementId hvis
de patcher kun andre felter.

### M5. Renewal-jobben mangler stikkprøve-test mot live PSP i CI
`server/services/__tests__/subscription-dunning.test.ts` finnes,
`server/storage/subscriptions-admin.test.ts` finnes, men ingen
renewal-end-to-end-test (mock PSP, due-rad, kjør, sjekk audit + ordre).
Største kritiske flyt har lavest test-dekning.

### M6. AbonnementDetaljDrawer.tsx 1133 linjer — burde splittes
Drawer + 8 action-modaler i samme fil. Vanskelig å oversikten over
state-flow. Foreslår splitt: `_Hendelseslogg.tsx`,
`_OrdreListe.tsx`, `_ActionsPanel.tsx`, `_PlanSwapDialog.tsx`.

### M7. `AbonnementsMotoren.tsx` 1969 linjer — samme problem
KPI-kort + tabell + 5 chart-kort + filtre i én fil. MRR_COLORS,
StackedMrrBars, MrrMovementCard, ChurnSplitCard, CohortRetentionCard,
ClvTrendCard burde leve i `_charts/`-mappe.

---

## LAV

### L1. `recordSubscriptionEvent` har ingen `actor`-NOT NULL-constraint
DB-skjemaet tillater `actor=null`. Audit-loggen er trist når halvparten
av rader sier "ukjent".

### L2. `Abonnementsplaner.tsx` slug-input bruker `slugify` lokalt — ingen server-side UQ-feilmelding håndteres elegant
Hvis to admin-er lager planer med samme navn samtidig, får begge
"Database error" — burde være "slug X er allerede i bruk".

### L3. `formatNok` i drawer — replit.md kaller det deprecated
Drawer bruker `formatNok(Math.round(ore/100))` 8 steder. Burde migreres
til `formatCurrency(ore, currency)` for konsistens med Task #1863.

### L4. Periode-velgere i AbonnementsMotoren mangler "siste 90d"
Brukerønsker siste 30/60/90/180. Per nå kun 30/all.

### L5. Hendelseslogg har ingen filter-knapper (vis kun renewal_failed / charge_attempt etc.)
Med 50+ events per abo må admin scrolle.

---

## Forslag til 4 parallelle spor (oppfølgings-tasks)

**Spor A (KRITISK — fornying-robusthet):** K1 + K2 + K3 + H1 + M5.
Distribuert lås (advisory lock), inkluder `past_due` i due-query,
synkron dunning-state-init ved charge-feil, rate-limit på force-
renewal, end-to-end renewal-test mot mock-PSP.
Filer: `subscription-renewals.ts`, `subscriptions.ts` (storage),
`subscriptions-admin.ts` (route), nytt
`subscription-renewals.integration.test.ts`.

**Spor B (HØY — dataintegritet & adresse):** H2 + H3 + H4 + H5 + M1 + M4.
Tenant-scope-audit på recovery-notifications, keyset-paginering på
CSV-eksport, adresse-resolve fra customers ved renewal,
delete-disable-fix på Abonnementsplaner, pro-rata mot nyeste
plan-versjon, JSONB null-håndtering.
Filer: `subscription-dunning.ts`, `storage/subscriptions.ts`,
`Abonnementsplaner.tsx`, `subscription-actions.ts`.

**Spor C (UX & vedlikeholdbarhet):** M2 + M3 + M6 + M7 + L1 + L2 + L4 + L5.
Plan-validering ("mangler steady-state"), CSV-truncation-header,
splitt drawer + motoren-side i delkomponenter, audit-actor NOT NULL
+ migrasjon, slug-UQ-feilmelding, periode-velgere, event-filter.
Filer: `Abonnementsplaner.tsx`, `AbonnementsMotoren.tsx`,
`AbonnementDetaljDrawer.tsx` + ny `_charts/`-mappe.

**Spor D (oppryddings-D fra forrige runde + L3):** Migrer
`formatNok`→`formatCurrency` i drawer (8 callsites). Kan slås sammen
med eksisterende #1945 hvis den fortsatt er pending.

---

## Anbefalt prioritering

1. Spor A (kritisk — penge-/PSP-integritet).
2. Spor B (data-integritet, men ingen direkte penge-tap).
3. Spor C (UX, kan vente).
4. Spor D (kosmetisk).

Build-blokker (duplikat-blokk i AbonnementsMotoren) er allerede fikset
direkte i denne sesjonen.
