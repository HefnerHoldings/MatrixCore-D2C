# Tenant RLS — utrullings-runbook (Task #2867)

Postgres Row-Level Security er aktivert i **permissive** modus by default.
Tabeller dekket: `orders`, `customers`, `communication_logs`,
`audit_logs`, `dsar_requests`.

Policy-mønster (alle fem tabellene):

```sql
USING (
     tenant_id IS NULL
  OR current_setting('app.current_tenant_id', true) = '*'
  OR current_setting('app.current_tenant_id', true) = ''
  OR tenant_id = current_setting('app.current_tenant_id', true)
)
```

NULL-rader er synlige for alle (legacy/global-data). `'*'` er
platform-superadmin-sentinelen. Tom streng (GUC ikke satt) er fallback
så uskopede queries ikke blokkeres før vi er ferdig migrert.

## Komponenter

| Fil | Ansvar |
|---|---|
| `migrations/0048_tenant_rls_foundation.sql` | Durabel DDL — legger til `tenant_id` på audit_logs/communication_logs, lager indekser, oppretter policy-er, `ENABLE` (ikke `FORCE`). |
| `server/services/tenant-rls-ensure.ts` | Idempotent oppstarts-ensure. Toggler `FORCE` basert på `RLS_ENFORCED`. |
| `server/db-scope.ts` | `withTenantScope(tenantId, fn)` — wrapper som setter `app.current_tenant_id` i transaksjonen. `'*'` = superadmin. |
| `server/__tests__/tenant-rls-isolation.test.ts` | Verifiserer policy-syntaks + at GUC settes i scope. |

## Faser

### Fase 1 — Permissive (dagens default)

- `RLS_ENFORCED` *ikke satt* eller `false`.
- `ALTER TABLE … ENABLE ROW LEVEL SECURITY` + `NO FORCE`.
- Owner-rollen (matrixcore) bypasser policy → ingen atferdsendring.
- Mål: validere DDL og policy-syntaks på prod uten å bryte trafikk.

### Fase 2 — Backfill + scope-migrering

1. Backfill `tenant_id` på alle eksisterende `audit_logs` og
   `communication_logs`-rader (kjør én gang):
   ```sql
   UPDATE audit_logs SET tenant_id = (
     SELECT tenant_id FROM organizations LIMIT 1
   ) WHERE tenant_id IS NULL;
   UPDATE communication_logs cl SET tenant_id = c.tenant_id
     FROM customers c WHERE cl.related_entity_type='customer'
       AND cl.related_entity_id = c.id AND cl.tenant_id IS NULL;
   ```
2. Migrér ruter til `withTenantScope(ctx.tenantId, tx => ...)` i
   batcher. Start med `orders` og `customers` (mest sensitive).
   Hver batch: oppdater route, kjør test-suite, deploy permissive.
3. Inserts MÅ sette `tenant_id` — policy-ens `WITH CHECK` blokkerer
   insert uten match når enforcing slås på.

### Fase 2.5 — Dry-run (Task #3099)

Før vi vrir på flagget i staging/prod kjører vi en **isolert dry-run**
mot en kopi av prod-DB-en. Da fanger vi opp glemte
`withTenantScope`-wrappinger uten å risikere ekte trafikk.

