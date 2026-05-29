# Lønnsomhets-konsoll (Task #3015)

Bygger på lønnsomhetsmotoren (Task #2375, se `19-profit-engine.md`). Gir ett samlet
dashboard for blended attribution (MER/nCAC/ROAS per kanal/kampanje), SKU-profitt,
cohort-LTV, AI-insights og alarm-regler. Dette er Triple-Whale-/Northbeam-erstatningen
inn i admin.

## Dataflyt

```
orders + orders_actual_economics + ad_spend + withdrawal_requests
                          │
                snapshotProfitFactsForTenantDay(tenantId, day, model)
                          │ (én tx pr. tenant/day, idempotent UPSERT)
                          ▼
                    profit_facts (immutable)
                          │
              ┌───────────┼───────────┬────────────────┐
              ▼           ▼           ▼                ▼
        blended-API   SKU-API   cohort-LTV-API    profit-insights-AI
              │                                       │
              ▼                                       ▼
       CSV/PDF eksport                          ai_artifacts (versjonert)
                                                      │
                                            evaluateProfitAlertRules()
                                                      │
                                         driftsko_alert_dispatches (dedup 24t)
```

## Tabeller

### `profit_facts`
Per-(tenant, day, channel, campaign_id, product_id) — immutable etter nattlig
snapshot. UPSERT-nøkkelen er unique-indeks med `COALESCE(campaign_id, '')` og
`COALESCE(product_id, '')` siden Postgres-NULL ikke deduperer i unique-indekser.
Alle øre-felter er ØRE (#2381-konvensjon).

Re-kjøring for samme dag for samme tenant DELETE-r først hele dagens rader for
tenanten og INSERT-er nye i samme transaksjon. Historikk for andre tenants /
andre dager rører vi aldri.

### `profit_alert_rules`
Admin-konfigurerte regler. Felt:
- `metric` ∈ `sku_margin_ore | sku_margin_pct | roas | ncac_ore | mer | ad_spend_ore | channel_revenue_ore`
- `operator` ∈ `lt | gt | lte | gte | pct_change`
- `threshold` (numeric, prosent for `_pct`/`pct_change`, ellers ØRE eller ratio)
- `window_days` (1–90)
- `scope` ∈ `tenant | channel | campaign | product`
- `scope_filter` (jsonb) — fritt filter (f.eks. `{channel:'meta'}`)
- `consecutive_periods` — antall like-lange perioder regelen må trigge før dispatch

### `ai_artifacts`
Versjonerte AI-genererte artefakter. `kind='profit_insights_weekly'` er ukens
oppsummering. `source_pointers` peker tilbake til (table, period) som ble brukt
som input, slik at vi kan kvalitets-måle og rev-trace.

## Attribusjons-modeller

| Modell | Hva |
|---|---|
| `last_touch` (default) | 100 % kreditt til ordrens `utm_source` mappet til kanal. |
| `time_decay` | Halv-liv 7 d (`weight = kindWeight × 0.5^(daysAgo/7)`) over kundens multi-touch-historikk siste 30 d, normalisert til sum 1. |
| `position_based` | 40 % first / 40 % last / 20 % delt på mellomliggende eksponeringer, skalert med `kindWeight` per eksponering. |

### Exposure-typer og vekter (task #3020)

Multi-touch-historikken bygges fra fire datakilder som gir ulik signal-styrke:

| Kilde | `exposureKind` | `kindWeight` | Kobling til kunde |
|---|---|---|---|
| `sessions` (utm-taggede besøk) | `click` | 0.7 | `sessions.visitor_id → orders.visitor_id` |
| `click_events` (intern ad-marketplace) | `click` | 0.7 | `click_events.visitor_id → orders.visitor_id` |
| `impression_events` (intern ad-marketplace) | `view` | 0.3 | `impression_events.visitor_id → orders.visitor_id` |
| Prior `orders` med utm_source | `order` | 1.0 | direkte via `customer_id` |

Eksempel: en kunde som ble eksponert for 5 Meta-annonser (view, kindWeight=0.3),
klikket én gang (click, 0.7) og kjøpte organisk — vil i `time_decay` gi Meta
real delvis kreditt i stedet for 0 %. `last_touch` er uendret og gir fortsatt
100 % til siste berøringspunkt.

### Kanal-mapping
`normalizeUtmSourceToChannel(utmSource, utmMedium?, referrer?)` returnerer én av:
`meta | google | tiktok | email | organic | direct | referral | other`. Aliaser:
`fb|facebook|instagram|ig|meta → meta`, `gads|adwords|google → google`, `tt|tiktok
→ tiktok`. Tomme/manglende → `direct`.

## Ad-spend-fordeling

`ad_spend`-rader for samme dag fordeles proporsjonalt med revenue innenfor
(kanal, dag). Kanaler med ad-spend men null kjøp får en egen "ad-spend only"-rad
(`product_id IS NULL`) slik at MER/ROAS ærlig viser kostnad uten avkastning.
Kampanje-ID forplanter seg til buckets innen samme kanal hvis ikke allerede satt.

### Tenant-scoping av ad_spend

`ad_spend` har historisk vært en global tabell. Vi har lagt til `tenant_id` via
`ensureMultiTenantColumns()` så snapshot-jobben kan filtrere ad-spend pr.
tenant. Legacy-rader uten `tenant_id` tolkes som tilhørende plattform-default-
tenanten `matrixcore` (`COALESCE(tenant_id, 'matrixcore')`). Ad-konnektorene
bør fra nå av stample inn riktig `tenant_id` ved sync.

### Tenant-utvalg i nattjobben

Daglig snapshot velger tenants som UNION av:
1) tenants med ordrer den dagen, og
2) tenants med ad-spend den dagen.

