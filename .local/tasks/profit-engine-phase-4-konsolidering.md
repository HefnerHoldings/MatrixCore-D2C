# Lønnsomhetsmotor Fase 4 — Konsolidering av prislister

## What & Why
I dag finnes to parallelle prisliste-systemer: Sales Engine (`price_lists`, brukt av manuelle ordre/tilbud) og B2B (`b2b_price_lists`, brukt av bedriftskunde-flyt). De snakker ikke sammen, så samme kunde kan få ulik pris avhengig av hvilken flyt ordren går gjennom. Fase 4 slår dem sammen til én sannhet og koble alt mot ProfitEngine slik at pricing-rules håndheves uansett hvor pris settes.

## Done looks like
- Én prisliste-tabell (`unified_price_lists`) erstatter `price_lists` og `b2b_price_lists`. Alle eksisterende rader migreres med kanal-tag (`b2c`, `b2b`, `wholesale_cross_org`) bevart.
- Én pris-resolver som dekker både Sales Engine og B2B-flyten — alltid via ProfitEngine. Resolusjons-rekkefølge: kontrakt > prisliste-tilordning > standard, med samme dimensjons-rangering som cost components (kanal, fulfillment-metode, syklus).
- Sales Engine sin tilbud-bygger og B2B-tilbud-bygger bruker samme bygger-komponent (gjenbruk fra Fase 3).
- Alle pris-flyter (manuell ordre, B2B-quote, abo-fornyelse, kampanje-publisering, storefront checkout) konsulterer ProfitEngine for pricing-rules — `block`-rules stopper, `warn`-rules logges.
- Ingen referanser til `price_lists` / `b2b_price_lists` igjen i koden. Tabellene fjernes etter at backfill er verifisert.
- Dokumentasjon oppdatert: én resolusjons-flyt, én vedlikeholdsside i admin.

## Out of scope
- Endring av kontrakt-data-modellen (`contract_pricing_agreements`) — beholdes som er, men kobles mot unified resolver.
- Auto-import av eksterne prislister (vurderes som follow-up).

## Datamodell
- Ny tabell `unified_price_lists`:
  - `id`, `tenant_id`, `organization_id` NULL, `brand_id` NULL
  - `name`, `currency`, `channel` (b2c | b2b | subscription | campaign | wholesale_cross_org | all)
  - `priority` int (høyere vinner ved konflikt)
  - `effective_from`, `effective_to`
  - `active`, `created_by`, `created_at`
- Ny tabell `unified_price_list_items`:
  - `id`, `price_list_id`, `product_id`
  - `price_ore`, `min_quantity`, `discount_pct` NULL
  - `fulfillment_method` (samme dimensjon som cost components — eller `all`)
  - `cycle_index_min`, `cycle_index_max` NULL (for abo)
  - `effective_from`, `effective_to`
- Ny tabell `unified_price_list_assignments`:
  - `id`, `price_list_id`, `customer_id` NULL, `business_account_id` NULL, `customer_segment` NULL
  - `priority`, `effective_from`, `effective_to`
- Indekser for rask resolver-lookup.
- `contract_pricing_agreements` beholdes som overstyrings-lag (høyere prioritet enn unified price list).

## Resolver
- `resolveUnifiedPrice(productId, scenario, customerContext)` i `server/services/profit-engine/price-resolver.ts`:
  1. Sjekk `contract_pricing_agreements` for kunde × produkt
  2. Sjekk `unified_price_list_assignments` for kunde/segment, ranger på priority + effective-window
  3. Slå opp matchende `unified_price_list_items` for produkt × kanal × fulfillment-metode × syklus
  4. Fall-back til `products.price_ore`
  5. Kjør `evaluatePricingRules` på resultatet, returner pris + brokenRules
- All eksisterende `b2b/price-resolver.ts`-logikk flyttes hit som tynn shim.

