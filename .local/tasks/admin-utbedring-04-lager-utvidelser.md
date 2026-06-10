# Lager-utvidelser: warehouse, bundles, PO

## What & Why
Lager-modulen vår viser i dag totalt antall fra WooCommerce, men har ingen begreper om flere lagerlokasjoner, om varer som er kit/bundle, eller om innkjøps-ordrer mot leverandør. Når Ditt Produkt vokser til flere fronter eller åpner et 3PL-lager i Sverige er dette obligatorisk. Denne bolken legger til multi-warehouse, bundles, bulk-prising via Excel, og full innkjøps-ordre-håndtering slik at hele varestrømmen kan styres fra admin.

## Done looks like
- Nettbutikk → Lager viser saldo per warehouse per produkt, med transfer-knapp mellom lokasjoner
- Bundle/kit-editor under produkter lar deg sette sammen et "produkt" som ved bestilling trekker fra flere SKU-er
- Bulk-priseditor lar deg eksportere alle priser til Excel, redigere offline, og laste opp endringer med diff-preview før apply
- Nettbutikk → Innkjøps-ordrer viser PO-er mot leverandør med varelinjer, forventet leveringsdato, og mottak-flyt som oppdaterer lager
- Lager-tellinger og justeringer logges som hendelser med "hvem-hva-når"

## Out of scope
- Automatisk reorder-point med leverandør-EDI (kun manuell PO i denne versjonen)
- Bin-location/lokasjons-styring inne i hvert warehouse (egen senere bolk)
- Leverandør-portal med egen pålogging (PO sendes som PDF/epost først)

## Steps
1. **Datamodell** — Tabeller `warehouses` (id, navn, adresse, type), `stock_per_warehouse` (warehouseId, sku, antall, reservert), `stock_transfers` (fra, til, linjer, status), `bundles` (bundleSku, komponenter), `purchase_orders` (leverandørId, linjer, status, forventetLevering), `po_receipts`. Behold `inventory-service` som fasade.
2. **WooCommerce-synk per warehouse** — Hvis Woo har stock-locations-tillegg, map mot warehouses; ellers la admin manuelt fordele. Webhooks oppdaterer riktig lokasjon.
3. **Lager-vy med transfer** — Utvid Nettbutikk → Lager til å vise per-warehouse-grid og en transfer-wizard mellom lokasjoner med plukk-liste og mottak.
4. **Bundle-editor** — Ny tab under produkter for å definere et bundle, automatisk validering at komponenter er lagerført, og automatisk lagertrekk ved ordre.
5. **Bulk-priseditor** — Excel-eksport av alle priser, opplasting med diff-preview (gamle vs nye priser), og audit-logg av hvem som endret hva.
6. **Innkjøps-ordrer** — Ny side Nettbutikk → Innkjøps-ordrer: opprett PO, send som PDF til leverandør, registrer mottak (helt eller delvis), oppdater lager.

## Relevant files
- `server/services/inventory-service.ts`
- `server/services/inventory-service.test.ts`
- `server/woocommerce.ts`
- `server/routes/sidebar-counts.ts`
- `shared/schema/orders.ts`
- `shared/schema/intelligence.ts`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