Dette sikrer at en tenant som brente budsjett uten å få salg likevel får en
profit_facts-rad — og altså en "spend uten avkastning"-flagg i rapporten.

## AI-insights

Nattlig kall til OpenAI `gpt-4o-mini` per tenant — siste 7 dager profit_facts +
diff mot uka før. Prompt er kortfattet norsk, max 80 ord, gated på:
- `AI_PROFIT_INSIGHTS_ENABLED` (default `true`; `false` skipper helt)
- `AI_PROFIT_INSIGHTS_BUDGET_NOK` (default 1000 NOK/mnd; sjekkes via `checkMonthlyBudget`)
- `OPENAI_API_KEY` (skipper hvis mangler — ingen krasj)

Resultat lagres som ny `ai_artifacts`-rad med versjon = `MAX(version)+1` per
(tenant, kind, period_end). UI viser siste versjon, med versjons-historikk for
kvalitets-måling. Modell og `prompt_hash` lagres for rev-trace.

## Alarm-regler & Driftsko

`evaluateProfitAlertRules()` kjører nattlig:
1. For hver aktive regel: aggreger metric over `window_days` per scope-bucket
2. For `pct_change`-operator: sammenlign med forrige like-lange vindu
3. Ved trigger: dispatch via `driftsko_alert_dispatches` (kind=`profit_rule_trigger`,
   entity_key=`${ruleId}:${scopeKey}`, dedup-vindu 24 t)
4. Oppdater `last_evaluated_at` / `last_triggered_at` på regel-raden

`consecutive_periods` > 1 er reservert for fase 2 (vi lagrer feltet, men evaluerer
ikke streaks ennå).

## Eksport

- **CSV** (`/api/admin/profit-dashboard/export.csv?days=N`): rå `profit_facts`-rader
  for valgt periode — regnskaps-team og ad-hoc analyse.
- **PDF** (`/api/admin/profit-dashboard/export.pdf?days=N`): styre-rapport med
  per-kanal sammendrag og topp-10 SKUer på netto-profitt.

## Tenant-scoping & RLS

`profit_facts` er ikke i den enforced-RLS-lista (#2867 dekker `orders`/`customers`/
`communication_logs`/`audit_logs`/`dsar_requests`). Vi fail-closer i WHERE i
stedet: `req.tenantContext.tenantId` settes av `tenantScopeMiddleware`, og
`tenantFilter(req)` returnerer `FALSE` hvis kontekst mangler.

Cohort-LTV leser fra `orders` direkte og kjører innenfor `withTenantScope` for
at orders-RLS-policyen skal kicke inn. `withTenantScope` er også brukt rundt
snapshot-jobben slik at nedstrøms enforced-tabeller (orders, withdrawal_requests
via orders) får riktig `app.current_tenant_id`-sett.

## Scheduler-integrasjon

Tre nye nattlige tasks i `server/scheduler/index.ts`:
- `ProfitFactsSnapshot` — bygger gårsdagens rader for alle aktive tenants
- `ProfitInsightsAi` — genererer ukens insight (idempotent: ny versjon per dag)
- `ProfitAlertRules` — evaluerer alle aktive regler

Alle wrappet i `withRunHistory` så de er synlige i Driftsko + automation-runs-loggen.

## Out-of-scope (fase 2)

- Multi-touch attribution med MMM (medias-mix-modellering)
- Creative-asset-bibliotek (vi henter thumbnails fra ad-konnektorer)
- Reverse-ETL ut til Looker/PowerBI
- Endring av lønnsomhetsmotorens kost-modell (vi konsumerer som den er)
- Streaks (`consecutive_periods` > 1) — feltet er lagret, men ikke evaluert
