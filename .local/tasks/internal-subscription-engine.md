# Internt abonnement-system (v1)

## What & Why
Bygg et internt abonnement-system som eier hele livssyklusen til et abonnement
(plan → første ordre → fornyelser → pause/avslutning) inni denne løsningen,
i stedet for å være en speiling av Woo-abonnement slik dagens
`subscriptions`-tabell er. Hver fornyelse skal opprette en ny ordre i vår
ordretabell, lenket til den opprinnelige ordren via `parent_order_id`, slik at
ordreflyten (fraud, faktura, varsler, Woo-sync) kan brukes uendret. Systemet
skal være fleksibelt nok til å drive både velkomsttilbud, lojalitetsplaner og
ulike sykluser (f.eks. "lever 3 mnd hver 3. mnd"), og være konfigurerbart fra
admin uten kodeendringer.

## Research-sammendrag (kort, fra etablerte system)
Trekker på mønstre fra Recharge, Bold, Shopify Subscriptions, Stripe Billing,
Chargebee og WooCommerce Subscriptions. Felles primitiver vi adopterer:

- **Plan + Subscription er separate objekter.** Planen er malen (produkt,
  pris, syklus, regler). Abonnementet er en konkret kunde-instans med egen
  status, neste forfall og overstyringer.
- **Faser (phases) på plan.** Første N sykluser kan ha egen pris (gratis,
  prosent rabatt, fast pris). Etter det går abonnementet over i "steady
  state". Brukes for velkomsttilbud og kampanjepris.
- **Loyalty tiers basert på antall fullførte fornyelser eller måneder
  aktiv.** Hver tier gir prosentrabatt eller fast rabatt på fremtidige
  ordre. Tier evalueres ved hver fornyelse.
- **Cycle = (frequencyUnit, frequencyValue, quantityPerDelivery).** Skiller
  *hvor ofte* fornyelsen kjører fra *hvor mange enheter* som leveres per
  fornyelse. "3 mnd hver 3. mnd" = frequency 3 mnd, quantity 3.
- **Anchor date / next_billing_at** styres av en daglig scheduler som
  oppretter renewal-ordre når dato er nådd, og rykker fram dato.
- **State machine:** `active`, `paused`, `past_due`, `cancelled`,
  `completed`. Avbestilling kan være `cancel_at_period_end` eller umiddelbar.
- **Pause med dato, skip-next-cycle, manuelt fremrykk** er standard verktøy.
- **Idempotens:** hver planlagt fornyelse har en deterministisk nøkkel
  (`subscriptionId + cycleNumber`) slik at scheduler kan re-kjøres trygt.

## Done looks like
- En admin kan opprette en abonnementsplan med produkt, syklus, leveranse-
  antall per syklus, valgfritt velkomsttilbud (1+ rabatt-faser) og valgfri
  lojalitetstrapp.
- Fra admin (og fra ordreflyten) kan en kunde settes på en plan; det
  opprettes et abonnement med riktig neste-forfallsdato.
- En scheduler oppretter automatisk en ny ordre på forfallsdato. Ordren har
  `parent_order_id` satt til den opprinnelige ordren, har snapshot-pris fra
  prising-motoren, og går gjennom samme fraud/faktura/varsler/Woo-sync som
  vanlige ordre.
- Prismotoren bruker velkomstfase først, deretter steady state, og legger på
  lojalitetsrabatt basert på hvor lenge / hvor mange fornyelser kunden har.
- Admin-sidene viser alle abonnement, status, neste forfall, full historikk
  av fornyelses-ordrene, og lar en pause / hoppe over neste / avslutte /
  endre plan / overstyre neste pris.
- Enkel rapport viser MRR, antall aktive, fornyelses-suksess siste 30 dager
  og churn.
- Eksisterende Woo-baserte abonnement (dagens `subscriptions`-rader)
  fortsetter å vises som før uten å bli rørt; nye abonnement opprettes i den
  interne motoren.

## Out of scope (v1)
- Auto-trekk av kort/Vipps. Renewal-ordre opprettes som vanlige ordre og
  faktureres via eksisterende fakturaflyt. En tydelig
  `BillingAdapter`-grensesnitt skal stubbes ut slik at en fremtidig kort/
  Vipps-integrasjon kan plugges inn senere uten å rive opp motoren.
- Migrering av eksisterende Woo-speilte abonnement inn i den nye motoren
  (egen oppgave senere).
- Endringer i kunde-portal (selvbetjent pause/avslutning for kunden er en
  egen oppgave).
- Bundling på tvers av flere SKU-er (planen er knyttet til ett produkt i v1,
  men datamodellen skal ikke utelukke flere senere).

## Steps
1. **Design-notat.** Skriv et kort design-notat som låser valg fra
   research-sammendraget over: plan/sub-skille, fase-modell, cycle-modell,
   lojalitetsregler, state machine, idempotens-nøkkel og forholdet til Woo-
   speilingen. Notatet legges i `docs/` og er styrende for resten.

2. **Datamodell.** Legg til nye tabeller i `shared/schema/orders.ts`:
   - `subscription_plans` (id, navn, productId, status, defaultCycle JSON,
     createdAt/updatedAt).
   - `subscription_plan_phases` (planId, sequence, kind=`welcome|steady`,
     cycles, priceMode=`free|percent_off|amount_off|fixed_price`, value).
   - `loyalty_tiers` (planId, sequence, threshold (renewals eller dager
     aktiv), discountMode, value).
   - Utvid `subscriptions` med interne felt: `planId`, `sourceOrderId`,
     `cycleFrequencyUnit`, `cycleFrequencyValue`, `quantityPerDelivery`,
     `currentCycleNumber`, `nextBillingAt`, `pausedUntil`,
     `cancelAtPeriodEnd`, `engine` (`woo` | `internal`) for å skille speilte
     fra interne.
   - Legg `parent_order_id` (nullable, self-ref) og `sourceKind`
     (`new|renewal`) på `orders`.
   - Insert-skjemaer (`createInsertSchema` + `.omit`) og typer for alle nye
     tabeller. Husk `text().array()`-syntaks der det trengs.

