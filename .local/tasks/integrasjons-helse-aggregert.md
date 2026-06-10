# Integrasjons-helse — helse-prikker, badge i sidebar og auto-sjekk

## Mål
Tabellen `source_health_checks` finnes og endepunktet `/api/admin/sources/:id/health` brukes manuelt fra `KildeDetalj.tsx`. Men i `KoblingerHub.tsx`-oversikten ser man ikke om noen av kildene er nede, og det er ingen varsling. Driftsteamet må aktivt klikke seg inn i hver kilde for å sjekke status.

## Scope
1. **Aggregert helse-status per kilde**:
   - Nytt endepunkt `GET /api/admin/sources/health-summary` som returnerer for hver `source_integrations`-rad: siste sjekk-status (ok/warn/crit), antall consecutive errors, siste sjekk-tid.
2. **KoblingerHub.tsx**:
   - Legg til `HealthDot`-komponent (gjenbruk fra `KildeDetalj.tsx`) ved siden av hvert kilde-kort i oversikten.
   - Status aggregeres: hvis siste `source_health_checks`-rad er `crit`, marker rødt — uavhengig av API-tilgjengelighet.
   - Hover viser tooltip med siste sjekk-tid og note.
3. **Sidebar-badge**:
   - Legg til badge-id `koblinger-helse-feil` i `SIDEBAR_LIVE_BADGE_IDS`.
   - Backend-felt `sourceHealthCritical` i `/api/admin/sidebar-counts`-responsen (antall kilder med siste status `crit`).
   - Vis rød badge med tall når > 0.
4. **Auto-helsesjekk-jobb**:
   - Bakgrunnsjobb som kjører hver 10. minutt og pinger alle aktive kilders konfig-endepunkter.
   - Skriver ny rad i `source_health_checks` med resultat.
   - Hvis status går fra `ok` → `crit`, opprett en `system_event` av type `source_health_critical` med kilde-navn.
5. **"Test kobling nå"-knapp**:
   - I KildeDetalj og i KoblingerHub. Trigger jobb-funksjon synkront. Viser resultat umiddelbart.

## Backend-endringer
- `server/routes/admin-modules.ts`: nytt `/health-summary`-endepunkt.
- `server/jobs/source-health-check.ts` (ny): bakgrunnsjobb registrert i scheduler.
- `server/routes/admin-modules.ts`: `POST /api/admin/sources/:id/health/test-now` for manuell sjekk.

## Akseptanse
- Helse-prikker vises i KoblingerHub og oppdateres når jobb kjører.
- Sidebar viser rød badge når en kilde går ned.
- Manuell test gir umiddelbart resultat og oppdaterer status.
- `system_event` opprettes ved status-overgang.

## Avhenger av
- Ingen — `source_health_checks` finnes allerede.

## Filer som berøres
- `server/routes/admin-modules.ts`
- `server/jobs/source-health-check.ts` (ny)
- `client/src/pages/admin/_shell/KoblingerHub.tsx`
- `client/src/pages/admin/_shell/KildeDetalj.tsx`
- `client/src/hooks/useAdminApi.ts`
- `shared/schema/admin-modules.ts` (eventuelle indekser)
