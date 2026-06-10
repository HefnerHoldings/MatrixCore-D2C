# Infrastruktur-herding: Jobb-persistering, FFmpeg-kø og Post-merge robusthet

## What & Why
Analysen av de mergede oppgavene (#91-96) avdekket tre infrastruktur-svakheter som påvirker stabilitet og skalerbarhet:

1. **Kampanjepakke-jobber mistes ved restart** — pakkegenereringen bruker en in-memory Map for å spore jobber. Ved serverrestart forsvinner alle pågående og ferdige jobber uten mulighet for gjenoppretting.

2. **FFmpeg uten concurrency-kontroll** — hver forespørsel spawner en ny FFmpeg-prosess umiddelbart. Flere samtidige videorender-jobber kan overbelaste CPU/minne og krasje serveren.

3. **Post-merge schema-synk henger** — `drizzle-kit push` stiller interaktive spørsmål (f.eks. "er dette en ny tabell eller en rename?") som aldri besvares i automatiserte miljøer, noe som fører til at nye kolonner/tabeller aldri opprettes.

## Done looks like

### 1. Persistent jobb-state for kampanjepakker
- Ny `campaign_packs` tabell i databasen med JSONB-kolonner for komplekse felter (brief, angles, platformCopy, imageExports, videos)
- `packStore` Map erstattes med database-operasjoner (insert, update, select)
- Ferdige pakker kan hentes etter serverrestart
- Gammel "stuck" jobb-opprydding: jobber i `pending`/`generating_*` eldre enn 2 timer markeres som `failed`
- Frontend CampaignPackGenerator fungerer uendret (API er det samme)

### 2. FFmpeg render-kø med concurrency-limit
- Ny `RenderQueue` klasse som begrenser samtidige FFmpeg-prosesser (maks 2 parallelle)
- Innkommende render-jobber legges i kø og prosesseres i rekkefølge
- Studio render-video, campaign-pack video, og trim/merge bruker alle samme kø
- Admin-UI viser køposisjon når jobben venter ("Posisjon 3 i køen")
- Timeout per jobb (120s eksisterende) beholdes, pluss total kø-timeout

### 3. Robust post-merge schema-synk
- `scripts/post-merge.sh` oppdateres til å bruke `drizzle-kit push --force` med stdin-piping for å auto-besvare interaktive spørsmål
- Fallback: Hvis push feiler, generer SQL via `drizzle-kit generate` og kjør den direkte med psql
- Logging av hvilke endringer som ble gjort (nye tabeller, nye kolonner)
- Fjern dupliserte manuelle ALTER TABLE-kommandoer som allerede dekkes av Drizzle-schema

## Out of scope
- Flytte render-jobber til en separat worker-prosess (kan gjøres senere)
- Redis-basert jobb-kø (overkill for nåværende skala)
- Migrering av eksisterende in-memory render-jobber i studio.ts (kun kampanjepakker)

## Tasks

### T1: campaign_packs tabell og persistent jobb-state
- Definer `campaignPacks` tabell i `shared/schema/marketing.ts` med JSONB for brief, angles, platformCopy, imageExports, videos
- Oppdater `campaign-pack-service.ts`: erstatt Map med database-operasjoner
- Legg til oppryddings-jobb i scheduler for stuck jobber
- Filer: `shared/schema/marketing.ts`, `server/services/campaign-pack-service.ts`, `server/db.ts`

### T2: FFmpeg render-kø
- Ny `server/video/render-queue.ts` med kø-logikk og maks 2 samtidige prosesser
- Integrer køen i `server/routes/studio.ts` (render-video, trim, merge)
- Integrer køen i `server/services/campaign-pack-service.ts` (video-generering)
- Oppdater render-status til å inkludere kø-posisjon
- Filer: `server/video/render-queue.ts`, `server/routes/studio.ts`, `server/services/campaign-pack-service.ts`

### T3: Robust post-merge script
- Oppdater `scripts/post-merge.sh` med fallback-strategi
- Prøv `drizzle-kit push --force` med `echo "+" | ...` for å auto-velge "create table"
- Hvis det feiler: kjør `drizzle-kit generate` → `psql -f migration.sql`
- Fjern redundante manuelle ALTER TABLE som Drizzle allerede dekker
- Logg resultater for debugging
- Filer: `scripts/post-merge.sh`

## Relevant files
- `server/services/campaign-pack-service.ts`
- `server/video/renderer.ts`
- `server/video/render-queue.ts` (ny)
- `server/routes/studio.ts`
- `shared/schema/marketing.ts`
- `server/db.ts`
- `scripts/post-merge.sh`
- `drizzle.config.ts`
