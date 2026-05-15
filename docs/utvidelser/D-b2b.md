# D. B2B-funksjonalitet

## Status pr. mai 2026

**Levert:**
- **D1 + D3 Pris-resolver (unified)** — Tasks #2375, #2410, #2411, #2412 MERGED. `unified_price_lists` (+ `_items`, `_assignments`) er nå én sannhetskilde for B2C/B2B/abo/kampanje/wholesale. Resolver `resolveUnifiedPrice` i `server/services/profit-engine/price-resolver.ts`: kontrakt > assignment-eligible liste > beste linje (variant-eksakt > generisk, høyeste matchende `min_quantity`, fulfillment + cycle-index-filter) > listens `default_discount_pct`. Pricing-rules hektes på resultatet. Bak `UNIFIED_PRICING_ENABLED`-flagg (default OFF). Migrasjons-script `scripts/migrate-price-lists-to-unified.ts`. **Legacy `price_lists`/`b2b_price_lists` slettet** i #2412.
- **D4 Kreditt-vilkår + sjekk** — Task #2377 MERGED. Bisnode-adapter + Experian/Lindorff-skjelett (env-prefix-pattern, ingen secrets i DB). `b2b_credit_provider_config` styrer provider-valg pr. tenant. `credit_checks`-tabell med cache-TTL (30d ekte / 1t stub / 5min `not_configured`). `evaluateCreditForOrder` bruker `min(business_accounts.creditLimitOre, latestCheck.recommendedLimitOre)` — provider kan stramme inn, aldri utvide. Override-policy: `manual` aldri kjørbar, `stub` kun i dev/test. Audit-logger på alle sjekker (også cache-treff merket `fromCache=true`). Se `docs/architecture/b2b-credit.md`.
- **Profit Engine fase 1–3** (#2372, #2373, #2374) — kost-stack-kalkulator, faktisk margin-snapshot pr. ordre i `orders_actual_economics` (recompute ved fulfillment/return, marketing CAC fra `ad_spend`), LTV/kampanje-tak/B2B-tilbuds-bygger. Leverer det økonomiske fundamentet RFQ-flyten (D5) og volum-trapper (D6) trenger.
- **Tripletex ekte API** (#2376) — token-cache, retries med backoff, idempotens via `accounting_sync_log`. Klargjør for B2B-faktura-checkout med riktige bilag.

**Gjenstår:**
- D1 Volum-rabatter (kjøp 100+ → -10%) — datamodell finnes, mangler UI/policy
- D2 Bedriftskontoer-UI + felles handlevogn + kjøps-godkjenningsflyt (datamodellen `business_accounts`/`business_users`/`purchase_approvals` finnes)
- D3 Multi-currency i pris-listene (NOK kun i dag)
- D5 RFQ → Quote → Order full flyt med PDF-utsending og kunde-aksept
- D6 Kontrakts-priser (volum-trapper med årlig tracking + auto-justering)
- Forfalls-pipeline (purring 1-2-3 + inkasso-eksport)
- B2B-faktura-checkout-variant (faktura-only, ingen kort)

## Mål + verdi
Åpner B2B-vertikalen som krever helt andre mekanismer enn B2C: kundespesifikke priser, bedriftskontoer med innkjøpere, kreditt-vilkår, RFQ-flyt. Verdien er at vi kan tilby både B2C og B2B på samme plattform — hvor B2B-kundene typisk har høyere gjennomsnittsverdi og lengre kundeforhold.

## Funksjoner

### D1. Kundespesifikke priser + rabatter
- Pr (kunde, produkt) overstyring av pris.
- Pris-ark (`price_lists`) som tildeles kunde-segmenter.
- Volum-rabatter (kjøp 100+ → -10%, 500+ → -15%).
- Kampanje-rabatter overlagt (admin styrer rekkefølge).

### D2. Bedriftskontoer
- En `business_account` har én eller flere `business_users` (innkjøpere).
- Roller pr innkjøper: `admin`, `purchaser`, `viewer`.
- **Kjøps-godkjenning**: ordre over X kr må godkjennes av admin.
- Felles handlevogn / favoritt-lister pr konto.
- Felles ordre-historikk for hele kontoen.

### D3. Pris-listener (multi-currency)
- Definerbart pris-ark pr (valuta, segment, gyldighetsperiode).
- En kunde knyttet til riktig liste basert på land + segment.
- Auto-konvertering til riktig valuta i checkout.
- Tilbake-kompatibel med eksisterende NOK-baserte ordre.

### D4. Kreditt-vilkår + faktura-betingelser
- Pr kunde: kreditt-grense, betalings-frist (NET 14/30/60/90).
- Auto-blokk hvis utestående > grense.
- Kreditt-sjekk (Bisnode/Lindorff/Experian-integrasjon).
- Forfallsoppfølging (purring 1, 2, 3 → inkasso).
- Egen "B2B-faktura"-checkout (ingen kortbetaling, bare faktura).

### D5. Tilbudsmotor (RFQ → Quote → Order)
- Kunde sender forespørsel via produkt-side eller skjema.
- Selger får varsel, ser kunde-historikk, lager tilbud (linjer + rabatter + frist).
- Tilbud sendes som PDF + lenke til kunde.
- Kunden aksepterer → konverteres automatisk til ordre.
- Tilbuds-historikk + status (draft, sent, viewed, accepted, expired).

### D6. Kontrakts-priser (volum-trapper)
- Avtale: "Kunde X får pris Y på produkt Z hvis årlig volum > 1000 stk".
- Auto-tracking av volum, varsel når trinn nås.
- Auto-justering av fremtidige ordrer (eller refundering med credit-note ved årsslutt).

## Verktøy + tredjeparts-tjenester
- **Bisnode/Lindorff API** for norsk kreditt-sjekk
- **Tripletex** (vi har integrasjon) for fakturering — utvid med B2B-spesifikke felter
- **PDF-generering** for tilbud (vi har grunnlag)
- **`zod`** for tilbuds-validering
- Eksisterende e-post (`Resend`) for tilbuds-utsendelse

## Backend vi setter opp selv
- `server/services/b2b/` — kjerne:
  - `business-accounts.ts` — kontoer + medlemmer
  - `price-lists.ts` — pris-ark + tildeling
  - `customer-pricing.ts` — pris-resolver pr (kunde, produkt)
  - `credit.ts` — kreditt-grenser, sjekk, forfall
  - `quotes.ts` — tilbuds-livssyklus
  - `volume-tracking.ts` — kontrakts-pris-overvåking
- Utvidelse av `server/services/checkout-pipeline/` med B2B-checkout-variant (faktura + godkjenning).
- `server/scheduler/credit-jobs.ts` — daglig forfalls-sjekk + purring.

## Datamodell-skisse

```ts
// shared/schema/b2b.ts
business_accounts (id, tenant_id, name, org_number, billing_address_jsonb, credit_limit_ore, payment_terms_days, status)
business_users (id, business_account_id, customer_id, role, can_approve_above_ore, created_at)
purchase_approvals (id, order_id, requested_by_user_id, approver_user_id, status, requested_at, decided_at, comment)

price_lists (id, tenant_id, name, currency, valid_from, valid_to)
price_list_items (price_list_id, product_id, variant_id, price_ore, min_quantity)
customer_price_list_assignments (customer_id, price_list_id, priority)

quotes (id, tenant_id, business_account_id, customer_id, status, subtotal_ore, vat_ore, total_ore, valid_until, sent_at, viewed_at, accepted_at, converted_order_id)
quote_lines (id, quote_id, product_id, variant_id, quantity, unit_price_ore, discount_ore)

credit_checks (id, customer_id, provider, score, raw_response_jsonb, checked_at)
overdue_invoices_view -- materialized view for forfalls-oversikt

contract_pricing_agreements (id, business_account_id, product_id, tier_jsonb, year, current_volume, status)
```

## Public API-endepunkter
- `GET /api/v1/business-accounts/:id`
- `POST /api/v1/business-accounts/:id/users`
- `GET /api/v1/price-lists`
- `POST /api/v1/quotes` — opprett tilbud
- `POST /api/v1/quotes/:id/send`
- `POST /api/v1/quotes/:id/accept`
- `GET /api/v1/customers/:id/pricing?product_id=...` — gir gjeldende pris
- `POST /api/v1/orders` (utvidet med `business_account_id`, `payment_terms`, `purchase_order_ref`)

## UI-overflater i admin
- **B2B-hub** (under `/admin/salg/b2b`):
  - Bedriftskontoer (liste, detaljer, brukere, kreditt, ordre-historikk)
  - Pris-listener (opprett, tildel kunder, volum-trapper)
  - Tilbud (kø av åpne, statistikk, konvertering)
  - Kreditt-overvåking (forfall, blokk, purring-status)
- **Kjøps-godkjenning** (under `/admin/salg/godkjenninger`):
  - Pending-kø, en-klikks godkjenn/avvis
- **Min side (kunde-portal) — B2B-utvidelser**:
  - Skift mellom personlig konto / bedriftskonto
  - Innkjøps-historikk for hele kontoen
  - Pending-godkjenninger for innkjøpere
  - Kreditt-saldo + forfalls-oversikt

## Avhengigheter
- **A. BaaS** — pris-resolver eksponert som API for fronter.
- **C. PIM** — variant-priser hentes fra master.
- Eksisterende fakturering + Tripletex-integrasjon utvides.

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Bedriftskontoer + medlemmer + felles ordre-historikk | 1.5 uker |
| **MVP-2** | Pris-listener + kundespesifikke priser (uten volum-trapper) | 2 uker |
| **V1** | Faktura-checkout med kreditt-grense + Bisnode-sjekk | 2 uker |
| **V1.1** | Kjøps-godkjennings-flyt | 1.5 uker |
| **V2** | RFQ → tilbud → ordre-flyt med PDF | 3 uker |
| **V2.1** | Volum-rabatter + kontrakts-priser | 2 uker |
| **V3** | Forfalls-pipeline (purring 1-2-3, inkasso-eksport) | 1.5 uker |

## Risiko + åpne valg
1. **B2B-checkout-variant** — bygger vi en helt ny flyt eller utvider eksisterende? Anbefaler utvidelse med `mode: "b2c" | "b2b"`.
2. **Kreditt-sjekk-leverandør** — Bisnode er etablert for Norge, men dyrt. Alternativ: Experian, Lindorff, Dun & Bradstreet. Bør tilby pluggbar.
3. **Multi-currency-strategi** — bruke ECB daglig kurs eller binde seg til en provider (Stripe konvertering, Wise)?
4. **Tilbuds-PDF-format** — egen design eller bygge på faktura-template?
5. **Inkasso-håndtering** — auto-eksporter til inkasso-byrå (Lindorff, Visma) eller manuell?
