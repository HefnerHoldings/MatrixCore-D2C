# Kategori D — B2B MVP-1

## What & Why
Profit Engine, unified pricing, Tripletex og kreditt-sjekk er allerede levert. MVP-1 kobler disse sammen til en fungerende B2B-vertikal: bedriftskontoer med flere innkjøpere, kjøps-godkjenning, multi-currency og en enkel RFQ-flyt (forespørsel → tilbud → ordre).

## Done looks like
- En tenant-admin kan opprette en bedriftskonto i `/admin/b2b/kontoer/<id>` med flere innkjøpere, hver med rolle (innkjøper, godkjenner, betaler).
- En innkjøper logger inn på `/b2b` (storefront-modus), legger til varer og sender ordre til godkjenning. En godkjenner får varsel og kan godkjenne/avslå.
- Bedriftskontoen har valuta (NOK/EUR/USD); dagsrater hentes nattlig fra Norges Bank og lagres i `currency_rates`.
- Kreditt-grense (`creditLimitOre`) håndheves i checkout — overskridelse blokkeres eller flagges.
- Ny RFQ kan opprettes i `/admin/b2b/rfq` med produkt-linjer og målpris; admin sender et tilbud (PDF) som kunden kan akseptere → ordre opprettes med kontrakts-pris.
- Audit-spor for alle pris-overstyringer og godkjenninger.

## Out of scope
- Kontrakts-priser med volumtrapper-UI (kommer i V1, men datamodell på plass).
- Dunning-pipeline med automatisk e-post og inkasso-overlevering (V1.1).
- B2B-portal med fakturahistorikk og bestillings-mal (V2).
- EDI-integrasjon (V2.1).

## Steps
1. **Skjema** — `business_accounts`, `business_users`, `purchase_approvals`, `rfq_requests`, `rfq_lines`, `quotes`, `quote_lines`, `currency_rates`, alle med `tenant_id` og `_ore`-suffiks for pris-felter.
2. **Multi-currency** — `server/services/currency/norges-bank-adapter.ts` med daglig sync; `convertOre(amountOre, from, to, date)`-helper.
3. **Approval-flow** — `server/services/b2b/purchase-approval.ts` med trigger på checkout (over en terskel pr. konto) og notifikasjon via eksisterende admin_notifications-system.
4. **RFQ-pipeline** — `server/services/b2b/rfq-engine.ts` med PDF-generering (Puppeteer) og e-post-sending (Resend). Quote-aksept oppretter ordre med ny `unified_price_lists`-rad (`legacy_source='rfq'`).
5. **Kreditt-grense i checkout** — Hekt på eksisterende checkout-pipeline før betalings-steget; les fra `business_accounts.creditLimitOre` minimert mot siste kreditt-sjekk.
6. **Admin-UI B2B** — `/admin/b2b/kontoer` (liste), `/admin/b2b/kontoer/<id>` (detalj med innkjøpere + grense + valuta), `/admin/b2b/rfq` (liste + ny + tilbud-builder), `/admin/b2b/godkjenninger` (kø).
7. **Storefront B2B** — `/b2b` (separat front-bundle eller flagg på eksisterende front), innkjøper-login, handlekurv med "send til godkjenning"-knapp.

Bygger på unified pricing-resolver (#2375), kreditt-sjekk (#2377), Tripletex (#2376). Pris-overstyringer logges i `unified_price_list_audit`.

## Relevant files
- `docs/utvidelser/D-b2b.md`
- `server/services/profit-engine/price-resolver.ts`
- `shared/schema/unified-pricing.ts`
- `server/services/b2b/credit-service.ts`
