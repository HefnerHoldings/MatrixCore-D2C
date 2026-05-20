# MatrixCORE modul-helse-endepunkt (#2937)

Lett, lese-bare admin-endepunkt som matrixCORE-moduler-siden bruker for
å vise live-status pr. modul uten å plage hovedflyten.

## Endepunkt

`GET /api/admin/matrixcore/modules/health`

Krever innlogget admin (`requireAdmin`). Tenant-scope hentes fra
`req.tenantContext`:
- Platform-superadmin (`platform_super_admin`) → sentinel-scope (`*`),
  tverr-tenant.
- Vanlig admin → egen `tenantId`.
- Mangler kontekst → `{ modules: {} }` (fail-soft, ikke 403).

## Respons-form

```json
{
  "modules": {
    "<modul-id>": {
      "lastRunAt": "ISO-string | null",
      "lastError": "string | null",
      "envOk": true,
      "perTenantEnabled": true
    }
  }
}
```

`perTenantEnabled` er `null` for moduler uten tilknyttet
`connectors_installed.kind`.

## Datakilder

- `lastRunAt` / `lastError`: nyeste rad pr. `automation_runs.kind`
  (DISTINCT ON) — kjøres i `withTenantScope` så RLS-policy treffer.
- `envOk`: tilstedeværelse av env-vars i `process.env`
  (samme liste som modul-dialogens "Env-vars / secrets"-seksjon).
  Verdiene logges aldri og returneres aldri.
- `perTenantEnabled`: hvis det finnes en rad i `feature_toggles` med
  `scope='admin_module'` og `key=<modul-id>` har den forrang
  (`mode='on'` → true, `mode='off'` → false). Hvis ikke faller vi
  tilbake til `connectors_installed` filtrert på `frontId` (NULL =
  system-default).

Mappingen pr. modul-ID bor i
`server/services/matrixcore/modules-health-meta.ts`.
Aggregator-en i `server/services/matrixcore/modules-health.ts` cacher
resultatet 45 s pr. `(tenantId, frontId)` via `SharedCache` — i prod
(`CACHE_TRANSPORT=postgres-notify`) propageres invalidering på tvers
av Node-prosesser via Postgres `LISTEN/NOTIFY`.
Per-tenant invalidering: `invalidateModulesHealthCache(tenantId?, frontId?)`.

## Feilmodus

Hver underspørring er try/catched; en feilet spørring degraderer feltet
til `null`/`false` uten å feile responsen. Route-en wrapper alt og
returnerer `{ modules: {} }` ved uventet feil — admin-UI-et skal aldri
falle ned på status-pills.
