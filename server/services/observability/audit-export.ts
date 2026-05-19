// Task #2489 + #2534 — eksport av audit_logs + ai_cost_events for én
// tenant + periode. Brukes av admin-knappen "Audit-eksport" (DPA-krav)
// og for å mate datavarehus (BigQuery/Snowflake) via Parquet.
import { sql } from "drizzle-orm";
import { Writable } from "node:stream";
import { db } from "../../db";
import parquet from "@dsnp/parquetjs";

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = typeof value === "string" ? value : (value instanceof Date ? value.toISOString() : JSON.stringify(value));
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function rowsToCsv(headers: string[], rows: Record<string, unknown>[]): string {
  const out = [headers.join(",")];
  for (const row of rows) {
    out.push(headers.map((h) => csvEscape(row[h])).join(","));
  }
  return out.join("\n");
}

// `audit_logs` har ingen tenant_id-kolonne, så vi scope-r per
// `admin_user`. Når `adminUser` er gitt, returneres KUN den admin-ens egne
// handlinger; ellers (kun for superadmin-kallere) hele settet i perioden.
// Kolonnen heter `admin_user` (text), ikke `admin_id` — riktig casing
// reflekteres i CSV-overskriften.
export async function exportAuditCsv(opts: {
  from: Date;
  to: Date;
  adminUser?: string | null;
}): Promise<string> {
  const r = opts.adminUser
    ? await db.execute<Record<string, unknown>>(sql`
        SELECT id, admin_user, action, entity_type, entity_id, details, ip_address, created_at
        FROM audit_logs
        WHERE created_at >= ${opts.from} AND created_at <= ${opts.to}
          AND admin_user = ${opts.adminUser}
        ORDER BY created_at DESC
        LIMIT 100000
      `)
    : await db.execute<Record<string, unknown>>(sql`
        SELECT id, admin_user, action, entity_type, entity_id, details, ip_address, created_at
        FROM audit_logs
        WHERE created_at >= ${opts.from} AND created_at <= ${opts.to}
        ORDER BY created_at DESC
        LIMIT 100000
      `);
  const rows = (((r as { rows?: unknown[] }).rows) ?? []) as Array<Record<string, unknown>>;
  return rowsToCsv(
    ["id", "admin_user", "action", "entity_type", "entity_id", "details", "ip_address", "created_at"],
    rows,
  );
}

// === Parquet support (Task #2534) ===
//
// Parquet er kolonnar lagring som BigQuery/Snowflake leser direkte.
// Skjema-versjon eksporteres som metadata (`schema_version`) i fila
// slik at DWH-pipelinen kan rute mellom kompatible tabeller. Bump
// `AUDIT_PARQUET_SCHEMA_VERSION` / `AI_COST_PARQUET_SCHEMA_VERSION` ved
// hvert breaking change (legg ny kolonne ⇒ MINOR; fjern/rename ⇒ MAJOR)
// og dokumenter i `docs/architecture/20-audit-parquet-export.md`.
export const AUDIT_PARQUET_SCHEMA_VERSION = "1.0.0";
export const AI_COST_PARQUET_SCHEMA_VERSION = "1.0.0";

type ParquetSchemaSpec = Record<string, { type: string; optional?: boolean }>;

const AUDIT_PARQUET_SPEC: ParquetSchemaSpec = {
  id:          { type: "UTF8" },
  admin_user:  { type: "UTF8", optional: true },
  action:      { type: "UTF8", optional: true },
  entity_type: { type: "UTF8", optional: true },
  entity_id:   { type: "UTF8", optional: true },
  details:     { type: "UTF8", optional: true },
  ip_address:  { type: "UTF8", optional: true },
  created_at:  { type: "TIMESTAMP_MILLIS", optional: true },
};

const AI_COST_PARQUET_SPEC: ParquetSchemaSpec = {
  id:              { type: "UTF8" },
  tenant_id:       { type: "UTF8", optional: true },
  organization_id: { type: "UTF8", optional: true },
  front_id:        { type: "UTF8", optional: true },
  module:          { type: "UTF8", optional: true },
  provider:        { type: "UTF8", optional: true },
  model:           { type: "UTF8", optional: true },
  input_tokens:    { type: "INT64", optional: true },
  output_tokens:   { type: "INT64", optional: true },
  cost_usd:        { type: "DOUBLE", optional: true },
  request_id:      { type: "UTF8", optional: true },
  correlation_id:  { type: "UTF8", optional: true },
  latency_ms:      { type: "INT64", optional: true },
  status:          { type: "UTF8", optional: true },
  error_message:   { type: "UTF8", optional: true },
  created_at:      { type: "TIMESTAMP_MILLIS", optional: true },
};

const auditParquetSchema = new parquet.ParquetSchema(AUDIT_PARQUET_SPEC);
const aiCostParquetSchema = new parquet.ParquetSchema(AI_COST_PARQUET_SPEC);

