# Abo-plan ↔ produkt — refleksjon, analyse og forslag

Spørsmål fra deg: en abo-plan **må** være knyttet til et produkt — men du
trenger samtidig å kunne **gjenbruke samme plan-mal og duplisere den til
andre produkter**.

---

## Hva er status i dag?

`subscription_plans`-tabellen (`shared/schema/orders.ts` linje 190–213)
har produktfeltene **rett på plan-raden**:

| Felt | Type | Påkrevd? |
|---|---|---|
| `productId` | varchar | nei |
| `productName` | text | **ja** (NOT NULL) |
| `productSlug` | text | nei |
| `basePriceOre` | integer | ja |
| `quantityPerDelivery` | integer | ja, default 1 |
| `cycleFrequencyUnit/Value` | text/int | ja |

I tillegg har planen hengende:
- `subscription_plan_phases` (intro/standard-faser med rabattlogikk)
- `loyalty_tiers` (rabatt-trapp basert på antall fornyelser eller
  dager-aktiv)
- `subscription_plan_versions` (versjons-snapshot, brukes for
  grandfathering)

**Konsekvens i dag:** En plan = ett produkt. Hvis du vil selge
"Månedsabo med 7-dagers gratis prøve" på 3 ulike produkter, må admin
lage **3 separate planer** og skrive samme phases/tiers/lojalitetstrapp
3 ganger. Når du endrer rabattregelen senere, må du huske å oppdatere
alle 3.

Dette er en klassisk **"manglende mal/instans-skille"** — vi har slått
sammen oppskriften (frekvens + faser + lojalitet) og produkt-koblingen
(hvilken vare som leveres + hva den koster) i én tabell.

---

## Tre løsningsalternativer

### Alternativ A — "Dupliser plan"-knapp (rask, lav risiko)

**Hva:** Legg til en `Dupliser`-knapp i `Abonnementsplaner.tsx`. Ny
plan opprettes med samme frekvens/faser/lojalitetstrapp, men admin
fyller inn nytt navn, ny slug og nytt produkt.

**Datamodell:** Uendret. Ingen migrasjon.

