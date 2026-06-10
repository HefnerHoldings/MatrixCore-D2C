# Produkter UX-løft, bulk-handlinger, server-paginering, prediksjon og varianter

## What & Why
`Produkter.tsx:167` bruker `slice(0, visibleCount)` på en katalog som lastes komplett til klient — dør ved >1000 SKU. Ingen bulk-handlinger (admin må endre 50 produkter én etter én). KPI-strip viser flat info ("2 produkter — 2 aktive") uten forretningsverdi: hot sellers, slow movers, lager-prediksjon, manglende SEO/alt-tekst-status. `vita-pura-product-categories.ts` har kategori-tre hardkodet — endring krever deploy. SEO-felt mangler slug-unikhet-validering på tvers av fronts. Variants-tabell finnes ikke (Ditt Produkt single-product klarer seg, men Ditt Selskap krever det fra dag 1). Lager-overføringer mangler `aria-live` for skjermleser.

Saken løfter hele admin-UX. Avhenger av P1 (pris-enhet) for at margin/pris-historikk-visningen skal lande riktig.

## Done looks like
- **Server-side cursor-paginering** på `/api/admin/products` — klient bytter `slice` til pagination-state, samme mønster som Ordre.
- **Bulk-handlinger** (rad-checkbox + flytende handlingsbar): "Sett til utkast", "Marker utgått", "Bulk pris ±%", "Bulk +/- valuta-beløp", "Eksporter utvalg", "Send til AI-foreslå alt-tekst".
- **Hot/slow-sellers-widget** øverst i `Produkter.tsx`: topp 5 og bunn 5 siste 30 d, klikkbare → liste-filter.
- **Lager-prediksjons-widget**: "Tom om N dager ved nåværende salgstakt" beregnet som `inventory_quantity / avg_daily_sales(30d)`. Rød badge når < 14 d.
- **Manglende-data-strip**: viser antall produkter uten primærbilde, alt-tekst, SEO-meta, beskrivelse. Klikk → filtrert liste.
- **Marginvisning** (krever P1 commited): kolonne i listen + trend-graf i drawer.
- **Slug-unikhet-validering** per front — backend Zod + UI inline-feilmelding ved kollisjon.
- **Variants-grunnmur**: ny `product_variants`-tabell (`product_id`, `sku`, `attributes` jsonb, `price_override_ore`, `inventory_offset`). UI gjemt bak feature-flag `products.variants` til Ditt Selskap går live.
- **Ditt Selskap-kategori-mapping flyttet til DB** (`product_categories`-tabell) med admin-UI for redigering. Hardkodet fil dropet.
- **Auto-restordre-forslag**: når PO mottatt med < bestilt → opprett "draft restordre" automatisk og varsle innkjøp.
- **ARIA-løft** på Lager-matrise (`aria-live="polite"` ved status-endringer, `role="grid"`).
- **Lagrede visninger** — gjenbruk `admin_saved_views`-mønsteret fra Ordre-#1864.
- **Hurtigtaster** (j/k, e, p, /, n).

## Out of scope
- Pris-enhet (P1 — koordineres tett).
- Lager-transaksjoner (P2).
- Bilde-pipeline (P3).

## Steps
1. **Server-paginering** — `/api/admin/products?cursor=...&limit=...`. Klient bruker `useInfiniteQuery`.
2. **Bulk-bar** — rad-checkbox, Map<id,row> for cross-page selection, bulk-fremdrift-modal.
3. **Aggregat-endepunkter** — `/api/admin/products/sales-leaderboard`, `/inventory-prediction`, `/missing-data-stats`. Cache via SharedCache.
4. **Margin-kolonne + trend** — krever `product_price_history` fra P1.
5. **Slug-validering** — Zod + DB-unique på `(front_id, slug)`.
6. **Variants-tabell** — skjema + minimal CRUD + feature-flag.
7. **Kategori-mapping i DB** — migrasjons-script som leser eksisterende fil og inserter, dropp filen.
8. **Auto-restordre** — scheduler-trigger ved PO-mottak; UI i innkjøp-tab.
9. **ARIA + hurtigtaster + lagrede visninger** — gjenbruk Ordre-mønstre.
10. **Tester** — paginering, bulk-handlinger, slug-unikhet, prediksjon-formel.

## Blocked By
- P1 (Produkter pris-grunnmur) — for margin/pris-historikk-visning.

## Relevant files
- `client/src/pages/admin/_shell/Produkter.tsx`
- `client/src/pages/admin/_shell/ProduktDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/Lager.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/inventory-v2.ts` (aggregat-endepunkter)
- `server/services/vita-pura-product-categories.ts` (migreres til DB)
- `shared/schema/intelligence.ts` (product_variants, product_categories)
