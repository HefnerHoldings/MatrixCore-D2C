# Plan — Abonnement-integrasjon & robusthetsfix

Basert på `.local/analyse-abonnement-2026-05.md`. Lagt opp slik at maks
arbeid kan kjøre parallelt på isolerte task-agenter (hver task = egen
codebase-kopi som merges tilbake). Tasks med samme **bølge**-nummer kan
kjøre samtidig. Tasks i bølge N+1 venter på alle i bølge N.

---

## Avhengighetsgraf (kort)

```
BØLGE 1 (parallelt — 4 spor)
  T-A1  Distribuert lås på renewal-jobben     (renewals.ts, scheduler)
  T-A2  Inkluder past_due i due-query          (storage/subscriptions.ts)
  T-B1  Adresse-resolve fra customers          (storage + renewals)
  T-C1  Splitt AbonnementsMotoren-side         (kun frontend, _charts/)

BØLGE 2 (avhenger av bølge 1)
  T-A3  Synkron dunning-state-init + idempotency-key   (← T-A1)
  T-A4  Rate-limit + e2e-test på force-renewal         (← T-A1, T-A3)
  T-B2  CSV keyset-paginering + truncation-header      (← T-A2)
  T-B3  Tenant-scope på dunning-recovery-templates     (uavh.)
  T-C2  Splitt AbonnementDetaljDrawer + formatCurrency (← T-C1 hvis CSS-konflikt)

BØLGE 3 (polering — alle uavh.)
  T-D1  Plan-validering + slug-UQ-feilmelding + delete-disable
  T-D2  Audit-actor NOT NULL + migrasjon
  T-D3  Pro-rata mot nyeste plan-versjon + JSONB null-fix
  T-D4  Periode-velgere + event-filter
```

Total: 11 tasks, 3 bølger. Kritisk vei: T-A1 → T-A3 → T-A4 (3 tasks
serielt). Bølge 1 og bølge 3 har 4 parallelle løp hver.

---

## BØLGE 1 — kan starte umiddelbart, alle parallelt

### T-A1. Distribuert lås på renewal-jobben (KRITISK)
**Fil:** `server/scheduler/subscription-renewals.ts`,
`server/storage/subscriptions.ts`.
**Endring:** Erstatt `let isRunning = false` med
`pg_try_advisory_lock(<konstant>)` + release i finally. Legg
`SELECT … FOR UPDATE SKIP LOCKED` i `findDueSubscriptions` så to noder
naturlig deler arbeidet. Ingen API-endringer.
**Risiko:** Lav — backward compatible, lås-id må ikke kollidere med
andre advisory-locks (sjekk eksisterende bruk).
**Test:** Kjør 2 prosesser mot test-DB, verifiser ingen dobbel charge.

### T-A2. Inkluder past_due i due-query
**Fil:** `server/storage/subscriptions.ts` linje 693–702.
**Endring:** `inArray(status, ['active','past_due'])`. Sweep-jobb i
scheduler som finner `past_due AND NOT EXISTS dunning_state` og
oppretter manglende state-rad.
**Test:** Unit-test mot fixtures.

### T-B1. Adresse-resolve fra customers ved renewal
**Fil:** `server/storage/subscriptions.ts` (`recordRenewalOrder`).
**Endring:** Hvis `customerId` satt → join `customers` og bruk
`customers.address/zipCode/city/phone`, fall tilbake til parent-ordre
kun når kunde-rad mangler.
**Risiko:** Lav. Ingen DB-skjema-endring.

