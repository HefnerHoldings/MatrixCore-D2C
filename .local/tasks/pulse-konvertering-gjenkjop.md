# Pulse-toppen: Konvertering + Gjenkjøp

## What & Why
PulseToppen-komponenten har to KPI-kort som i dag viser placeholder ("—" og "aggregat kommer"): Konverteringsrate og Gjenkjøpsandel. Disse er sentrale for at Pulse-toppen skal ha reell verdi for kjøpmannen i Norsk Ditt Produkt-prosjektet. Konvertering krever GA4-data; gjenkjøp krever et nytt server-side aggregat.

## Done looks like
- Konverteringsrate-KPI viser ekte tall basert på GA4-property koblet via Ga4Konfig (sessions vs. completed orders), eller en tydelig "GA4 ikke koblet — koble nå"-call-to-action med dyp-link til Ga4Konfig.
- Gjenkjøpsandel-KPI viser andelen kunder med 2+ ordrer i siste 90 dager (eller annen passende vindu — definer i task), basert på server-aggregat over orders-tabellen.
- Begge KPI-er er klikkbare og navigerer til relevant detaljside (rapport eller kunde-segment).
- Tester dekker aggregatet (gjenkjøp) inkludert kant-tilfeller: ingen ordrer, kun én ordre per kunde, NULL customer_id.

## Out of scope
- Forbedring av selve Ga4Konfig-flyten.
- Ny CRM/loyalitets-aggregering utover gjenkjøps-KPI.
- AI-pulsen 1C (egen task — Insights-motor).

## Steps
1. **Konverteringsrate** — Legg til server-endepunkt som henter GA4 sessions-tall for siste 30d og kombinerer med completed orders for samme periode; håndter "GA4 ikke koblet"-tilfellet eksplisitt.
2. **Gjenkjøps-aggregat** — Bygg server-side query som teller andel kunder med ≥2 ordrer i valgt vindu; eksponér via analytics-service med tester for kant-tilfeller.
3. **Wire opp i PulseToppen** — Bytt placeholder-tekst med ekte hooks; klikkhandlere som ruter til relevant kunde-/rapport-side.
4. **Validering** — Server-tester for nye endepunkter, manuell sjekk i `/admin/matrixcore` med både tomt og populert testdb.

## Relevant files
- `client/src/pages/admin/_shell/_PulseToppen.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/services/analytics-service.ts`
- `server/routes/analytics.ts`
- `client/src/pages/admin/_shell/Ga4Konfig.tsx`
