# Produkter pris-grunnmur og pris-historikk

## What & Why
`shared/schema/intelligence.ts:15` — `products.basePrice = integer("base_price")` uten enhets-suffix. Linje 16 har `currency: text("currency")` uten default. Linje 85 har **et duplisert pris-felt** i jsonb: `priceInfo: jsonb("price_info").$type<{ price: number; currency: string }>()`. To kilder for samme tall uten constraint som tvinger dem til å være like — den siste skrivingen vinner. Til sammenligning er hele `inventory-ext.ts` rent (`bundles.price_ore`, `purchase_orders.total_ore`, `purchase_order_lines.unit_price_ore`).

Konsekvensen er samme 100x feilfaktur-risiko som Abo-A1 (#1866). Når Ditt Selskap legges til med varierende valuta-mix vil det eksplodere. Saken rydder enheten på `products`, dropper jsonb-en, innfører pris-historikk og kostpris/margin i én operasjon for å unngå dobbel migrasjon.

## Done looks like
- `products.base_price_ore` (omdøpt fra `base_price` via direkte `ALTER TABLE` — Drizzle-rename er blokkert per replit.md). Migrasjons-test som først kjører en SQL-spørring mot prod-DB for å verifisere at alle eksisterende verdier ser ut som øre (heuristikk: `> 1000` for et premium-produkt) før rename.
- `products.price_info`-jsonb dropet. Hvis vi trenger valuta per produkt: `products.currency` settes `notNull().default('NOK')`.
- `products.compare_at_price_ore` (kampanje/strikethrough-pris) lagt til.
- `products.cost_price_ore` (manuell kost) + `products.cost_basis_source` enum: `manual`/`po_weighted_avg`. Default `po_weighted_avg`.
- Ny tabell `product_price_history` (samme mønster som plan-versjonering i Abo-A1): `product_id`, `base_price_ore`, `compare_at_price_ore`, `cost_price_ore`, `actor_id`, `actor_email`, `created_at`, `reason`. INSERT ved hver pris-mutasjon.
- Marginvisning i `Produkter.tsx` og `ProduktDetaljDrawer.tsx`: viser `margin_pct = (base - cost) / base` med fargekoding (rød < 20 %, gul < 35 %, grønn ≥ 35 %, justerbart i `system_settings`).
- Rullerende kostpris-job: scheduler beregner vektet snitt av siste 90 d PO-mottak per SKU og oppdaterer `cost_price_ore` der `cost_basis_source='po_weighted_avg'`.
- WooCommerce-import oppdatert til å konvertere kroner→øre eksplisitt og logge enhet i import-event.
- Admin-UI bruker `formatCurrency` (sentral helper fra Ordre-#1863) for all pris-visning.
- Test som setter pris i admin og verifiserer at storefront-API leser samme tall i samme enhet.

## Out of scope
- Variants-tabell (egen sak, P4).
- Storefront-cache-invalidering (egen sak, P2).
- Plan-versjonering for abo (Abo-A1 #1866 — koordineres tett, men separat schema).

## Steps
1. **Audit prod-DB** — Read-only spørring mot `products.base_price`-distribusjon for å bekrefte at alle verdier er øre. Hvis blandet: skriv migration som ganger med 100 for de som ser ut som kroner, dokumenter hver rad.
2. **Skjema-rydding** — Direkte `ALTER TABLE` for rename + drop `price_info` + add `compare_at_price_ore` + `cost_price_ore` + `cost_basis_source` + `currency` notNull-default. Drizzle-schema oppdatert tilsvarende.
3. **Ny `product_price_history`-tabell** med `index(product_id, created_at)`.
4. **Service-sweep** — Søk-erstatt `product.basePrice` → `product.basePriceOre` overalt. Fjern alle uses av `priceInfo`.
5. **WooImport** — `server/services/store-import/index.ts` — eksplisitt `Math.round(price * 100)` med assertion at kilde er kroner.
6. **Pris-mutasjon-hook** — Sentral `updateProductPrice(...)`-helper i `inventory-service.ts` (eller eget) som inserter i `product_price_history` og invaliderer cache (koordineres med P2).
7. **Margin-aggregat-endepunkt** + UI-kort i `Produkter.tsx` (margin-kolonne) og `ProduktDetaljDrawer.tsx` (margin-trend de siste 12 mnd basert på pris-historikk).
8. **Kostpris-scheduler** — Daglig jobb i `server/scheduler/` som regner ut PO-vektet snitt.
9. **Tester** — Unit-test for konvertering, integration-test for admin → storefront pris-konsistens, snapshot-test for pris-historikk.

## Relevant files
- `shared/schema/intelligence.ts:8-100`
- `server/services/store-import/index.ts`
- `server/services/inventory-service.ts`
- `client/src/pages/admin/_shell/Produkter.tsx`
- `client/src/pages/admin/_shell/ProduktDetaljDrawer.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/scheduler/`