3. **Storage-grensesnitt.** Utvid `IStorage` i `server/storage/` med CRUD for
   plans/phases/loyalty-tiers, og operasjoner som `createSubscriptionFromOrder`,
   `findDueSubscriptions(now)`, `recordRenewalOrder(subId, orderId)`,
   `pause/resume/skip/cancel`. Implementer mot Drizzle. Fornyelse må kjøres
   i transaksjon (opprett ordre + order_items + oppdater abonnement +
   logg) slik at alt er atomisk.

4. **Prismotor.** En ren funksjon
   `computeRenewalPrice({ plan, phases, loyaltyTiers, subscription, cycleNumber, basePrice })`
   som returnerer `{ unitPrice, quantity, discountBreakdown[] }`. Skal være
   testbar i isolasjon. Velkomstfase tar prioritet, deretter steady state,
   deretter lojalitetsrabatt på toppen. `quantityPerDelivery` multipliseres
   inn i ordrelinjen, ikke i prismotoren.

5. **Scheduler / renewal-worker.** Daglig jobb (cron eller intervall i
   server-prosessen) som henter `findDueSubscriptions(now)` og for hver:
   - Beregner pris via prismotoren.
   - Oppretter ny ordre (status `pending`, `sourceKind=renewal`,
     `parent_order_id` satt) + `order_items` med riktig quantity og
     snapshot-pris.
   - Sender ordren videre i den eksisterende ordreflyten (fraud, faktura,
     Woo-sync, varsler) — ingen særkode for renewals utover taggen.
   - Rykker `nextBillingAt` fram etter cycle-konfig, øker
     `currentCycleNumber`, øker `totalRenewals`.
   - Idempotens: bruk `(subscriptionId, cycleNumber)` som naturlig nøkkel
     for å unngå dobbel-ordre hvis jobben re-kjøres.
   - Skipper abonnement i `paused`/`cancelled` og håndterer `pausedUntil`.

6. **State machine + handlinger.** Implementer `pause(until?)`, `resume()`,
   `skipNextCycle()`, `cancel({ atPeriodEnd })`, `changePlan(newPlanId)`,
   `setNextBillingAt(date)`, `overrideNextPrice(amount)`. Hver handling
   logger til en enkel `subscription_events`-tabell (subId, kind, payload,
   actor, createdAt) for sporbarhet i admin.

7. **API-ruter.** Nye ruter under `server/routes/` (f.eks.
   `subscriptions-admin.ts`): CRUD for plans/phases/loyalty-tiers, list+
   detail+actions for abonnement, manuell "trigger renewal nå" for testing.
   Validér med Zod-skjemaer. Hold rutene tynne, all logikk i storage/
   tjenestelaget.

8. **Admin-UI.** Nye sider under `client/src/pages/admin/`:
   - **Abonnementsplaner:** liste + redigering med faser (velkomsttilbud
     bygges som 1+ faser) og lojalitetstrapp.
   - **Abonnement-liste:** filtrer på status/plan, viser neste forfall, MRR-
     bidrag, kunde.
   - **Abonnement-detalj:** plan, faser, lojalitetsstatus, full ordre-
     historikk (med lenke til hver renewal-ordre og parent), handlinger
     pause/skip/cancel/endre-plan/overstyr-pris.
   - Bruk `data-testid` på alle interaktive elementer iht. konvensjon.

9. **Integrasjon med ordreflyten.** I eksisterende
   `server/routes/orders.ts`: hvis ordren matcher en plan (f.eks. via et
   nytt `planSlug`-felt i checkout-payloaden eller en flagget "abo-knapp"
   på landingsside), opprett et abonnement automatisk etter at ordren er
   lagret, med `sourceOrderId` satt. Den første ordren forblir parent.

10. **Rapport.** Enkel rapport-side / API som viser aktive abonnement, MRR,
    forventet inntekt neste 30 dager, antall fornyelser siste 30 dager,
    fornyelses-suksessrate, churn. Beregnes on-demand fra databasen i v1.

11. **BillingAdapter-grensesnitt (stub).** Definer et tynt TS-interface
    `BillingAdapter` med `chargeRenewal(orderId)` som default-implementasjon
    bare returnerer `ok` (siden faktura-flyten håndterer betaling i dag).
    Scheduler kaller adapteren etter at ordren er opprettet, slik at en
    fremtidig kort/Vipps-implementasjon kan plugges inn uten å endre
    scheduler.

12. **Migrering og bakoverkompatibilitet.** Sett `engine='woo'` på alle
    eksisterende rader i `subscriptions`. Nye abonnement opprettes med
    `engine='internal'`. Admin-listen filtrerer/markerer tydelig hva som
    er hva. Ingen automatisk migrering av Woo-rader i denne oppgaven.

## Relevant files
- `shared/schema/orders.ts:6-90`
- `shared/schema/orders.ts:119-218`
- `shared/schema/intelligence.ts:8-27`
- `server/storage/orders.ts`
- `server/routes/orders.ts`
- `server/routes/portal.ts`
- `server/storage/types.ts`
- `client/src/pages`
- `docs`