function coerceParquetValue(spec: { type: string }, raw: unknown): unknown {
  if (raw === null || raw === undefined) return undefined;
  switch (spec.type) {
    case "UTF8":
      if (typeof raw === "string") return raw;
      if (raw instanceof Date) return raw.toISOString();
      if (typeof raw === "object") return JSON.stringify(raw);
      return String(raw);
    case "INT64":
      if (typeof raw === "bigint") return raw;
      if (typeof raw === "number") return Math.trunc(raw);
      if (typeof raw === "string" && raw.trim() !== "") {
        const n = Number(raw);
        return Number.isFinite(n) ? Math.trunc(n) : undefined;
      }
      return undefined;
    case "DOUBLE":
      if (typeof raw === "number") return raw;
      if (typeof raw === "string" && raw.trim() !== "") {
        const n = Number(raw);
        return Number.isFinite(n) ? n : undefined;
      }
      return undefined;
    case "TIMESTAMP_MILLIS":
      if (raw instanceof Date) return raw;
      if (typeof raw === "string" || typeof raw === "number") {
        const d = new Date(raw);
        return Number.isNaN(d.getTime()) ? undefined : d;
      }
      return undefined;
    default:
      return raw;
  }
}

async function rowsToParquet(
  schema: parquet.ParquetSchema,
  schemaSpec: ParquetSchemaSpec,
  rows: Array<Record<string, unknown>>,
  schemaVersion: string,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  const sink = new Writable({
    write(chunk: Buffer | string, _enc, cb) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      cb();
    },
  });
  // `openStream` skriver fil-footeren ved `close()` til samme strøm.
  const writer = await parquet.ParquetWriter.openStream(schema, sink as unknown as Parameters<typeof parquet.ParquetWriter.openStream>[1]);
  // Bygges inn i fil-metadata; tilgjengelig via reader for DWH-routing.
  try { writer.setMetadata("schema_version", schemaVersion); } catch { /* eldre versjoner */ }
  try { writer.setMetadata("exported_at", new Date().toISOString()); } catch { /* noop */ }
  for (const row of rows) {
    const out: Record<string, unknown> = {};
    for (const [key, spec] of Object.entries(schemaSpec)) {
      const v = coerceParquetValue(spec, row[key]);
      if (v !== undefined) out[key] = v;
    }
    await writer.appendRow(out);
  }
  await writer.close();
  return Buffer.concat(chunks);
}

export async function exportAuditParquet(opts: {
  from: Date;
  to: Date;
  adminUser?: string | null;
}): Promise<Buffer> {
  const r = opts.adminUser
    ? await db.execute<Record<string, unknown>>(sql`
        SELECT id, admin_user, action, entity_type, entity_id, details, ip_address, created_at
        FROM audit_logs
        WHERE created_at >= ${opts.from} AND created_at <= ${opts.to}
          AND admin_user = ${opts.adminUser}
        ORDER BY created_at DESC
        LIMIT 100000
      `)
    : await db.execute<Record<string, unknown>>(sql`
        SELECT id, admin_user, action, entity_type, entity_id, details, ip_address, created_at
        FROM audit_logs
        WHERE created_at >= ${opts.from} AND created_at <= ${opts.to}
        ORDER BY created_at DESC
        LIMIT 100000
      `);
  const rows = (((r as { rows?: unknown[] }).rows) ?? []) as Array<Record<string, unknown>>;
  return rowsToParquet(auditParquetSchema, AUDIT_PARQUET_SPEC, rows, AUDIT_PARQUET_SCHEMA_VERSION);
}

export async function exportAiCostParquet(opts: { tenantId: string; from: Date; to: Date }): Promise<Buffer> {
  const r = await db.execute<Record<string, unknown>>(sql`
    SELECT id, tenant_id, organization_id, front_id, module, provider, model,
           input_tokens, output_tokens, cost_usd, request_id, correlation_id,
           latency_ms, status, error_message, created_at
    FROM ai_cost_events
    WHERE tenant_id = ${opts.tenantId}
      AND created_at >= ${opts.from} AND created_at <= ${opts.to}
    ORDER BY created_at DESC
    LIMIT 500000
  `);
  const rows = (((r as { rows?: unknown[] }).rows) ?? []) as Array<Record<string, unknown>>;
  return rowsToParquet(aiCostParquetSchema, AI_COST_PARQUET_SPEC, rows, AI_COST_PARQUET_SCHEMA_VERSION);
}

export async function exportAiCostCsv(opts: { tenantId: string; from: Date; to: Date }): Promise<string> {
  const r = await db.execute<Record<string, unknown>>(sql`
    SELECT id, tenant_id, organization_id, front_id, module, provider, model,
           input_tokens, output_tokens, cost_usd, request_id, correlation_id,
           latency_ms, status, error_message, created_at
    FROM ai_cost_events
    WHERE tenant_id = ${opts.tenantId}
      AND created_at >= ${opts.from} AND created_at <= ${opts.to}
    ORDER BY created_at DESC
    LIMIT 500000
  `);
  const rows = (((r as { rows?: unknown[] }).rows) ?? []) as Array<Record<string, unknown>>;
  return rowsToCsv(
    [
      "id", "tenant_id", "organization_id", "front_id", "module", "provider", "model",
      "input_tokens", "output_tokens", "cost_usd", "request_id", "correlation_id",
      "latency_ms", "status", "error_message", "created_at",
    ],
    rows,
  );
}
