# Skjema-drift og DB-helse

## What & Why
Flere åpne forslag handler om at databasen kommer ut av synk med Drizzle-schemaet: manglende tabeller, gamle rename-prompter og drift som blokkerer ren oppstart og `db:push`. Dette må ryddes opp først, ellers blokkerer det andre features (lager-varsler, sync-jobber, nye migrasjoner).

## Done looks like
- `npm run db:push -- --force` kjører rent uten interaktive prompter på fersk DB.
- Server starter uten å kaste på manglende tabeller/kolonner.
- `product_inventory`-tabellen finnes i utviklings-DB og lager-varsler virker.
- Drizzle-migrasjonsloggen er synkronisert slik at nye tabeller faktisk blir kjørt ved deploy.
- En CI-sjekk eller pre-merge guard fanger ny drift før kode mergeres.

## Out of scope
- Ny RLS/repo-refactor for multi-tenant (egen task).
- Endringer i eksisterende prod-data utover idempotente ensure-kall.

## Steps
1. **Kartlegg drift** — Kjør `db:push` mot ren dev-DB, logg alle prompter og diff mot schema. Inkluder `admarket_sync_log` rename-prompt og `product_inventory`-mangel.
2. **Rydd schema-filer** — Oppdater Drizzle-schemafiler så de matcher faktisk ønsket tilstand; fjern utdaterte kolonner, legg til manglende tabeller.
3. **Synk migrasjons-logg** — Sørg for at migrations-historikken stemmer med faktiske tabeller, slik at `drizzle-kit` ikke prøver å gjenskape eksisterende tabeller eller hopper over nye.
4. **Idempotente ensure-kall** — Verifiser at `ensure*Columns`/`ensure*Table`-funksjoner i server-bootstrap dekker hullene som ikke kan løses via `db:push`.
5. **Pre-merge guard** — Legg til en sjekk (script eller validation) som feiler hvis `db:push --dry-run` viser drift. Dokumenter i `replit.md` Gotchas.

## Relevant files
- `shared/schema/`
- `migrations/`
- `server/services/multi-tenant-columns.ts`
- `scripts/db-push-noninteractive.sh`

## Dekker forslag
#55, #69, #70, #188, #189, #193, #209
