# Lønnsomhetsmotor — analyse og designforslag

**Mål:** Ett samlet verktøy som til enhver tid svarer på *"hva tjener vi på dette produktet, og hva kan vi ta oss råd til?"* — fra innkjøps-/produksjonskost helt fram til levert hos kunde, inkludert variable kostnader som markedsføring, og justert mot kundens forventede levetid (LTV).

Verktøyet skal støtte:
- Utregning av utsalgspris (B2C, B2B, abonnement) ut fra ønsket margin
- Maks-rabatt og kampanje-tak ("hvor lavt kan vi gå før vi taper penger?")
- B2B-tilbud i sanntid med kontrakts- og volum-rabatter
- Rapport-side som viser *faktisk* drift (ikke bare estimater)

---

## 1. Hva vi har i dag

### 1.1 To prisliste-implementasjoner (parallell-eksistens)

| Modul | Tabeller | Brukes av |
|---|---|---|
| **Sales Engine (eldre, task #451)** | `price_lists`, `price_list_items`, `price_list_assignments` | Manuelle ordre + tilbud (`sales_offers`), `server/routes/sales-engine.ts` |
| **B2B-modul (task #2297)** | `b2b_price_lists`, `b2b_price_list_items`, `b2b_customer_price_list_assignments`, `contract_pricing_agreements`, `business_accounts` | Bedriftskunde-flyt, kontrakts-priser, volum-trapper |

**Pris-resolver i B2B** (`server/services/b2b/price-resolver.ts`): kontrakt > prisliste > standard, med volum-rabatt og prioritet-felt.

**Gap:** De to systemene snakker ikke sammen. En B2B-bruker kan ende opp med to ulike priser avhengig av om ordren går via Sales Engine eller B2B-flyten.

### 1.2 Kost-data per produkt

| Felt | Tabell | Forklaring |
|---|---|---|
| `cost_price_ore` | `products` | Innkjøps-/produksjonskost |
| `cost_basis_source` | `products` | `manual` eller `po_weighted_avg` (fra innkjøpsordrer) |
| `weight_grams` | `products` | Brukes til frakt-estimat |
| `cogs_per_unit` | `product_economics` | COGS for abonnement-kalkyle |
| `shipping_cost_intro` / `_recurring` | `product_economics` | Frakt for første og påfølgende sendinger |
| `platform_fee_percent` | `product_economics` | PSP-gebyr-estimat |
| `expected_retention_months` | `product_economics` | LTV-input (statisk antakelse) |

### 1.3 MVA

`country_vat_rates` per land, snapshot på `order_items` og `orders.vat_rate_override`. Dette virker.

### 1.4 Markedsførings-kost

| Tabell | Innhold |
|---|---|
| `ad_spend` | Daglig spend per plattform/kampanje |
| `ad_performance_snapshots` | Spend, klikk, konverteringer per kreativ-variant |

**Beregnes ad-hoc i** `server/services/sales-dashboard-service.ts`:
- `breakEvenCpa` utledes fra LTV i `product_economics`
- CAC/ROAS kobles via UTM på ordre mot ad_spend

### 1.5 Hvor margin regnes ut i dag

1. **Produkt-nivå** (`computeEconomics` i sales-dashboard-service): `introMargin = introRevenue - COGS - platformFee`, LTV på 6/12 mnd
2. **Regnskap** (`accounting/report-service.ts`): aggregerer ordreverdi + MVA, men ikke netto lønnsomhet inkl. marketing per ordre
3. **B2B price-resolver**: bare pris ut, ingen margin-sjekk

**Ingen sentral motor finnes.** Hver flyt regner sitt eget.

---

## 2. Hva som mangler (gap-analyse)

| Mangel | Konsekvens i dag |
|---|---|
| Ingen sentral *cost stack* per produkt (COGS + frakt inn + frakt ut + fulfillment + retur + PSP + marketing) | Kan ikke svare på "hva er sann margin?" |
| Marketing-kost ikke snapshot på ordre | Margin per ordre er estimert, ikke faktisk |
| Variabel fraktkost mangler — flate satser brukes | Tunge produkter undervurderer frakt, lette overvurderer |
| Fulfillment-kost (plukk/pakk) er ikke modellert | Mangler i alle marginer |
| Retur-kost (returfrakt + restocking + destruksjon) finnes ikke | Returrate vises, men ikke kostnaden |
| LTV bruker statisk `expected_retention_months` | Margin-justering er ikke evidens-basert |
| Ingen "what-if"-kalkulator | Pris-beslutninger tas på magefølelse |
| Sales Engine og B2B bruker ulike prislister | Inkonsistente priser, dobbelt vedlikehold |
| Ingen "max-rabatt"-grense | Kampanjer kan settes til tap uten varsling |
| Abo-pris regnes ikke mot CAC + churn | Kan tape penger på vekst |

---

## 3. Foreslått modul: **Lønnsomhetsmotor** (`server/services/profit-engine/`)

Én sentral tjeneste som alle pris- og kampanje-flyter konsulterer. Tre lag:

```
┌─────────────────────────────────────────────────────────────┐
│  UI                                                          │
│  • Pris-kalkulator (admin)  • Lønnsomhetsrapport             │
│  • B2B-tilbud-bygger        • Kampanje-rabatt-tak            │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│  ProfitEngine (server/services/profit-engine/)               │
│  • computeCostStack(productId, scenario)                     │
│  • computePriceForMargin(productId, targetMargin, channel)   │
│  • computeMaxDiscount(productId, channel)                    │
│  • computeLtvAdjustedCac(productId, segment)                 │
│  • computeActualMargin(orderId)         ← faktisk, post-hoc  │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│  Datakilder                                                  │
│  products • product_economics • product_cost_components NEW  │
│  shipping_rate_cards NEW • ad_spend • return_requests        │
│  customer_history (LTV) • orders (faktisk margin-snapshot)   │
└──────────────────────────────────────────────────────────────┘
```

### 3.1 Cost stack — alle ledd som skal med

**Per enhet (variable kostnader):**
1. **COGS** — innkjøp eller produksjon (fra `products.cost_price_ore` eller veid snitt fra PO)
2. **Frakt inn** (landed cost) — toll, frakt fra leverandør, fordelt per enhet
3. **Lager-/håndteringskost** — fast øre per enhet (lager-leie / antall enheter)
4. **Fulfillment** — plukk + pakk + emballasje per ordrelinje
5. **Frakt ut** — variabel fra `shipping_rate_cards` basert på vekt/sone
6. **PSP-gebyr** — % + fast øre per transaksjon, per betalingsmetode
7. **Retur-reserve** — `historical_return_rate * (returfrakt + restocking + destruksjon)`
8. **MVA** — håndteres separat i pris-visning

**Per kunde (CAC):**
9. **Marketing CAC** — `ad_spend / nye_kunder` per kanal/segment, snapshot ved konvertering
10. **Onboarding/freebies** — gratis prøver, intro-rabatter, gavekort

**Per kunde over tid (LTV):**
- **Forventet bruttoinntekt** = `gjennomsnitts-ordre * forventet ordrer-i-livstid`
- **LTV-justert margin** = `(LTV - sum_kost - CAC) / LTV`
- **Maks tillatt CAC** = `LTV * målmargin` (break-even-CPA-grense)

### 3.2 Kanaler / scenarier

Motoren regner per *scenario* — samme produkt har ulike kost-stacker:

| Scenario | Forskjell |
|---|---|
| `b2c_single` | Standard frakt + PSP, ingen volum-rabatt |
| `b2c_subscription` | Lavere frakt (recurring), høyere LTV, lavere CAC fordelt |
| `b2b_contract` | Egen pris, faktura-PSP (lavere gebyr), volum-rabatt, kreditt-tap-reserve |
| `b2b_quote` | Som over + tilbud-spesifikk margin |
| `campaign` | Aktiv kampanje-rabatt, sjekk mot maks-rabatt-tak |
| `wholesale_cross_org` | Cross-org wholesale-avtale, internpris |

---

## 4. Datamodell — nye tabeller

```ts
// shared/schema/profit-engine.ts

product_cost_components {
  product_id, tenant_id,
  component_type: 'cogs' | 'inbound_freight' | 'storage' | 'fulfillment'
                | 'return_reserve' | 'overhead_allocation'
  amount_ore: int,                    // fast beløp per enhet
  amount_pct: numeric,                // ELLER prosent av salgspris
  source: 'manual' | 'po_avg' | 'computed' | 'rate_card'
  effective_from, effective_to        // historikk
}

shipping_rate_cards {
  carrier, zone, weight_min_grams, weight_max_grams,
  base_cost_ore, per_kg_ore, fuel_surcharge_pct, tenant_id
}

psp_fee_schedules {
  provider: 'stripe' | 'vipps' | 'klarna' | 'invoice',
  scheme: 'card' | 'mobilepay' | 'bnpl' | 'invoice',
  fixed_fee_ore, percent_fee, tenant_id
}

product_margin_snapshots {            // beregnet daglig av scheduler
  product_id, tenant_id, scenario,
  cogs_ore, inbound_freight_ore, fulfillment_ore, outbound_freight_ore,
  psp_fee_ore, marketing_cac_ore, return_reserve_ore,
  recommended_price_ore, current_price_ore,
  contribution_margin_ore, contribution_margin_pct,
  ltv_ore, ltv_adjusted_margin_pct,
  computed_at
}

orders_actual_economics {             // faktisk per ordre, snapshot ved fullført
  order_id, tenant_id,
  cogs_ore, inbound_freight_ore, fulfillment_ore, outbound_freight_ore,
  psp_fee_ore, marketing_cac_ore, return_cost_ore,
  gross_revenue_ore, vat_ore,
  contribution_margin_ore
}

pricing_rules {                       // "ikke selg under X", "minst Y % margin"
  scope: 'product' | 'category' | 'brand' | 'tenant',
  scope_id,
  channel: 'b2c' | 'b2b' | 'subscription' | 'campaign',
  min_margin_pct, min_price_ore, max_discount_pct,
  active, created_by
}

ltv_segments {                        // observert LTV per segment
  tenant_id, segment_key,             // e.g. "b2c-active", "b2b-vip", "b2c-churned"
  avg_orders_per_lifetime, avg_order_value_ore,
  observed_retention_months, churn_rate,
  computed_at
}
```

**Nye felt på eksisterende:**
- `orders.marketing_acquisition_cost_ore` — snapshot fra kampanje-data
- `orders.fulfillment_cost_ore` — fra rate-card eller faktisk
- `order_items.landed_cost_ore` — COGS + frakt inn

---

## 5. UI

### 5.1 Pris-kalkulator (`/admin/pris-kalkulator`)

En interaktiv side hvor man:

1. Velger produkt
2. Ser cost stack (alle komponenter i en tydelig "vannfall"-visning):
   ```
   COGS                 120,00 kr
   + Frakt inn            8,50 kr
   + Lager                3,20 kr
   + Fulfillment         12,00 kr
   + Frakt ut            49,00 kr  (Bring, Norge sone 1, 350 g)
   + PSP-gebyr           ~7,40 kr  (Stripe kort 1.4% + 1,80)
   + Retur-reserve        4,80 kr  (3% returrate × 160 kr)
   + Marketing CAC      180,00 kr  (Meta, B2C-segment)
   ─────────────────────────────
   Sum kost            384,90 kr
   ```
3. Slider: "Ønsket margin" — viser foreslått pris
4. Slider: "Pris ut" — viser margin og om vi treffer pricing-rules
5. **What-if**: "Hva om jeg gir 20 % rabatt?" → grønt/rødt lys
6. **Per scenario-kolonner**: B2C / B2B / Abo / Kampanje side om side
7. **LTV-panel**: "Forventet LTV: 1 240 kr — du kan bruke opptil 620 kr på CAC"

### 5.2 B2B-tilbud-bygger (utvidelse av `B2B.tsx`)

Når man bygger et tilbud:
- Live margin-visning per linje
- Rød ramme om en linje bryter `pricing_rules.min_margin_pct`
- "Foreslå pris for 25 % margin"-knapp
- Volum-trapp-genererer: "For ordre over 100 stk kan vi tilby X kr"

### 5.3 Kampanje-rabatt-tak

Når man oppretter en kampanje:
- Velg produkter
- Sett rabatt
- Motoren viser: "Denne rabatten gir negativ margin på 3 av 12 produkter — vil du eksklud­ere dem?"

### 5.4 Lønnsomhets-rapport (`/admin/lonnsomhet-rapport`)

Faktisk drift, ikke estimat:

- **Produkt-tabell**: pris, kost, faktisk margin (snitt siste 30 d), differanse mot estimert margin
- **Kanal-sammenligning**: B2C vs B2B vs Abo vs Kampanje
- **Top 10 lønnsomme** / **Bunn 10**
- **Margin-erosjon-graf**: faktisk vs estimert over tid (avdekker kost-drift)
- **CAC vs LTV per kanal**: er vi i pluss?
- **Retur-tap**: hvilke produkter koster oss mest i returer?
- **Eksport**: CSV til regnskap

---

## 6. Beregnings-motor: nøkkel-funksjoner

```ts
// server/services/profit-engine/index.ts

interface CostStack {
  cogs_ore: number;
  inbound_freight_ore: number;
  storage_ore: number;
  fulfillment_ore: number;
  outbound_freight_ore: number;
  psp_fee_ore: number;
  return_reserve_ore: number;
  marketing_cac_ore: number;
  total_ore: number;
  components: Array<{ type: string; amount_ore: number; source: string }>;
}

computeCostStack(productId, {
  scenario: 'b2c' | 'b2b' | 'subscription' | 'campaign',
  quantity?: number,
  shippingZone?: string,
  paymentMethod?: 'card' | 'invoice' | 'vipps' | 'klarna',
  segment?: string,                   // for CAC-lookup
}): CostStack

computePriceForMargin(productId, scenario, targetMarginPct): {
  recommendedPriceOre: number;
  costStack: CostStack;
  warnings: string[];                  // f.eks. "under min_price_ore"
}

computeMaxDiscount(productId, scenario, currentPriceOre): {
  maxDiscountPct: number;              // før vi bryter pricing-rules
  floorPriceOre: number;               // absolutt minste pris
  explanation: string;
}

computeLtvAdjustedCac(productId, segment): {
  ltvOre: number;
  maxAllowedCacOre: number;            // LTV × målmargin
  currentCacOre: number;               // faktisk siste 30 d
  status: 'healthy' | 'tight' | 'unprofitable';
}

snapshotOrderEconomics(orderId): void   // kjøres når ordre fullført
recomputeProductSnapshots(): void       // nattlig scheduler-jobb
```

---

## 7. Integrasjoner mot eksisterende moduler

| Modul | Hva endrer seg |
|---|---|
| **B2B price-resolver** | Bruker `ProfitEngine.computeMaxDiscount` for å validere kontrakt-priser |
| **Sales Engine** | Tilbud-bygger viser margin per linje |
| **Kampanje-publisering** | Sjekker `pricing_rules` før Meta/Google-publisering |
| **Storefront checkout** | Snapshotter CAC + fulfillment på `orders` ved fullført |
| **Marketing flow-bygger** | Triggere kan bruke "produkt-margin < X" som condition |
| **Accounting report** | Lønnsomhets-rapport blir egen seksjon, kobles mot regnskap |
| **Sales-dashboard-service** | `computeEconomics` flyttes inn i ProfitEngine — én sannhet |
| **Subscription pricing** | Abo-pris valideres mot LTV + churn fra `ltv_segments` |

---

## 8. Faser (forslag til oppdeling)

**Fase 1 — Fundament (ny task):**
- Schema for `product_cost_components`, `shipping_rate_cards`, `psp_fee_schedules`, `pricing_rules`
- `ProfitEngine.computeCostStack()` + `computePriceForMargin()`
- Admin-UI: pris-kalkulator (read-only først)
- Migrasjon: flytt `product_economics`-felter inn som cost-components

**Fase 2 — Faktiske tall (ny task, avhenger av Fase 1):**
- Snapshot av CAC + fulfillment på `orders` ved fullført
- `orders_actual_economics`-tabell + scheduler
- Lønnsomhets-rapport-side med faktiske tall

**Fase 3 — LTV + automatikk (ny task):**
- `ltv_segments` med observert data fra `customer_history`
- `computeLtvAdjustedCac()`
- Kampanje-tak (advarsel ved publisering)
- B2B-tilbud-bygger med live margin

**Fase 4 — Konsolidering (ny task):**
- Slå sammen Sales Engine `price_lists` med B2B-prislister (én sannhet)
- Pricing-rules håndheves automatisk i alle pris-flyter

---

## 9. Avhengigheter

- Fraktrater krever oppdaterte rate-cards fra PostNord/Bring (kan importeres fra deres API eller manuelt vedlikeholdes)
- PSP-fee-schedules må vedlikeholdes per provider (sjelden endring)
- LTV-data forutsetter at `customer_history` har minst 3–6 mnd historikk (vi har det)

---

## 10. Hva dette løser konkret for deg

> "Hva er minste pris jeg kan ta for produkt X i B2B-kontrakt med 200 stk?"

→ Pris-kalkulator: velg produkt, scenario `b2b_contract`, kvantum 200 → returnerer floor-pris og foreslått pris for 20 % margin

> "Kan jeg kjøre 30 % rabatt-kampanje på Ditt Produkt-serien?"

→ Kampanje-builder: viser hvilke produkter som tåler det, hvilke som blir ulønnsomme

> "Hva er sann margin på abonnementet vårt etter CAC?"

→ Lønnsomhets-rapport: scenario `subscription`, ser LTV-justert margin per produkt

> "Hvor mye kan jeg bruke på Meta-annonsering for produkt X?"

→ LTV-panel: viser maks tillatt CAC for ønsket margin
