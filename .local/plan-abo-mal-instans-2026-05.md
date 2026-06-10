# Abo-plan: mal/instans-splitt — masterplan

## Kontekst

Ditt Produkt, Ditt Selskap og Virena trenger samme abo-oppskrift på tvers av
mange produkter:

| Front | Produkter | Abo-kadens | Plan-mønster |
|---|---|---|---|
| Ditt Produkt | 1 (beta-karoten) | månedlig | 1 mal × 1 produkt |
| Ditt Selskap | 6 | hver 3. mnd, én SKU per abo | 1–2 maler × 6 produkter |
| Virena | 10 | abo + engangs, kunde velger kadens og antall | 1–2 maler × 10 produkter |

Dagens modell tvinger oss til å lage **17 separate planer** med
identiske faser/lojalitetstrapper. Endring i én rabatt-regel = manuell
oppdatering 17 steder. **Blokkerer ekspansjon.**

## Løsning: mal + instans

```
subscription_plan_templates           (OPPSKRIFTEN)
  id, name, slug, description
  default_cycle_frequency_unit/value
  default_quantity_per_delivery
  status (active/inactive/archived)
  → har mange phases (FK: template_id)
  → har mange loyalty_tiers (FK: template_id)

subscription_plans                    (INSTANS = mal × produkt)
  id, template_id (NOT NULL), product_id (NOT NULL), product_name, product_slug
  base_price_ore                      (per produkt — kan variere)
  cycle_frequency_unit/value          (override mal-default, valgfri)
  quantity_per_delivery               (override mal-default, valgfri)
  status (kan settes inactive selv om mal er active)
  → plan_version_id snapshotter (mal-state + instans-pris)

subscriptions                         (UENDRET schema)
  plan_id peker på instans
  cycleFrequencyUnit/Value/quantityPerDelivery beholdes som per-kunde
    override (Virena-bruksområde — kunden kan velge "hver 6. uke
    istedenfor månedlig")
```

## Hva endres ikke

- `subscriptions.planId` peker fortsatt på instans (ingen abo må migreres).
- Storefront-checkout sender fortsatt `planSlug` (instansens slug).
- Plan-versjonering virker som før — snapshot inkluderer mal-state +
  instans-pris.
- Kunde-portalen, renewal-scheduler, pricing-engine: ingen API-brudd.

## Migrasjon (zero-downtime, 1:1-backfill)

1. Lag `subscription_plan_templates`-tabellen.
2. Lag én mal per eksisterende plan (1:1 backfill med slug `<slug>-mal`).
3. Legg til `template_id` på `subscription_plans` (nullable først).
4. Backfill `template_id` deterministisk fra (1).
5. Flytt FK på `subscription_plan_phases` og `loyalty_tiers` fra
   `plan_id` til `template_id` (behold `plan_id` som dual-write i
   overgangsfase).
6. Sett `template_id NOT NULL` på `subscription_plans`.
7. Etter monitoring (~14 dager): drop `plan_id` på phases/tiers.

## Admin-UI: 2 faner i Abonnementsplaner

**Fane 1 — "Plan-maler"** (oppskrifter)
- Liste: mal-navn, default-frekvens, antall faser, antall instanser i bruk.
- Editor: navn, slug, beskrivelse, frekvens-default, kvantum-default,
  faser (intro/standard/free/percent_off/amount_off/fixed), lojalitetstrapp.
- Knapp: "Bruk på produkt →" som åpner instans-dialog forhåndsutfylt.

**Fane 2 — "Abo-planer (instanser)"** (det kunden faktisk kjøper)
- Liste: mal-navn + produkt-navn + grunnpris (kr) + antall aktive abo + status.
- Editor: velg mal (dropdown), velg produkt (dropdown koblet til
  produktkatalogen), sett grunnpris, evt. override frekvens/kvantum.
- "Dupliser instans"-knapp: lager ny rad med samme mal og overrides,
  tomt produktfelt.