1. **Provisjon en shadow-DB** — kopi av siste prod-snapshot:
   ```bash
   createdb matrixcore_rls_shadow
   pg_restore -d matrixcore_rls_shadow prod-snapshot.dump
   ```
   DB-navnet MÅ inneholde `shadow`, `dryrun`, eller `test` — `rls-dry-run.sh`
   nekter å kjøre mot andre navn (sikkerhets-guard).

   **Task #3116 — automatisk dump.** I prod settes
   `PROD_SNAPSHOT_ENABLED=true` slik at den daglige
   `processProdSnapshotRefresh`-jobben i scheduleren kjører `pg_dump` mot
   `PROD_SNAPSHOT_SOURCE_DB_URL` og lagrer dumpen under
   `PROD_SNAPSHOT_DEST_DIR/snapshot-<ts>.dump` (default
   `.local/prod-snapshot/`). Pointer-filen `latest.path` oppdateres
   atomisk og leses av `scripts/refresh-shadow-from-snapshot.sh`. Jobben
   er idempotent pr. UTC-døgn, og dispatcher
   `prod_snapshot_failed`-driftsalarm når pg_dump har feilet to dager på
   rad (dedup pr. døgn). `RLS_NIGHTLY_DRY_RUN_REFRESH_CMD` settes
   typisk til `bash scripts/refresh-shadow-from-snapshot.sh`.

   **Task #3131 — bucket-opplasting (valgfri).** Setter du
   `PROD_SNAPSHOT_OBJECT_STORAGE_PREFIX=/<bucket>/<prefix>` laster
   jobben i tillegg opp dumpen til object storage etter `pg_dump` og
   skriver en signed URL (TTL 7 dager, konfigurerbar via
   `PROD_SNAPSHOT_SIGNED_URL_TTL_HOURS`) i `latest.path` i stedet for
   lokal sti. Bucket-objekter prunes til samme
   `PROD_SNAPSHOT_RETENTION_COUNT` som disk-snapshot-ene.
   `scripts/refresh-shadow-from-snapshot.sh` ser hvis pointer-verdien
   starter med `http(s)://` og laster ned dumpen med `curl` til en
   tmp-fil før `pg_restore`. Brukes når dry-run-runneren er en
   separat node/CI-jobb som ikke deler disk med scheduleren.
   Opplastings-feil markerer hele jobben som `failed` (samme alarm-
   bane som pg_dump-feil) — durabilitet er hele poenget.

   **PII-/hemmelighets-maskering.** Snapshot-jobben kjører pg_dump med
   `--exclude-table-data=<tabell>` for en konfigurerbar liste
   (`PROD_SNAPSHOT_EXCLUDE_TABLE_DATA`, default dekker
   `connector_secrets`, `psp_webhook_events`,
   `psp_webhook_event_dedup`, `session`, `sessions`, `api_tokens`,
   `service_account_keys`, `two_factor_secrets`). Strukturen tas med,
   men radene utelates — så hemmeligheter forlater aldri prod. For
   ytterligere felt-nivå maskering (kunde-emails, telefon, etc.) kan
   `PROD_SNAPSHOT_MASK_SQL` peke på en SQL-fil som refresh-skriptet
   kjører etter `pg_restore`.

   **Slå på PII-maskeringen (Task #3132 + #3135).** En ferdig SQL-fil
   ligger sjekket inn som `scripts/prod-snapshot-mask.sql`. Den maskerer
   `customers` (email, phone, navn, firmanavn, org.nr),
   `orders` (email, phone, navn, adresse, zip, by, ip, user-agent,
   org.nr), `customer_addresses` (adresse, zip, by, phone,
   normalisert adresse), `communication_logs` (mottaker- og avsender-
   adresse, navn, subject, html/tekst-innhold, feilmelding, metadata-
   jsonb), `invoices` (org.nr på mottaker + fritekst-notater) inkl.
   `invoice_extra` (free_text_note, void_reason), `sales_offers`
   (kontakt-info-snapshot og notater på B2B-tilbud) og `dsar_requests`
   (snapshot av kunde-email/phone, admin-notater og audit_payload-jsonb)
   med deterministiske placeholder-verdier avledet fra rad-id. Slå på
   ved å sette env-en før restore-skriptet kjører
   (f.eks. i samme `RLS_NIGHTLY_DRY_RUN_REFRESH_CMD`):
   ```bash
   PROD_SNAPSHOT_MASK_SQL=scripts/prod-snapshot-mask.sql \
     bash scripts/refresh-shadow-from-snapshot.sh
   ```
   SQL-filen er idempotent (regresjons-test:
   `scripts/prod-snapshot-mask.test.ts`) — re-kjøring gir samme
   resultat, så det er trygt å la maskeringen kjøre ved hver refresh.
   Anbefales alltid hvis shadow-DB-en åpnes for utviklere lokalt.

2. **Kjør dry-run-skriptet**:
   ```bash
   DATABASE_URL=postgresql://.../matrixcore_rls_shadow \
     bash scripts/rls-dry-run.sh
   ```
   Skriptet:
   - aktiverer `FORCE ROW LEVEL SECURITY` på de fem RLS-tabellene,
   - kjører hele test-suiten (`scripts/run-tests.sh`) med
     `RLS_ENFORCED=true`,
   - ruller deretter tilbake til `NO FORCE` på shadow-DB-en,
   - kaller `scripts/rls-dry-run-parse.mjs` som leter etter
     `row-level security` / `permission denied for row` /
     `new row violates row-level security` i test-loggen og rapporterer
     hver feil som "rute X mangler scope" (basert på stack-trace).

3. **Fiks funn batch for batch**. For hver glemt rute:
   - Pakk DB-kallet i `withTenantScope(req.tenantContext.tenantId, tx => …)`
     fra `server/db-scope.ts`.
   - INSERT/UPDATE: sett `tenant_id` til samme verdi som GUC-en
     (`WITH CHECK` krever match).
   - Re-kjør dry-run til rapporten er ren (`exit 0`, ingen RLS-treff).

Rapport + test-logg legges i `.local/rls-dry-run/` (override med
`RLS_DRY_RUN_REPORT_DIR=…`). Filene er per-kjøring så vi kan diffe
mellom batcher.

### Fase 3 — Enforcing

- Sett `RLS_ENFORCED=true` i staging først.
- Restart admin. `ensureTenantRlsPolicies` switcher til
  `FORCE ROW LEVEL SECURITY`.
- Smoke-test: alle admin-flows + storefront-checkout.
- Etter 24 t uten regresjon: rull til prod.

### Rollback

Hvis en RLS-blokkering oppdages i prod (typisk: ny rute deployet uten
scope, eller en gammel skedulert jobb begynner å bomme):

1. **Umiddelbar rollback** — sett `RLS_ENFORCED=false` (eller fjern
   env-en) → restart admin → `ensureTenantRlsPolicies` switcher til
   `NO FORCE` på alle fem tabellene. Policy-ene blir stående men
   håndheves ikke. Ingen data tapt, ingen DDL endret. Forventet nedetid:
   sekundene det tar å restarte admin-prosessen.
2. **Diagnostiser** — let i drift-innboksen etter
   `rls_policy_violation`-varsel (Task #3099). Hvert varsel inneholder
   rute-navn, tenant_id og Postgres-feilmelding.
3. **Fiks** — wrap den glemte ruten i `withTenantScope`, re-kjør
   dry-run, deploy fiks.
4. **Re-aktiver** — sett `RLS_ENFORCED=true` igjen og overvåk i 24t.

## Telemetri — `rls_policy_violation` (Task #3099)

`server/services/notifications/rls-violation-alerts.ts` eksporterer
`reportRlsViolation(err, ctx)`. Den matcher Postgres-feilmønstrene over
og dispatcher et drift-varsel via
`dispatchAdHocAlert({ kind: "rls_policy_violation" })`. Dedup på
`route|tenantId` i alert-tabellens standard-vindu (30 min) hindrer
varsel-spam når en glemt rute treffes mange ganger pr. minutt.

Helperen kalles fra `withTenantScope` sitt catch-ledd, så enhver query
som faktisk kjøres innenfor scope og blir avvist av Postgres fanges
automatisk. For queries som faller helt utenfor scope (det er nettopp
dem vi vil oppdage) ser vi varselet første gang en `INSERT`/`UPDATE`
kommer i konflikt med policy-ens `WITH CHECK`. `SELECT`-er utenfor
scope returnerer 0 rader uten å kaste — derfor er Fase 2.5 (dry-run)
fortsatt påkrevet for å fange lese-bare ruter.

Varselet havner i drift-innboks-kategorien `sikkerhet` (severity
`warning`).

## Audit-trail for cross-tenant-grants

Eksisterende `userCrossOrgGrants`-modell brukes uendret. Hver
create/revoke logger i `audit_logs` via `logAudit(req, "create"|"delete",
"user_cross_org_grant", …)` — allerede på plass i
`server/routes/admin-multi-tenant.ts`. Når audit_logs får
`tenant_id`-kolonnen (denne tasken), backfilles tenant-id der mulig så
RLS-filtrering også gjelder grant-loggen.

## Performance

Nye/ekstra indekser:
- `orders_tenant_id_idx`, `customers_tenant_id_idx`,
  `dsar_requests_tenant_id_idx`, `audit_logs_tenant_idx`,
  `communication_logs_tenant_idx`.

Policy-en bruker `current_setting()` som STABLE — planner inliner
verdien per query, så indeks-bruk på `tenant_id`-kolonnen er bevart.
Mål med `EXPLAIN ANALYZE` på de tyngste queries før Fase 3.
