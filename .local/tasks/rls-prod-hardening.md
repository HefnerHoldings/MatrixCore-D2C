# RLS prod-hardening og dry-run

## What & Why
RLS-policiene finnes på `orders`, `customers`, `communication_logs`,
`audit_logs`, `dsar_requests`, men kjører i permissive-modus inntil
`RLS_ENFORCED=true` settes. Vi vet ikke om noen route har glemt å bruke
`withTenantScope` — dersom vi bare skrur på flagget i prod kan vi
oppdage stille feil etter at trafikken treffer.

## Done looks like
- Et dry-run-script som kjører mot prod-DB-snapshot (eller mot et eget
  shadow-databasenavn) med `FORCE ROW LEVEL SECURITY` aktivert på de
  fem tabellene, og lar test-suiten kjøre. Alle test-feil rapporteres
  som "rute X mangler scope".
- En kort runbook i `docs/architecture/17-tenant-rls-runbook.md` som
  beskriver fremgangsmåten: dry-run → fiks funn → skru på flagget i
  prod → rull tilbake hvis ny feil oppstår.
- Telemetri-alarm som detekterer "permission denied for row"-feil i
  Postgres-loggen, slik at vi får varsel hvis en glemt rute treffer
  policien i prod.

## Out of scope
- Å utvide RLS til flere tabeller (egen oppgave når vi har data).
- Migrering av tenant-isolasjon-modellen.

## Steps
1. **Dry-run-script** — Lag script som setter `FORCE` på sjekk-tabeller
   i en isolert DB og kjører eksisterende test-suite + en RLS-spesifikk
   smoke-test med flere tenanter.
2. **Telemetri-alarm** — Wire opp Postgres-feil-mønster
   "row-level security policy" til drift-innboksen via dispatch().
3. **Runbook-oppdatering** — Utvid eksisterende RLS-runbook med
   pre-flight-stegene og rollback-prosedyre.

## Relevant files
- `server/db-scope.ts`
- `server/services/tenant-rls-ensure.ts`
- `server/__tests__/tenant-rls-isolation.test.ts`
- `docs/architecture/17-tenant-rls-runbook.md`
- `scripts/run-tests.sh`