- Sletting blokkert hvis aktive abo finnes (samme regel som i dag).

---

## Tasks (3 spor, sekvensielle pga. felles filer)

### Task M-1 — Datamodell + migrasjon (mal-tabell + FK-flytting)
**Filer:** `shared/schema/orders.ts`, `migrations/`, `scripts/post-merge.sh`
- Ny tabell `subscription_plan_templates` (Drizzle + push).
- Backfill-script: 1:1 mal per eksisterende plan, deterministisk mapping.
- `subscription_plans.template_id` (først nullable, så NOT NULL etter backfill).
- Dual-write FK på phases/tiers (template_id i tillegg til plan_id).
- Insert/Select-types eksportert.

**Acceptance:**
- `npm run db:push -- --force` går grønt.
- Hver eksisterende plan har nøyaktig én mal med samme phases/tiers.
- `SELECT count(*) FROM subscription_plans WHERE template_id IS NULL` = 0.

### Task M-2 — Backend: lese/skrive via mal (storage + routes + pricing)
**Avhengig av:** M-1
**Filer:** `server/storage/subscriptions.ts`, `server/routes/subscriptions-admin.ts`, `server/services/subscription-pricing.ts`, `server/scheduler/subscription-renewals.ts`, `server/services/subscription-campaign-resolver.ts`
- Storage: `listTemplatePhases(templateId)`, `listTemplateLoyaltyTiers(templateId)`, `upsertPlanTemplate`, `listPlanTemplates`, `getPlanTemplate`, `deletePlanTemplate` (blokker hvis instanser finnes).
- Routes: `GET/POST/PATCH/DELETE /api/admin/subscription-plan-templates`.
- Eksisterende `/subscription-plans` blir "instans-CRUD": validerer `templateId` + `productId` påkrevd.
- Pricing: `computeRenewalPrice` leser phases/tiers via mal (template_id), basePriceOre fra instans, override-kadens fra abo > instans > mal.
- Scheduler: slår opp mal via plan-instans før versjons-snapshot.
- Plan-versjon snapshotter (mal-phases + mal-tiers + instans-pris) atomisk.

**Acceptance:**
- Eksisterende abo fornyer med samme pris og rabattkurve etter migrasjon.
- Ny mal kan lages, brukes på 6 ulike produkter, og rabatt-endring i mal slår gjennom på alle 6 nye-kunder-fornyelser.
- Eksisterende plan-versjons-tester grønne; nye tester for mal-CRUD.

### Task M-3 — Admin-UI: 2 faner (maler + instanser)
**Avhengig av:** M-2
**Filer:** `client/src/pages/admin/_shell/Abonnementsplaner.tsx`, `client/src/hooks/useAdminApi.ts`
- Splitt UI-en i "Plan-maler" og "Abo-planer (instanser)" tab.
- Mal-editor: faser, lojalitetstrapp, default-frekvens.
- Instans-editor: mal-dropdown, produkt-dropdown (fra produktkatalog),
  grunnpris, valgfri override på frekvens/kvantum.
- "Dupliser instans"-knapp.
- "Bruk på produkt →"-knapp i mal-listen.
- Linker fra abo-detalj-drawer ("se mal", "se instans").
- i18n: alle nye strenger i `nb.json` (og auto-translate-cache for `en`).

**Acceptance:**
- Admin kan lage Vita-Pura-3mnd-mal én gang, deretter klikke
  "Bruk på produkt →" 6 ganger og bare velge produkt + sette pris.
- Endring i mal-fasens prosent-rabatt reflekteres i alle 6 instanser
  (verifisert med vitest-test).

---

## Hvorfor 3 tasks og ikke 1

- M-1 og M-2 deler `shared/schema/orders.ts` og `server/storage/subscriptions.ts` → må kjøre sekvensielt for å unngå merge-konflikt.
- M-3 trenger M-2 sine API-endepunkter for å bygges.
- Hver task er ~4–8 timer, leverbar uavhengig (M-1 alene gir ingen verdi men er ufarlig; M-1+M-2 fungerer via direkte DB; M-3 låser opp full admin-flyt).

