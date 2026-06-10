# Modul-helse-endepunkt for matrixCORE

## What & Why
Statusen på `/admin/matrixcore/moduler` er i dag hardkodet i `backendModulesCatalog.ts`. Vi har ingen sannhetskilde for "kjører jobben?", "feilet siste run?", "mangler env-vars?" eller "er modulen aktivert for denne tenanten?". Denne oppgaven lager et lett, lese-bare admin-endepunkt som aggregerer dette pr. modul-ID, slik at moduler-siden (parallell-oppgave) kan vise live tilstand uten å plage hovedflyten.

## Done looks like
- Nytt endepunkt `GET /api/admin/matrixcore/modules/health` returnerer JSON-form:
  `{ modules: Record<string, { lastRunAt: string | null, lastError: string | null, envOk: boolean, perTenantEnabled: boolean | null }> }`.
- `lastRunAt`/`lastError` hentes fra `automation_runs` (gruppert pr. `reference_id` eller modul-tag, nyeste først).
- `envOk` sjekkes mot en mapping fra modul-ID til hvilke env-vars/secrets som må finnes (samme liste som vises i modul-dialogens "Env-vars / secrets"-seksjon). Kun sjekk for tilstedeværelse — aldri logg eller returner selve verdiene.
- `perTenantEnabled` slås opp fra `connectors_installed` / `system_settings` / feature-flags for tenant-konteksten i request-en, ellers `null` hvis ikke relevant.
- Endepunktet er kun tilgjengelig for innloggede admin-brukere (samme guard som resten av matrixCORE-admin-routene); platform-superadmin (`*`) får tverr-tenant-tilgang via `withTenantScope`.
- Returneringen cacher i minne 30–60 sekunder for å unngå hyppige DB-spørringer; respekterer `CACHE_TRANSPORT=postgres-notify`-invalidering.
- Endepunktet feiler trygt: returnerer `{}` med 200 hvis en av underspørringene feiler, og logger på admin-laget. Aldri krasj hele admin.
- Endepunktet er registrert i `server/routes.ts` (eller relevant matrixCORE-route-fil) og dokumentert kort i `docs/architecture/`.

## Out of scope
- Frontend-konsumering — håndteres av parallell-oppgave (moduler-siden).
- Skriving/toggling av per-tenant aktivering — kun lesing nå.
- Endring av `automation_runs`-skjema eller scheduler-koden.

## Steps
1. **Modul-helse-mapping** — Bygg en server-side mapping fra modul-ID (A–O + integrasjons-ID-er) til `{ envVars: string[], automationRefIds: string[], connectorKind?: string }`. Bruk samme kilde som `backendModulesCatalog.ts` lister opp, men hold den server-side (kopier nødvendig data inn i `server/services/matrixcore/modules-health-meta.ts` eller tilsvarende).
2. **Aggregator-service** — Lag en service som for hver modul-ID slår opp nyeste `automation_runs`-rad, sjekker env-vars (`process.env`), og gjør oppslag mot `connectors_installed` for per-tenant-flagget. Cacher resultatet pr. tenant i 30–60 s.
3. **Route** — Eksponer `GET /api/admin/matrixcore/modules/health` som kjører aggregatoren bak admin-guard og `withTenantScope`. Returner JSON-formen over.
4. **Cache-invalidering** — Lytt på relevante invaliderings-emit (automation_run finished, connector installed/uninstalled) via eksisterende shared cache-abstraksjon.
5. **Trygg feilhåndtering** — Wrap hver underspørring i try/catch så endepunktet aldri 500-er på en enkelt feil; degradér felt til null/false.
6. **Lett test** — Vitest-test som mocker DB og verifiserer at responsen har riktig form, at manglende env-vars gir `envOk: false`, og at platform-superadmin får tverr-tenant.

## Relevant files
- `server/scheduler/segment-anomaly.ts`
- `server/services/profit-engine/ltv.ts`
- `server/db-scope.ts`
- `server/routes.ts`
- `shared/schema/`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
- `docs/architecture/`
