# Audit Parquet-eksport — skjema og versjonering (Task #2534)

DPA-eksporten i `GET /api/admin/observability/audit-export` støtter to
formater:

| `format` | Content-Type                       | Bruk                                |
|----------|------------------------------------|-------------------------------------|
| `csv`    | `text/csv; charset=utf-8`          | Manuell nedlasting / Excel          |
| `parquet`| `application/vnd.apache.parquet`   | Datavarehus (BigQuery / Snowflake)  |

Tenant- og periode-filtrering (`?tenantId=…&from=…&to=…`) er identisk i
begge formater. Parquet returnerer i tillegg en `X-Schema-Version`-
header med samme verdi som fil-metadata-feltet `schema_version`.

## Filtrering / autorisasjon

- `kind=ai_cost` filtrerer på `tenant_id` (rad-nivå).
- `kind=audit` (default) leser fra `audit_logs` som ikke har
  `tenant_id`. Vanlige admins får derfor kun sine egne handlinger
  (`admin_user = session.userId`); superadmin får hele settet.
- Cross-tenant nedlasting krever `superadmin`-rolle og eksplisitt
  `?tenantId=…`.

## Skjema-versjonering

Hver Parquet-fil får følgende fil-metadata:

| Nøkkel            | Verdi                                       |
|-------------------|---------------------------------------------|
| `schema_version`  | f.eks. `1.0.0` (semver)                     |
| `exported_at`     | ISO 8601-tidsstempel for når fila ble laget |

Konstantene bor i `server/services/observability/audit-export.ts`:

- `AUDIT_PARQUET_SCHEMA_VERSION`
- `AI_COST_PARQUET_SCHEMA_VERSION`

Bump-regler:

- **PATCH** — kun dokumentasjon / ikke-skjema-endring.
- **MINOR** — bakoverkompatibel utvidelse, typisk ny optional kolonne.
  DWH-pipelinen kan fortsette å lese gamle filer uten endring.
- **MAJOR** — breaking change (fjernet/renamet kolonne, byttet type
  fra `UTF8` til numerisk osv.). DWH må route gamle vs. nye filer til
  forskjellige staging-tabeller.

Når du bumper versjon: oppdater seksjonen "Skjema-historikk" nedenfor
og varsl data-teamet før release.

## Skjema — `kind=audit` (v1.0.0)

| Kolonne       | Parquet-type        | Kilde-kolonne (`audit_logs`) |
|---------------|---------------------|------------------------------|
| `id`          | UTF8                | `id`                         |
| `admin_user`  | UTF8 (optional)     | `admin_user`                 |
| `action`      | UTF8 (optional)     | `action`                     |
| `entity_type` | UTF8 (optional)     | `entity_type`                |
| `entity_id`   | UTF8 (optional)     | `entity_id`                  |
| `details`     | UTF8 (optional)     | `details` (JSON-stringify)   |
| `ip_address`  | UTF8 (optional)     | `ip_address`                 |
| `created_at`  | TIMESTAMP_MILLIS    | `created_at`                 |

## Skjema — `kind=ai_cost` (v1.0.0)

| Kolonne           | Parquet-type      | Kilde-kolonne (`ai_cost_events`) |
|-------------------|-------------------|----------------------------------|
| `id`              | UTF8              | `id`                             |
| `tenant_id`       | UTF8 (optional)   | `tenant_id`                      |
| `organization_id` | UTF8 (optional)   | `organization_id`                |
| `front_id`        | UTF8 (optional)   | `front_id`                       |
| `module`          | UTF8 (optional)   | `module`                         |
| `provider`        | UTF8 (optional)   | `provider`                       |
| `model`           | UTF8 (optional)   | `model`                          |
| `input_tokens`    | INT64 (optional)  | `input_tokens`                   |
| `output_tokens`   | INT64 (optional)  | `output_tokens`                  |
| `cost_usd`        | DOUBLE (optional) | `cost_usd`                       |
| `request_id`      | UTF8 (optional)   | `request_id`                     |
| `correlation_id`  | UTF8 (optional)   | `correlation_id`                 |
| `latency_ms`      | INT64 (optional)  | `latency_ms`                     |
| `status`          | UTF8 (optional)   | `status`                         |
| `error_message`   | UTF8 (optional)   | `error_message`                  |
| `created_at`      | TIMESTAMP_MILLIS  | `created_at`                     |

## Skjema-historikk

- **1.0.0** (2026-05-18) — initial Parquet-utgivelse (Task #2534).
  Speiler CSV-kolonnene 1:1 med typede Parquet-felter.

## DWH-anbefalinger

- BigQuery: bruk `LOAD DATA OVERWRITE` med `format = 'PARQUET'`. Schema
  detection er trygt så lenge MAJOR-versjonen ikke har endret seg.
- Snowflake: les via en `FILE FORMAT (TYPE = PARQUET)`-stage; legg
  `schema_version` inn som metadata-kolonne (`METADATA$FILENAME` +
  parsing) eller via egen mapping-fil hvis dere router per major.
- Filer er små (én rad-gruppe per eksport). For store perioder, kjør
  eksporten i ukentlige biter for å holde fil-størrelsen håndterbar.
