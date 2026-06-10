# Blokker accounting-stubs i prod

## What & Why
`server/services/accounting/connectors/stubs.ts` registrerer Fiken, PowerOffice, Visma og Conta i `registry.ts`, men `push()`/`syncInvoices()` returnerer `{ ok: true }` uten å snakke med ekstern API. Hvis en admin velger en av disse i prod, ser regnskapet "synket" ut, men ingenting bokføres. Tripletex er den eneste ekte. Skal merkes tydelig i admin-UI og blokkeres for aktivering i prod til ekte konnektor finnes.

## Done looks like
- Stub-konnektorer (Fiken, PowerOffice, Visma, Conta) er merket med `isStub: true` i registry-metadata
- Admin-UI viser "STUB — ikke aktivert"-merking ved siden av navnet og deaktiverer "Aktiver"-knappen i prod
- Backend avviser POST for å aktivere en stub-konnektor i prod (NODE_ENV=production) med 400 + tydelig feilmelding
- I dev kan stubs fortsatt aktiveres for testing
- Eksisterende konfig-rader for stub-konnektorer i DB merkes som inaktive ved start hvis prod
- Tripletex (ekte) er uberørt

## Out of scope
- Implementere ekte Fiken/PowerOffice/Visma/Conta-integrasjoner (egen task per konnektor)
- Migrasjons-script for historisk data fra stub-perioder

## Steps
1. **Registry-metadata** — Legg til `isStub: boolean` på `AccountingConnectorImpl`-typen og sett `true` for de fire stubene i `stubs.ts`.
2. **Backend-blokk** — I aktiverings-endepunktet for konnektorer: hvis `isStub && NODE_ENV === "production"`, returner 400 med melding "Denne konnektoren er ikke aktivert i prod ennå".
3. **Admin-UI-merking** — I integrasjons-listen for regnskap, vis et tydelig "STUB"-merke og grå ut aktiver-knappen med tooltip.
4. **Boot-time-deaktivering** — Ved server-start i prod, deaktiver eventuelle aktive stub-konnektor-konfigurasjoner i DB og logg en advarsel.

## Relevant files
- `server/services/accounting/connectors/stubs.ts`
- `server/services/accounting/connectors/registry.ts`
- `server/services/accounting/connectors/types.ts`
- `server/routes/accounting-admin.ts`
- `client/src/pages/admin/_shell/Integrasjoner.tsx`
