# Lager: Produksjons- og transport-modul (P3)

## What & Why
Innkjøp fra Kina krever valg mellom fly (3-7 dg, dyrt) og båt (30-60 dg, billig). I dag finnes hverken transport-modus, in-transit-beholdning, toll-håndtering eller automatiske PO-forslag fra prognose. Bygg modulen som lar admin planlegge, simulere og automatisere innkjøp ende-til-ende.

## Done looks like
- PO-modal lar admin velge leverandør, og systemet foreslår transport-modus basert på need-by-date, kostnad-per-kg og lager-buffer.
- PO-strategi-simulator viser minst 3 scenarier ("alt fly", "alt båt", "split fly/båt") med pris og ankomstdato for et gitt behov ("5000 stk innen 60 dg").
- In-transit-pipeline (kanban gruppert per ankomstuke) viser alle PO-er i transit, med ETD/ETA og status per etappe.
- Lager-oversikt viser in-transit som egen kolonne ("kommer X stk om Y dager") og inkluderer den i `available_in_30d`.
- Daglig auto-PO-jobb leser demand-forecast (L-2), sammenligner med `reorder_point` og `lead_time_days` per warehouse, og genererer draft-PO-er klare for godkjenning.
- Toll-/import-kalkyle ved mottak fra ikke-EØS: HS-kode per produkt → MVA-/toll-grunnlag → bilag i regnskap.

## Out of scope
- Stock-out-risk-dashbord, cross-warehouse-balansering og refaktor av `Lager.tsx` (L-5).
- Supplier scorecard og container-konsolidering (egne strategiske tasks).

## Steps
1. **Transport-modus + PO-utvidelse** — Eksponer `transport_mode`, `etd`, `eta`, `incoterm`, `customs_value_ore` i PO-modal og PO-detaljer. Default-ledetider per modus.
2. **Strategi-simulator** — Bygg "trenger X stk innen Y dager"-velger som viser scenarier basert på leverandørens transport-modi + kostnad-per-kg + buffer.
3. **In-transit-visning** — Kanban over PO-er i transit gruppert per ankomstuke, og ny kolonne "in-transit" + `available_in_30d` i lager-tabellen.
4. **Auto-PO fra prognose** — Daglig job som genererer draft-PO-er når `dager_til_tomt < lead_time + safety_stock`, basert på demand-forecast fra L-2.
5. **Toll/import** — Mottaks-flyt for ikke-EØS PO-er beregner toll/MVA via HS-kode og oppretter bilag mot regnskaps-modulen.

## Relevant files
- `server/services/inventory-service.ts`
- `server/services/income-forecast.ts`
- `server/routes/inventory-v2.ts`
- `client/src/pages/admin/_shell/Lager.tsx`
- `client/src/pages/admin/_shell/LagerDetaljDrawer.tsx`
- `shared/schema/inventory-ext.ts`
