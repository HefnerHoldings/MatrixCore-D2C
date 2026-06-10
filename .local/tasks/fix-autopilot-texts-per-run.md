# Fiks manglende texts_per_run kolonne

## What & Why
Autopilot scheduler krasjer med `column "texts_per_run" does not exist` fordi Drizzle-skjemaet definerer `textsPerRun` i `autopilot_config`, men kolonnen er aldri synkronisert til databasen. Feilen blokkerer automatisk innholdsgenerering.

## Done looks like
- Scheduler-loggen viser ingen `texts_per_run`-feil
- Autopilot-konfigurasjonen kan leses og oppdateres fra admin-panelet
- Kolonnen finnes i databasen med default-verdi 5

## Out of scope
- Endringer i autopilot-logikken
- Nye autopilot-funksjoner

## Tasks
1. **Synk databaseskjema** — Kjør `npm run db:push` for å synkronisere Drizzle-skjemaet med databasen, slik at `texts_per_run`-kolonnen opprettes.
2. **Verifiser** — Restart appen og sjekk at scheduler-feilen er borte fra loggene.

## Relevant files
- `shared/schema/intelligence.ts:474`
- `server/engines/autopilot-engine.ts:21`
