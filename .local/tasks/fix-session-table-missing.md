# Fiks manglende session-tabell

## What & Why
Appen krasjer med "Internal Server Error" på alle sider fordi PostgreSQL-tabellen `session` (brukt av `connect-pg-simple` for Express session-lagring) ikke eksisterer. Konfigurasjonen har `createTableIfMissing: true`, men tabellen blir likevel ikke opprettet — trolig fordi en nylig database-migrering droppet den. Alle requests feiler med `relation "session" does not exist`.

## Done looks like
- Appen starter uten feil og alle sider laster som normalt
- Admin-panelet er tilgjengelig igjen via `/admin`
- Session-tabellen opprettes automatisk ved oppstart (eller via migrering) og overlever fremtidige db-push/migrate-kjøringer

## Out of scope
- Endringer i session-logikk eller autentisering
- Migrering til annen session-store

## Tasks
1. Sørg for at `session`-tabellen opprettes korrekt — enten ved å legge den til i Drizzle-skjemaet slik at `db:push` inkluderer den, eller ved å kjøre en manuell `CREATE TABLE IF NOT EXISTS` ved oppstart før session-middleware initialiseres.
2. Verifiser at appen starter uten feil og at innlogging til admin fungerer.

## Relevant files
- `server/auth.ts:20-47`
- `shared/schema.ts`
- `server/db.ts`