## Migrasjon
- Skript `scripts/migrate-price-lists-to-unified.ts`:
  - Les `price_lists` + items + assignments → opprett tilsvarende `unified_*`-rader med `channel='b2c'` (eller `b2b` der `price_lists.is_b2b=true` finnes)
  - Les `b2b_price_lists` + `b2b_price_list_items` + `b2b_customer_price_list_assignments` → opprett tilsvarende `unified_*`-rader med `channel='b2b'`
  - Idempotent (skip eksisterende), dry-run-modus, log-fil per kjøring
- Verifiserings-skript som sammenligner pris-resolusjon før og etter (kjør for utvalg av kunde × produkt-kombinasjoner) og rapporterer avvik.

## Integrasjoner
- **Sales Engine** (`server/routes/sales-engine.ts`): bytt pris-lookup til `resolveUnifiedPrice`.
- **B2B-modul** (`server/services/b2b/`, `server/routes/admin-b2b.ts`): tynn shim som kaller `resolveUnifiedPrice`.
- **Storefront checkout**: bruker `resolveUnifiedPrice` med `customerContext` fra session.
- **Abo-fornyelse** (`subscription-pricing.ts`): kaller `resolveUnifiedPrice` med `cycleIndex` for å støtte intro vs recurring vs lojalitet-rebate.
- **Kampanje-publisering**: validering bruker `resolveUnifiedPrice` for å regne effektiv pris etter rabatt.

## UI
- Én `/admin/prislister`-side erstatter dagens to (Sales Engine + B2B). Filter: kanal, kunde-segment, brand, status. Editor med pris × kanal × fulfillment-metode × syklus-matrise.
- Kontrakt-priser håndteres fortsatt i B2B-modulen (kobles automatisk).

## Steps
1. **Schema + ensure-tables** — Opprett `unified_price_lists`, `unified_price_list_items`, `unified_price_list_assignments`. `npm run db:push -- --force`.
2. **Migrasjons-skript** — Skriv `scripts/migrate-price-lists-to-unified.ts` med dry-run, idempotens og verifiserings-rapport. Test mot kopi av prod-data.
3. **`resolveUnifiedPrice`** — Implementer i ProfitEngine. Enhetstester for resolusjons-rekkefølge, dimensjons-matching, fall-back, pricing-rules-integrasjon.
4. **Sales Engine + B2B refactor** — Bytt pris-lookup til `resolveUnifiedPrice`. Behold gammel resolver som fall-back bak feature-flag i én sprint.
5. **Storefront + checkout + abo + kampanje** — Hekt inn `resolveUnifiedPrice` der pris regnes ut. Sørg for at `cycleIndex` sendes ved abo-fornyelse.
6. **Unified prislister-UI** — Bygg én side i admin med filtre, editor og kanal/metode/syklus-matrise. Erstatter eksisterende to.
7. **Tester + verifiserings-rapport** — Kjør verifiseringsskript som regner gammel vs ny pris for tilfeldig utvalg av kunde × produkt og krever 100 % match (eller dokumentert avvik). Integrasjonstester for hele flyten.
8. **Cleanup** — Fjern `price_lists`, `b2b_price_lists` og deres items/assignments-tabeller etter at feature-flag er fjernet og prod-trafikk har kjørt ny resolver i minst én uke. Drop kolonner i drizzle-schema og kjør `db:push`.
9. **Dokumentasjon** — Oppdater `docs/architecture/19-profit-engine.md` og `docs/architecture/02-data-model.md` med endelig prisliste-modell. `replit.md` Pointers + gotcha om at all pris-resolusjon nå går via ProfitEngine.

## Relevant files
- `shared/schema/b2b.ts`
- `shared/schema/discounts.ts`
- `server/services/b2b/price-resolver.ts`
- `server/routes/sales-engine.ts`
- `server/routes/admin-b2b.ts`
- `server/services/subscription-pricing.ts`
- `server/services/profit-engine/` (Fase 1–3)
- `client/src/pages/admin/_shell/`
- `replit.md`
