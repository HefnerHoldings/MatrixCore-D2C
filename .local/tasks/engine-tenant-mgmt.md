# Engine-tenants — admin-UI for nøkkelrotasjon og konfigurasjon

## Mål
Endepunktet `GET /api/admin/engine/onetime-key/:tenantId` finnes for å hente engangsnøkler for partner-integrasjon, men det er ingen UI for å se hvilke tenants som finnes, generere ny nøkkel, eller justere tenant-konfig (rate-limit, allowed-origins, scoring-weights). Dette gjøres i dag direkte mot databasen.

## Scope
Ny seksjon "Engine-tenants" under Koblinger-hub (rute: `/admin/koblinger/engine-tenants`).

### Liste-view
Tabell over alle rader i `tenant_registry`:
- Display-navn, tenant-id, status (aktiv/inaktiv), opprettet, siste API-kall (fra request-log hvis tilgjengelig).
- Filter: aktiv/inaktiv.

### Detalj-drawer per tenant
1. **Identitet**: navn (redigerbar), tenant-id (read-only), aktiv-toggle.
2. **Sikkerhet**:
   - Vis hash-prefix (første 8 tegn) av nåværende `api_key_hash`.
   - "Generer ny engangsnøkkel"-knapp → kaller `GET /onetime-key/:tenantId`, viser modal med rå nøkkel + kopier-knapp + advarsel "vises kun én gang".
   - "Roter nøkkel"-knapp → kaller endepunkt som genererer ny hash og returnerer ny rå nøkkel (krever nytt endepunkt `POST /api/admin/engine/tenants/:id/rotate-key`).
3. **Tilgang**:
   - `allowed_origins` (multiline-input).
   - `rate_limit_per_min` (number).
4. **Scoring**:
   - Vekt-felter (`scoring_weights` JSON) — render som key-value-tabell med add/edit/delete.
5. **Audit**:
   - Liste over siste rotasjoner og konfig-endringer.

### Backend-endringer
- `POST /api/admin/engine/tenants/:id/rotate-key` — genererer ny hash, returnerer rå nøkkel.
- `PATCH /api/admin/engine/tenants/:id` — oppdaterer name/active/allowed_origins/rate_limit_per_min/scoring_weights.
- Logg alle endringer til `audit_logs` med actor + diff.

## Akseptanse
- Liste viser alle tenants fra `tenant_registry`.
- Generering/rotasjon viser nøkkel én gang og lagrer hash.
- PATCH oppdaterer konfig og logger til audit.
- Forsøk på å hente nøkkel etter at modal er lukket gir 410 Gone.

## Filer som berøres
- `client/src/pages/admin/_shell/EngineTenants.tsx` (ny)
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/engine-api.ts`
