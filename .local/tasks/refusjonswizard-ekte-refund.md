# Koble RefusjonsWizard til Ekte Refund-API

## What & Why
Backend har full PSP-refusjon på plass: `POST /api/admin/orders/:id/refund` kaller ekte Vipps/Klarna/Stripe via adapter-laget. Men admin-UIet (`RefusjonsWizard.tsx`) bruker `useMockApiResource` og `useMockApiMutation` mot en mock-rute — så refusjoner initiert fra admin-panelet treffer aldri PSP-en og ordrestatus oppdateres ikke i databasen.

Dette er kritisk fordi det betyr at admin tror refusjonen er gjennomført (UI viser suksess), mens kundens kort/Vipps-konto aldri faktisk får tilbake pengene.

## Done looks like
- Refusjons-wizarden kaller det ekte endepunktet og pengene returneres i PSP-en (verifiserbart i Stripe/Vipps/Klarna dashboard).
- Ordrestatus i admin oppdateres til `partially_refunded` eller `refunded` umiddelbart etter at wizarden lukkes.
- Feil fra PSP (ugyldig beløp, allerede refundert, etc.) vises som en tydelig feilmelding i wizarden — ikke som "suksess".
- Refusjons-historikk i `OrdreDetaljDrawer` reflekterer den nye refusjonen (kommer naturlig fra `payment_events`).
- Hvis brukeren delvis-refunderer flere linjer i to omganger, summerer beløpene seg korrekt på server-siden.

## Out of scope
- Endringer i selve PSP-adapterne (`vipps-adapter.ts`, `klarna-adapter.ts`, `stripe-adapter.ts`).
- E-post-utsending til kunde ved refusjon (eksisterer allerede via webhook-handlerne når PSP confirmer refusjonen).
- Bulk-refusjon over flere ordre.
- Redesign av wizard-stegene.

## Steps
1. **Bytt mock-mutation til ekte API-kall** — Erstatt `useMockApiMutation` med en ekte fetch/react-query-mutation mot `POST /api/admin/orders/:id/refund`. Map wizard-payloaden (linjer + årsak + metode + kommentar) til det server-endepunktet faktisk forventer (sjekk `refundSchema` i `server/routes/payments.ts:335`).
2. **Bytt mock-resource til ekte ordre/refusjons-data** — Wizardens `useMockApiResource` skal hente initial-data fra det relevante admin-ordre-endepunktet (eller fjernes hvis informasjonen allerede ligger i prop-en som åpner wizarden).
3. **Feilhåndtering og status-feedback** — Vis PSP-feilmeldinger fra serveren i wizarden, og invalider relevante react-query-cacher (ordreliste, ordredrawer, payment_events) ved suksess slik at admin ser oppdatert status uten manuell refresh.
4. **Verifiser end-to-end** — Bekreft mot en eksisterende `succeeded`-betaling i sandbox at refusjonen går igjennom og at både `payments.refunded_amount` og `orders.status` oppdateres.

## Relevant files
- `client/src/pages/admin/_shell/RefusjonsWizard.tsx:1-220`
- `client/src/pages/admin/_shell/Refusjoner.tsx`
- `client/src/lib/useMockApi.ts`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/payments.ts:333-380`