**Fordeler:**
- Kan leveres på 1 task. Null risiko for eksisterende abo.
- Løser den umiddelbare admin-friksjonen ("jeg må kopiere 12 felter
  manuelt").

**Ulemper:**
- Når du endrer en regel (f.eks. lojalitetsrabatten fra 10 % → 12 %),
  må du oppdatere alle kopier én etter én.
- Drift over tid: 5 kopier som var like i går kan være ulike i morgen
  uten at noen oppdager det.
- Fortsatt ingen "én sannhet" for "Royal-abo-malen".

### Alternativ B — Plan-mal + plan-instans (anbefalt)

**Hva:** Splitt `subscription_plans` i to:

```
subscription_plan_templates           (oppskriften)
  id, name, slug, description
  cycleFrequencyUnit/Value
  quantityPerDelivery (default)
  status (active/inactive/archived)
  → har mange phases (subscription_plan_phases.template_id)
  → har mange loyalty_tiers (loyalty_tiers.template_id)

subscription_plans                    (instans = mal × produkt)
  id, templateId, productId, productName, productSlug
  basePriceOre                        (kan overstyre produkt-default)
  quantityPerDeliveryOverride         (valgfritt)
  status (kan være inactive selv om mal er active)
  → planVersionId peker fortsatt på frosset snapshot for renewal
```

Aboet beholder `planId` (peker på instans) — renewal-motoren leser
templateId via instansen, henter phases/tiers fra mal-en, og pris fra
instansen. Plan-versjonering snapshotter fortsatt mal-state pluss
instans-pris.

**Fordeler:**
- Endrer du en lojalitetstrapp i mal-en, får alle 5 instanser den
  oppdateringen automatisk (med versjons-snapshot for grandfathering).
- Produkt-koblingen er fortsatt eksplisitt og påkrevd på instansen.
- Naturlig flyt i admin: "Lag mal" én gang → "Knytt til produkt"
  så mange ganger du vil.
- Backward-compat ved migrasjon: dagens N planer blir N malere med
  hver sin instans (1:1) og alt fortsetter å virke uendret.

**Ulemper:**
- Krever migrasjon: del eksisterende rad i to, flytt FK-er på
  phases/tiers/versions.
- ~15 filer rørt (storage, routes, scheduler, pricing, UI).
- Alle eksisterende abo må peke på riktig ny `planId` (1:1-kopi i
  migrasjonen — risiko-fritt fordi forholdet er deterministisk).

### Alternativ C — Many-to-many (overkill for nå)

**Hva:** En plan kan tilhøre flere produkter samtidig via en
`subscription_plan_products`-junction-tabell. Kunden velger produkt
OG plan ved kjøp.

**Hvorfor ikke nå:** Ditt Produkt er pr. i dag ett-produkt-fokusert
(beta-karoten). C gir mening når du har 20+ produkter og vil sortere
"hvilken plan kan kjøpes til hvilket produkt" som et separat
admin-konsept. Per nå er B mer enn nok, og du kan migrere fra B → C
senere uten datatap.

---

## Anbefaling: A først, så B

**Spor 1 — Quick-win (denne uken):**
"Dupliser plan"-knapp. 1 task, 4 timer, null DB-endring. Løser den
umiddelbare admin-smerten.

**Spor 2 — Riktig modell (når du er klar):**
Mal/instans-splitt. 1 task, ~2 dager, krever migrasjon men ingen
breaking change for storefronten eller kundene.

Hvis du vet at du vil til B uansett, kan vi hoppe rett dit og spare
det doble arbeidet med duplisering — men da venter brukeren lenger på
første forbedring.

---

## Spørsmål du bør svare før vi velger

1. **Har du planer om å selge mer enn ~3 produkter på abo det neste
   året?** Hvis ja, B er obligatorisk.
2. **Har du i dag flere planer som er "samme oppskrift, ulikt
   produkt"?** Hvis ja, B løser et reelt problem nå.
3. **Hva er smertenivået for admin?** Hvis "irriterende men sjeldent",
   gjør A. Hvis "blokkerer ekspansjon", gjør B.

---

## Konkret design — Alternativ B i detalj

### Datamodell-endringer (migrasjon)

```sql
-- 1. Ny mal-tabell
CREATE TABLE subscription_plan_templates (
  id              varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  slug            text NOT NULL UNIQUE,
  description     text,
  cycle_frequency_unit  text NOT NULL DEFAULT 'month',
  cycle_frequency_value integer NOT NULL DEFAULT 1,
  quantity_per_delivery integer NOT NULL DEFAULT 1,
  status          text NOT NULL DEFAULT 'active',
  created_at      timestamp NOT NULL DEFAULT NOW(),
  updated_at      timestamp NOT NULL DEFAULT NOW()
);

-- 2. Endre subscription_plans
ALTER TABLE subscription_plans
  ADD COLUMN template_id varchar
    REFERENCES subscription_plan_templates(id) ON DELETE RESTRICT,
  ADD COLUMN quantity_per_delivery_override integer;

-- 3. Backfill: hver eksisterende plan blir én mal + én instans
INSERT INTO subscription_plan_templates
  (id, name, slug, description, cycle_frequency_unit, cycle_frequency_value,
   quantity_per_delivery, status, created_at, updated_at)
SELECT gen_random_uuid(), name, slug || '-mal', description,
       cycle_frequency_unit, cycle_frequency_value, quantity_per_delivery,
       status, created_at, updated_at
FROM subscription_plans;
-- (med deterministisk mapping plan_id → template_id i en CTE)

-- 4. Flytt FK på phases/tiers/versions fra plan_id til template_id
ALTER TABLE subscription_plan_phases
  ADD COLUMN template_id varchar REFERENCES subscription_plan_templates(id);
UPDATE subscription_plan_phases SET template_id = (
  SELECT template_id FROM subscription_plans WHERE id = subscription_plan_phases.plan_id
);
ALTER TABLE subscription_plan_phases ALTER COLUMN template_id SET NOT NULL;
-- plan_id-kolonnen beholdes en stund som backward-compat, dropes i runde 2

-- 5. Sett template_id NOT NULL på subscription_plans
ALTER TABLE subscription_plans ALTER COLUMN template_id SET NOT NULL;
```

### Endrede leseveier

`server/services/subscription-pricing.ts` (`computeRenewalPrice`):
- Phases/tiers leses fra **mal-en** (template_id), ikke planen.
- `basePriceOre` leses fra **instansen** (planId).

`server/storage/subscriptions.ts`:
- `listPlanPhases(planId)` → `listTemplatePhases(templateId)`
- `listLoyaltyTiers(planId)` → `listTemplateLoyaltyTiers(templateId)`
- `createSubscriptionFromOrder` slår opp template via plan-instans før
  versjons-snapshot.
- `subscriptionPlanVersions` snapshotter mal-state PLUSS instans-pris
  → grandfathering bevares atomisk.

`server/scheduler/subscription-renewals.ts`:
- Henter mal via plan-instans før `computeRenewalPrice`.

`server/routes/subscriptions-admin.ts`:
- Ny CRUD: `GET/POST/PATCH/DELETE /api/admin/subscription-plan-templates`
- Eksisterende `/subscription-plans` routes endres til "instans-CRUD"
  (krever templateId + productId).

### Endret UI

`client/src/pages/admin/_shell/Abonnementsplaner.tsx` deles i to faner:

**Fane 1 — "Plan-maler"**
- Liste over maler (navn, frekvens, antall instanser).
- Editor: navn, slug, frekvens, faser, lojalitetstrapp.
- Knapp: "Bruk på produkt →" som åpner instans-dialog.

**Fane 2 — "Aktive abo-planer (instanser)"**
- Liste: malens navn + produktnavn + grunnpris + antall aktive abo.
- Editor: velg mal, velg produkt, sett grunnpris, sett kvantum-override.
- Sletting blokkert hvis aktive abo finnes (samme regel som i dag).

### Migrasjonsstrategi (zero-downtime)

1. **Dag 1:** Deploy schema + dual-read kode (les fra både gamle og
   nye kolonner, foretrekk nye).
2. **Dag 1:** Kjør backfill-script — hver eksisterende plan blir én
   mal + én instans (1:1).
3. **Dag 2:** Deploy nytt UI med både gammel og ny visning.
4. **Dag 7:** Slett dual-read-koden, slå av gammelt UI.
5. **Dag 14:** Drop `plan_id`-kolonnen fra phases/tiers (etter
   monitoring viser ingen lese-feil).

### Backward-kompatibilitet for abonnenter

- `subscriptions.planId` peker fortsatt på instans → ingen endring
  for kunde-portal eller renewals.
- `plan_version_id` snapshot tar med både phases (fra mal) og pris
  (fra instans) → grandfathering virker uten ekstra logikk.
- Storefront-checkout fortsetter å sende `planSlug` (instansens slug)
  → null endring.

---

## Hva gjør vi nå?

Velg ett av disse:

1. **"Bare gi meg duplikat-knappen"** — jeg lager én task (Spor 1) og
   du har det i morgen.
2. **"Bygg det riktig én gang"** — jeg lager én stor task (Spor 2)
   med migrasjon, du har det om 2 dager.
3. **"Begge deler — dupliser nå, migrer senere"** — jeg lager 2 tasks,
   spor 1 leveres først som umiddelbar smertelindring.

Mitt råd: **alternativ 3.** Spor 1 leverer verdi i dag, og spor 2 kan
kjøre i bakgrunnen uten å blokkere annet arbeid. Når B er ferdig, blir
A-knappen bare en "klone instans"-funksjon.
