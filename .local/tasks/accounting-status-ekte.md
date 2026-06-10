# Ekte accounting/status-endepunkt

## What & Why
`/api/admin/accounting/status` i `server/routes/accounting-admin.ts` returnerer hardkodet `{ connected: true, lastSync: "2024-05-20T10:00:00Z" }` hvis ingen konnektor er konfigurert. Det gir admin et falskt bilde av at regnskap er koblet opp. Skal returnere reell status fra DB + siste sync-jobb.

## Done looks like
- `/api/admin/accounting/status` returnerer `{ connected: false }` hvis ingen aktiv konnektor finnes
- Med aktiv konnektor returneres ekte connector-navn, sist vellykket sync-tidspunkt og evt. siste feil
- `lastSync` hentes fra accounting-job-loggen (eller `accounting_connector_state.last_sync_at`)
- Admin-UI bruker disse feltene direkte uten egen fallback

## Out of scope
- Endringer i admin-UI utover å lese de nye feltene
- Sync-jobb-implementasjon
- Connector-aktivering (egen task)

## Steps
1. **Status-builder** — Skriv `getAccountingStatus()`-service som spør DB etter aktiv konnektor + siste sync.
2. **Bytt route-handler** — Erstatt hardkodet returverdi i `accounting-admin.ts` med kall til ny service.
3. **UI-tilpasning** — Sjekk at frontend-komponent (regnskap-dashbord) håndterer `connected: false` pent.
4. **Test** — Vitest-test som verifiserer status med og uten aktiv konnektor.

## Relevant files
- `server/routes/accounting-admin.ts`
- `server/services/accounting/`
- `shared/schema/accounting.ts`
- `client/src/pages/admin/_shell/Regnskap.tsx`
