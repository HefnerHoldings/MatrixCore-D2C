// Task #2489 — CSV-eksport av audit_log + ai_cost_events for én tenant +
// periode. Brukes av admin-knappen "Audit-eksport" (DPA-krav).
//
// Vi støtter foreløpig CSV. Parquet er nevnt i kontrakten, men er ute av
// scope for første leveranse — admin-UI gråer ut Parquet-knappen.
import { sql } from "drizzle-orm";
import { db } from "../../db";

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
