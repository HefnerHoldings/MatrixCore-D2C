# Internt abonnement-system (v1) — design-notat

Dette notatet låser de styrende valgene for v1 av det interne
abonnement-systemet. Det er bevisst kort, og detaljer er i koden.

## Forhold til dagens `subscriptions`-tabell

Dagens `subscriptions` er en ren speiling av Woo-abonnement (én rad per
Woo-abo). Vi beholder den raden uendret, men utvider den med interne felt og
en `engine`-kolonne:

- `engine = 'woo'`  → speilet fra Woo (eksisterende rader, oppfører seg som
  før). Hverken scheduler, prismotor eller state-machine rører disse.
- `engine = 'internal'` → eid av oss. Renewal-loop, faser, lojalitet og
  state-machine kjører.

Eksisterende rader får `engine='woo'` ved første push av schema-en. Nye
abonnement opprettes med `engine='internal'`. Migrering av Woo → internal er
**ikke** del av v1.

## Datamodell

Plan og abonnement er separate objekter (Stripe/Recharge-mønster):

- **`subscription_plans`** — malen. Produkt + status + `defaultCycle` (JSON
  for `frequencyUnit`/`frequencyValue`/`quantityPerDelivery`).
- **`subscription_plan_phases`** — fase-stigen. `kind = 'welcome' | 'steady'`,
  `cycles` (antall sykluser fasen varer; `null` = uendelig / steady),
  `priceMode = free | percent_off | amount_off | fixed_price`, `value` i
  prosent eller øre/kr.
- **`loyalty_tiers`** — kundenes tier-stige per plan. `thresholdKind =
  'renewals' | 'days_active'`, `threshold`, `discountMode`, `value`.
- **`subscriptions`** (utvidet) — én rad per kunde-abonnement. Nye felt:
  `planId`, `sourceOrderId`, `cycleFrequencyUnit`, `cycleFrequencyValue`,
  `quantityPerDelivery`, `currentCycleNumber`, `nextBillingAt`,
  `pausedUntil`, `cancelAtPeriodEnd`, `engine`.
- **`subscription_events`** — append-only logg over alt som skjer på et
  abonnement (pause, resume, skip, cancel, renewal_created, plan_change,
  override_price). Brukes som handlings-historikk i admin.
- **`orders`** (utvidet) — `parentOrderId` (nullable, self-ref) +
  `sourceKind = 'new' | 'renewal'`. Renewal-ordre peker på opprinnelig ordre.

## Cycle-modellen

`cycle = (frequencyUnit, frequencyValue, quantityPerDelivery)`:

- `frequencyUnit`: `day | week | month | year`
- `frequencyValue`: heltall ≥ 1
- `quantityPerDelivery`: heltall ≥ 1

"Lever 3 mnd hver 3. mnd" = `frequencyUnit=month`, `frequencyValue=3`,
`quantityPerDelivery=3`. Frekvensen styrer *når* fornyelse kjører,
quantity styrer *hvor mange enheter* som havner på ordrelinjen.

Quantity multipliseres inn i `order_items.quantity` — **ikke** i
prismotoren. Prismotoren returnerer `unitPrice` per enhet.

## Prismotor

Ren funksjon `computeRenewalPrice({ plan, phases, loyaltyTiers,
subscription, cycleNumber, basePrice })`. Returnerer
`{ unitPrice, discountBreakdown[] }`.

Anvendt i denne rekkefølgen:

1. Velg aktiv fase ut fra `cycleNumber` (sum cycles fra fase 0). Welcome-
   faser kommer først; siste fase er steady (cycles=null).
2. Beregn pris fra `priceMode` + `value` med `basePrice` som utgangspunkt.
3. Lojalitet: finn beste tier (høyeste threshold som er nådd ut fra
   `currentCycleNumber` for `renewals`, eller dager siden `startDate` for
   `days_active`). Prosent eller fast rabatt legges på toppen.
4. Hvis abonnementet har `nextPriceOverride`-felt satt (en-shot via
   `overrideNextPrice`), overstyrer den alt og brytes ut i breakdown.

## State machine

Statuser på `subscriptions`:

- `active` — kjører som vanlig.
- `paused` — scheduler skipper. Pause-til-dato i `pausedUntil` rykker
  `nextBillingAt` automatisk når dato passeres ved neste resume.
- `past_due` — fornyelse opprettet, men siste ordre er `failed`/`woo_failed`.
  Reservert; brukes ikke aktivt i v1, men status er definert.
- `cancelled` — terminert. Scheduler skipper.
- `completed` — fast antall sykluser nådd (planlagt for senere — ikke aktivt
  i v1, men status er definert).

Handlinger: `pause(until?)`, `resume()`, `skipNextCycle()`,
`cancel({ atPeriodEnd })`, `changePlan(newPlanId)`, `setNextBillingAt(date)`,
`overrideNextPrice(amount)`. Hver handling logger til
`subscription_events` med actor og payload.

## Idempotens

Naturlig nøkkel for renewals er `(subscriptionId, cycleNumber)`. Vi setter en
unik index på `orders(parent_order_id, source_kind, ?)` er for bredt — i
stedet bruker vi `subscription_events`-raden av type `renewal_created` med
`payload->>'cycleNumber'` + `subId` som unique constraint via en egen
`subscription_renewal_keys`-tabell (subId, cycleNumber UNIQUE, orderId).
Scheduler insertet først nøkkelen — hvis den feiler grunnet konflikt,
vet vi at en annen kjøring har laget ordren og vi hopper over.

## Forholdet til ordreflyten

Renewal-ordre opprettes med:

- `status = 'pending'`
- `sourceKind = 'renewal'`
- `parentOrderId` satt til `subscription.sourceOrderId`
- `customerId`, navn, e-post, telefon, adresse: kopiert fra
  abonnementets opprinnelige ordre
- `orderValue = unitPrice * quantity`
- `order_items` med snapshot-pris

Alt som skjer etter `createOrder` (fraud, faktura, varsler, Woo-sync) er
likt vanlig ordre. `BillingAdapter.chargeRenewal(orderId)` kalles til
slutt — i v1 er den en stub som returnerer `ok` siden faktura-flyten
håndterer betaling.

## Out of scope (v1)

Auto-trekk av kort/Vipps, migrering av Woo-rader, kunde-portal-
selvbetjening, og bundling på tvers av flere SKU-er. Datamodellen er bygd
slik at disse kan legges på senere uten å rive opp motoren.
