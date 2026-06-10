# Samlet "Driftskø" under MatrixCore — alle bakgrunns-jobber på ett sted

## Mål
I dag er det tre separate kø-mekanismer som driftsansvarlig må sjekke individuelt:
- `video_render_jobs` (Studio)
- `schedule_runs` (innholdsautomatikk og rapport-kjøringer)
- WooCommerce-sync-logg (under Lager/Koblinger)

Lag én samlet drifts-side som gir én oversikt for alt.

## Scope
Ny side `Driftsko` under MatrixCore-hub på rute `/admin/matrixcore/driftsko`.

### Layout
- Tre tabs: **Video** | **Innhold & rapporter** | **Synk & integrasjoner**
- Hver tab gjenbruker felles kø-tabell-komponent `DriftsKoTabell` (status-chip, opprettet, varighet, retry/cancel/details).

### Tab "Video"
Identisk innhold som StudioRenderKo (gjenbruker komponent), men uten studio-spesifikt branding.

### Tab "Innhold & rapporter"
- Henter fra `/api/admin/schedule-runs?limit=100`.
- Viser hver kjøring: type (artikkel-blueprint, rapport, sms-flow), status, kostnad, kvalitet (hvis finnes).
- Aksjoner: detaljvisning (eksisterende `ScheduleRunDetaljDrawer` om den finnes), retry hvis `failed`.

### Tab "Synk & integrasjoner"
- Henter fra woo-sync-logger og `source_health_checks`.
- Status per kilde + siste sjekk.
- Manuell "Kjør sjekk nå"-knapp per kilde.

### Sidebar-badge
Vis sum av aktive jobber over alle tre tabs. Bruk eksisterende sidebar-badge-system.

## Akseptanse
- Alle tre tabs viser ekte data, ingen mock.
- Filter (status) virker per tab.
- Auto-refresh så lenge det finnes aktive jobber.

## Avhenger av
- drift-render-ko-02-studio-side (gjenbruker hooks og komponent)

## Filer som berøres
- `client/src/pages/admin/_shell/Driftsko.tsx` (ny)
- `client/src/components/admin/DriftsKoTabell.tsx` (ny, gjenbrukbar)
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/hooks/useAdminApi.ts`