## Estimert tid

- M-1: ½ dag
- M-2: 1 dag
- M-3: 1 dag

**Totalt: ~2,5 dag** for full mal/instans-splitt med backward-compat
for alle eksisterende abo, kunder og storefronts.

---

# Tillegg: lojalitets- og multi-abo-rabatter

To nye krav som utvider modellen:

1. **Lojalitets-rabatt per leveranse, jo lenger jo bedre, opp til cap.**
   Pause inntil 6 mnd skal IKKE bryte streaken.
2. **Multi-abo-rabatt:** kunde med flere aktive abo samtidig får
   kryss-abo-rabatt (f.eks. 5 % ved 2 abo, 10 % ved 3+).

## Hva finnes allerede

- `loyalty_tiers`-tabellen har `thresholdKind`
  (`renewals` / `days_active`), `discountMode` og `value`. Pricing-engine
  i `subscription-pricing.ts` (linje 89–103, `pickActiveTier`) plukker
  høyeste tier som er nådd → cap-en er implisitt (siste tier vinner).
- Pause: `subscriptions.pausedUntil` + `status='paused'`. Auto-resume
  er allerede implementert i `subscription-renewals.ts` linje 92–96.
- Telleren `totalRenewals` økes kun ved faktisk fornyelse → pause
  fryser den automatisk for `thresholdKind=renewals`.

## Hva mangler

### For lojalitets-rabatt
- For `thresholdKind=days_active` teller koden i dag rå kalenderdager
  fra `startDate`. Pause på 6 mnd "stjeler" ½ år av streaken hvis
  rabatten er dag-basert.
- Ingen eksplisitt policy for "max sammenhengende pause som beholder
  streak" — i dag er det enten "alt teller" eller "ingenting teller"
  avhengig av threshold-kind.

**Løsning (M-4):**
- Ny kolonne på `subscription_plan_templates`:
  `max_pause_days_for_loyalty integer NOT NULL DEFAULT 180`.
- Ny kolonne på `subscriptions`:
  `loyalty_streak_days_active integer NOT NULL DEFAULT 0` —
  oppdateres ved hver fornyelse (legg til dager siden forrige
  fornyelse, men hopp over pause-perioder over terskel).
- `subscription_events` brukes allerede til å logge `paused`/`resumed`
  → pricing-engine slår opp pause-vinduer mellom forrige og denne
  fornyelse, ekskluderer pauser ≤ terskel fra dag-tellingen.
- Eksisterende `pickActiveTier` får et `pauseExclusionDays`-argument
  og bruker `loyaltyStreakDaysActive` istedenfor rå `daysActive`.

### For multi-abo-rabatt (NY dimensjon)

Ny tabell på front-nivå (én regel-tabell per front, slik at Ditt Produkt
og Ditt Selskap kan ha ulike trapp):

```
multi_subscription_discount_rules
  id, front_id (FK fronts.id, NOT NULL)
  sequence integer
  min_active_subs integer NOT NULL    -- f.eks. 2, 3, 5
  discount_mode text NOT NULL         -- 'percent_off' | 'amount_off'
  value integer NOT NULL              -- prosent eller øre
  status text NOT NULL DEFAULT 'active'
  unique (front_id, min_active_subs)
```

Pricing-engine ved hver fornyelse:
1. Tell kundens aktive abo (`status IN ('active','paused')` på samme
   front).
2. Slå opp regelen med høyeste `min_active_subs` ≤ telling.
3. Anvend rabatten **etter** lojalitet, før moms — bli en ny
   `DiscountLine` med `kind: "multi_sub"`.

### Stacking-rekkefølge (deterministisk)

Pricing-pipeline blir:

```
basePriceOre (instans)
  → fase-pris       (intro/standard fra mal)
  → lojalitets-rabatt (mal-tier valgt med pause-justert streak)
  → multi-abo-rabatt  (front-regel basert på antall aktive abo)
  = unitPrice
```

