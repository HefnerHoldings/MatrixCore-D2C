# Konsolider valutaformatering

## What & Why
Det finnes fire separate valutaformateringsfunksjoner spredd over kodebasen (formatCurrency, fmtCurrency, formatKr, fmtKr) med inkonsistent oppførsel: noen legger til "kr", noen bruker kompakt-format (k/M), noen tvinger desimaler. I flere JSX-filer legges "kr" til manuelt i tillegg til formatereren. En parameter heter "cents" men behandles som hele kroner. Dette skaper risiko for doble suffiks og forvirring om data-enheter.

## Done looks like
- Én kanonisk valutaformateringsfunksjon (`formatKr`) i `client/src/lib/admin-utils.ts` som alle admin-komponenter og partner-portal bruker
- En sekundær kompakt-versjon (`formatKrCompact`) for dashboard-kort og diagrammer (viser "245k kr" / "1,2M kr")
- Alle andre duplikat-funksjoner (formatCurrency, fmtCurrency, lokale fmtKr-kopier) er fjernet
- Ingen steder legger til " kr" manuelt i JSX etter et formaterer-kall
- Parameternavn som "cents" er renamet til "value" eller "amount"
- Alle monetære verdier behandles konsistent som hele kroner (NOK), ingen deling med 100 i frontend

## Out of scope
- Backend-endringer i øre-til-kroner migrering (allerede gjennomført)
- Endringer i WooCommerce-synkronisering eller eksterne API-integrasjoner
- Redesign av KPI-kort layout

## Tasks
1. **Opprett kanoniske formateringsfunksjoner** — Definer `formatKr` og `formatKrCompact` i `client/src/lib/admin-utils.ts` med tydelig dokumentert oppførsel (hele kroner, nb-NO locale, " kr" suffix).
2. **Migrer alle admin-komponenter** — Erstatt alle bruk av `formatCurrency`, `fmtCurrency`, `formatKr` (i AdsPartnersSeksjon-types) med den nye kanoniske funksjonen. Fjern manuell " kr"-tillegging i JSX.
3. **Migrer partner-portal** — Erstatt alle lokale `fmtKr`-kopier i partner/sections/-filene med import fra den delte funksjonen.
4. **Rydd opp variabelnavn** — Rename "cents"-parameter i CustomersTab til "amount" eller "value".
5. **Fjern ubrukte formateringsfunksjoner** — Slett de gamle definisjonene fra formatters.ts, AdsPartnersSeksjon-types.tsx, og partner-seksjonene.

## Relevant files
- `client/src/lib/admin-utils.ts`
- `client/src/components/admin/shared/formatters.ts`
- `client/src/components/admin/AdsPartnersSeksjon-types.tsx`
- `client/src/components/admin/OrdersTab-sales.tsx`
- `client/src/components/admin/CustomersTab.tsx`
- `client/src/pages/partner/sections/Oversikt.tsx`
- `client/src/pages/partner/sections/Rapporter.tsx`
- `client/src/pages/partner/sections/AiAnalyse.tsx`
- `client/src/pages/partner/sections/Kampanjer.tsx`
