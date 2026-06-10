# B2B-funksjonalitet

## What & Why
Åpner B2B-vertikalen: kundespesifikke priser, bedriftskontoer med innkjøpere, kreditt-vilkår, faktura-terms, RFQ → tilbud → ordre, kontrakts-priser. Utvider vår eksisterende e-handel uten ny vertikal-risiko.

## Done looks like
- Bedrifter kan ha én konto med flere innkjøpere og roller (admin, purchaser, viewer)
- Pris-listener gir spesifikke priser pr (kunde-segment, valuta, periode) med volum-trapper
- Kjøps-godkjenning over X kr blokker ordre til admin-godkjenning
- Faktura-checkout med kreditt-grense + Bisnode-sjekk + payment terms (NET 14/30/60/90)
- Tilbuds-flyt: kunde-RFQ → selger-tilbud → PDF + lenke → kunde-aksept → konvertering til ordre
- Kontrakts-priser med volum-tracking og auto-justering
- Forfallsoppfølging med purring 1-2-3 og inkasso-eksport

## Out of scope
- Multi-currency-strategy beyond NOK/EUR/USD
- Inkasso-byrå-integrasjon (bare CSV-eksport)

## Steps
1. **Schema + bedriftskontoer** — Opprett `business_accounts`, `business_users`, `purchase_approvals`, `price_lists`, `price_list_items`, `customer_price_list_assignments`, `quotes`, `quote_lines`, `credit_checks`, `contract_pricing_agreements`. Bygg admin-CRUD for bedriftskontoer + medlemmer.
2. **Pris-resolver + pris-listener** — Pris-resolver pr (kunde, produkt, qty, valuta) som respekterer pris-liste-prioritet og volum-trapper. Admin-UI for pris-listener.
3. **B2B-checkout + kreditt** — Utvid checkout-pipeline med `mode: "b2b"` (faktura, payment terms, PO-ref). Bisnode-integrasjon for kreditt-sjekk. Auto-blokk ved overskridelse.
4. **Kjøps-godkjenning** — Pending-kø + 1-klikks godkjenn/avvis i admin. Innkjøper får varsel om godkjent/avvist.
5. **RFQ → tilbud → ordre** — Kunde-RFQ-skjema. Selger-side: tilbuds-editor + PDF-generering + e-post-utsendelse. Kunde-side: tilbuds-visning + 1-klikks aksept → ordre-konvertering.
6. **Volum-tracking + forfalls-pipeline** — Daglig volum-aggregering for kontrakts-priser med varsel ved trinn. Forfalls-cron med auto-purring 1-2-3 og inkasso-CSV-eksport.

## Relevant files
- `docs/utvidelser/D-b2b.md`
- `server/services/checkout-pipeline/`
- `client/src/pages/admin/`
- `shared/schema/`