### T-C1. Splitt AbonnementsMotoren i delkomponenter
**Fil:** `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
(1969 → ~600 linjer).
**Endring:** Flytt MRR_COLORS, StackedMrrBars, MrrMovementCard,
ChurnSplitCard, CohortRetentionCard, ClvTrendCard til
`client/src/pages/admin/_shell/_charts/`. Kun frontend, ingen
API-endringer.
**Risiko:** Null backend-impact. Kan kollidere med D4 hvis begge endrer
samme fil — kjøres derfor i bølge 1 og D4 i bølge 3.

---

## BØLGE 2 — venter på bølge 1

### T-A3. Synkron dunning-state-init + PSP idempotency-key
**Avhengighet:** T-A1 (advisory-lock må være på plass først).
**Fil:** `server/scheduler/subscription-renewals.ts`,
`server/services/subscription-dunning.ts`,
`server/services/billing-adapter.ts`.
**Endring:** Pakk `recordRenewalOrder` + `chargeRenewal` i samme
retry-blokk; ved charge-feil → opprett `subscription_dunning_state`
umiddelbart i samme request. Send
`Idempotency-Key: sub_<id>_cycle_<n>` til alle PSP-charge-kall.

### T-A4. Rate-limit + e2e-test på force-renewal
**Avhengighet:** T-A3.
**Fil:** `server/routes/subscriptions-admin.ts`,
ny `server/scheduler/__tests__/subscription-renewals.integration.test.ts`.
**Endring:** Per-(admin,sub)-token bucket 1/60s. End-to-end-test med
mock-PSP som dekker happy-path, charge-fail, dunning-recovery,
hard-cancel.

### T-B2. CSV keyset-paginering + truncation-header
**Avhengighet:** T-A2 (CSV bruker samme due-where).
**Fil:** `server/storage/subscriptions.ts`
(`streamSubscriptionsForExport`), `server/routes/subscriptions-admin.ts`.
**Endring:** Bytt OFFSET med `WHERE id > $cursor ORDER BY id`. Hvis
HARD_CAP nådd → `X-Export-Truncated: true` + `truncated_at` i caller.

### T-B3. Tenant-scope på dunning-recovery-templates
**Avhengighet:** Ingen (uavh., men ligger i bølge 2 for bemanning).
**Fil:** `server/services/subscription-dunning.ts` (linje 189–195),
`server/services/notify-subscription-action.ts` (sjekk template-resolve).
**Endring:** Verifiser at `notifySubscriptionAction` resolverer template
etter `subscription.frontId`. Hvis ikke → fix.

### T-C2. Splitt AbonnementDetaljDrawer + formatNok→formatCurrency
**Avhengighet:** Myk avhengighet til T-C1 (samme dev rydder shell-imports).
**Fil:** `client/src/components/admin/AbonnementDetaljDrawer.tsx`
(1133 → ~400 linjer). Splitt: `_Hendelseslogg.tsx`, `_OrdreListe.tsx`,
`_ActionsPanel.tsx`, `_PlanSwapDialog.tsx`. Migrer 8 callsites fra
`formatNok(Math.round(ore/100))` til `formatCurrency(ore, currency)`.

---

## BØLGE 3 — polering, alle uavhengige

### T-D1. Plan-UI-herding
**Fil:** `client/src/pages/admin/_shell/Abonnementsplaner.tsx`,
`server/routes/subscriptions-admin.ts` (plan-CRUD).
- Disable delete-knapp når `activeSubscriptionsCount > 0` (verifiser
  faktisk wiring i UI).
- Slug-UQ-feil → 409 + tydelig melding "slug X allerede i bruk".
- Validering: plan med phases men ingen catch-all → varsel ved lagring.

### T-D2. Audit-actor NOT NULL
**Fil:** `shared/schema/orders.ts` (subscriptionEvents),
ny migrasjon i `migrations/`.
- Backfill `actor='unknown_legacy'` på eksisterende null-rader.
- Sett NOT NULL constraint.
- Sjekk at alle `recordSubscriptionEvent`-callsites sender actor.

### T-D3. Pro-rata mot nyeste plan-versjon + JSONB null-fix
**Fil:** `server/services/subscription-actions.ts`,
`server/storage/subscriptions.ts` (`validateMetadataIfPresent`).
- `computeProration` slår opp `subscription.planVersionId` snapshot
  for base-pris i stedet for `recurringAmount`.
- `validateMetadataIfPresent`: behandle `metadata === null` likt med
  `{}` → normaliser til `{psp:'none'}`.

### T-D4. Periode-velgere + event-filter
**Fil:** `client/src/pages/admin/_shell/AbonnementsMotoren.tsx` (eller
nye delkomponenter etter T-C1),
`client/src/components/admin/AbonnementDetaljDrawer.tsx` (eller
delkomponent etter T-C2).
- Legg til 60d/90d/180d på periode-velger.
- Hendelseslogg: filter-knapper for kind (renewal_*/charge_*/admin_*).

---

## Bemanning-anbefaling

- **Bølge 1 (4 parallelle):** A1 + A2 + B1 + C1 = 4 tasks samtidig.
- **Bølge 2 (5 parallelle):** A3 + A4 + B2 + B3 + C2 = 5 tasks samtidig
  (A4 venter på A3 internt, men kan startes i samme bølge med eksplisitt
  blocked-by).
- **Bølge 3 (4 parallelle):** D1 + D2 + D3 + D4 = 4 tasks samtidig.

Hvis du har 4 task-agent-slots tilgjengelig: total tid = bølge 1 +
bølge 2 + bølge 3 ≈ 3 sekvensielle bølger.

---

## Filer som blir rørt (kollisjons-sjekk)

| Fil | Tasks |
|---|---|
| `server/storage/subscriptions.ts` | A2, B1, B2, D3 → SERIE i bølge 2/3 |
| `server/scheduler/subscription-renewals.ts` | A1, A3 → SERIE (A3 etter A1) |
| `server/services/subscription-dunning.ts` | A3, B3 → kjøres samtidig i bølge 2, ulike funksjoner |
| `server/routes/subscriptions-admin.ts` | A4, B2, D1 → SERIE |
| `AbonnementsMotoren.tsx` | C1, D4 → C1 først |
| `AbonnementDetaljDrawer.tsx` | C2, D4 → C2 først |

**Konflikt-håndtering:** Tasks som rører samme fil i samme bølge må
deklarere blocked-by. Foreslår:
- B2 blocked-by A2 (samme storage-fil).
- D3 blocked-by B1 (samme storage-fil).
- D1 blocked-by A4 (samme route-fil).
- D4 blocked-by C1 + C2.

Med disse låsningene er den faktiske parallell-bredden:
- Bølge 1: 4 (A1, A2, B1, C1)
- Bølge 2: 4 (A3, B2, B3, C2) — A4 venter på A3
- Bølge 3: 3 (D2, D3, D4) — D1 venter på A4

---

## Aksept-kriterier (for hele planen)

- Ingen dobbel PSP-charge selv ved 2 parallelle prosesser.
- `past_due`-abo plukkes opp av enten renewal- eller dunning-løypa.
- CSV-eksport returnerer truncation-signal når HARD_CAP treffes.
- Alle audit-events har actor.
- Ingen `formatNok` igjen i drawer.
- AbonnementsMotoren < 800 linjer, drawer < 500 linjer.
- Renewal end-to-end-test grønn i CI.
- Ingen regresjon i 298 storefront-tester.

---

## Neste steg

Bytt til **Plan-modus** så registrerer jeg disse 11 oppgavene som
prosjekt-tasks med korrekte blocked-by-relasjoner — da kan du distribuere
bølge 1 til task-agenter umiddelbart.