Hver rabatt vises som egen `DiscountLine` i ordren og på faktura.

---

## Tillegg til task-listen

### Task M-4 — Pause-bevart lojalitets-streak
**Avhengig av:** M-2
**Filer:** `shared/schema/orders.ts`, `server/services/subscription-pricing.ts`, `server/scheduler/subscription-renewals.ts`, `server/services/subscription-actions.ts`
- Ny kolonne `max_pause_days_for_loyalty` på `subscription_plan_templates`.
- Ny kolonne `loyalty_streak_days_active` på `subscriptions`.
- Renewal-scheduler oppdaterer streak-telleren ved hver fornyelse:
  les `subscription_events` mellom forrige og denne fornyelse, summer
  pause-vinduer, ekskluder pauser ≤ terskel fra streak.
- `pickActiveTier` bruker `loyaltyStreakDaysActive` for `days_active`-tier.
- UI: nytt felt i mal-editor "Maks sammenhengende pause som beholder
  lojalitet" (default 180 dager).
- Vitest: 4 nye tester (kort pause beholder streak, lang pause nuller
  ikke streak men stopper telling, blandet pause, cap-tier).

**Acceptance:**
- Kunde som er 12 mnd aktiv, pauser 6 mnd, fortsetter har samme tier.
- Kunde som pauser 7 mnd taper kun de 7 mnd-ene fra streaken (ikke
  alt).

### Task M-5 — Multi-abo-rabatt på front-nivå
**Avhengig av:** M-2
**Filer:** `shared/schema/orders.ts`, `server/services/subscription-pricing.ts`, `server/storage/subscriptions.ts`, `server/routes/subscriptions-admin.ts`, `client/src/pages/admin/_shell/Abonnementsplaner.tsx`
- Ny tabell `multi_subscription_discount_rules` (per front).
- Pricing: tell kundens aktive abo per front før hver fornyelse,
  finn matchende regel, legg til `DiscountLine` med
  `kind: "multi_sub"` etter lojalitet.
- Storefront-checkout: forhåndsvisning av rabatt hvis kunde allerede
  har 1+ abo (kalkulert via `/api/storefront/v1/preview-multi-sub`).
- Admin-UI: ny seksjon i Abonnementsplaner "Kryss-abo-rabatt
  (per front)" med trapp-editor.
- Vitest: 4 tester (1 abo = ingen rabatt, 2 abo = 5 %, 3 abo = 10 %,
  pausert abo teller med).

**Acceptance:**
- Kunde med 2 Vita-Pura-abo får automatisk 5 % på begge ved fornyelse.
- Rabatten vises som egen linje på ordren og fakturaen.
- Når en abo kanselleres, faller den andre tilbake til full pris ved
  neste fornyelse.

---

## Oppdatert task-rekkefølge

1. **M-1** — Datamodell + migrasjon (½ dag)
2. **M-2** — Backend: lese/skrive via mal (1 dag)
3. **M-3** — Admin-UI: 2 faner (1 dag) — *kan starte parallelt med M-4*
4. **M-4** — Pause-bevart lojalitets-streak (½ dag)
5. **M-5** — Multi-abo-rabatt på front-nivå (1 dag)

**Totalt: ~4 dager** (M-3 og M-4 kan kjøre i parallell siden de rører
ulike filer).

---

## Gevinster når dette er ferdig

- Ditt Selskap kan rulles ut med 1 mal × 6 instanser (5 minutters admin-jobb).
- Virena kan rulles ut med 1 mal × 10 instanser (samme).
- Endring i lojalitets-trapp = ett klikk, gjelder alle nye-kunder-fornyelser
  på alle fronter.
- Plan-versjonering blir tydeligere: mal frosset + instans-pris frosset
  = full grandfathering.
- Eksisterende kunder uberørt (planId peker uendret, override på abo
  vinner alltid).
