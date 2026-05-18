// Task #2620 — Last opp Parquet-eksporter automatisk til datavarehus-bøtte.
//
// Nattlig jobb som genererer Parquet-eksporter av `audit_logs` og
// `ai_cost_events` for forrige UTC-dag, og laster dem opp til en
// konfigurerbar object-storage-bøtte. DWH-teamet (BigQuery/Snowflake)
// peker en ekstern load-jobb mot bøtten i stedet for å lene seg på at
// noen klikker "Audit-eksport" manuelt i admin-UI.
//
// Sti-mal: `<DWH_PARQUET_BUCKET_PREFIX>/<kind>/dt=YYYY-MM-DD/schema_v<ver>/<scope>.parquet`
//   - kind = "audit" | "ai_cost"
//   - schema_v* bumpes av Parquet-skjema-konstanten i `audit-export.ts`
//   - scope = "global" for audit (audit_logs har ingen tenant_id-kolonne),
//     `tenant=<id>` for ai_cost.
//
// `audit_logs` mangler tenant_id og kan derfor ikke deles per-tenant uten
// admin_user→tenant-lookup som ikke finnes i skjemaet i dag — vi
// dokumenterer dette i runbook og laster en global fil for audit.
//
// Idempotens: én `automation_runs`-rad per (kind, scope, dato). Hvis
// uploader-en kjører to ganger samme UTC-dag for samme tenant skipper
// vi i andre runde.
//
// Feilet opplasting: Orb-notifikasjon (samme kanal som andre
// observability-jobber bruker — se `novelty-quality-alerts.ts` og
// `cdp-accuracy-regression-alert.ts`) + `automation_runs` med
// status='failed' og feilmelding. Ingen retry på samme tikk; neste
// hourly-tick prøver igjen siden den failede raden teller som "ikke
// vellykket fullført denne dagen".

import { sql, and, eq, gte } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { tenants } from "@shared/schema/multi-tenant";
import { automationRuns } from "@shared/schema/admin-modules";
import { objectStorageClient } from "../../replit_integrations/object_storage";
import {
  exportAuditParquet,
  exportAiCostParquet,
  AUDIT_PARQUET_SCHEMA_VERSION,
  AI_COST_PARQUET_SCHEMA_VERSION,
} from "./audit-export";

const TAG = "DwhParquetUploader";
const AUTOMATION_KIND = "dwh_parquet_upload";

interface UploadResult {
  enabled: boolean;
  attempted: number;
  uploaded: number;
  skipped: number;
  failed: number;
  errors: Array<{ scope: string; kind: "audit" | "ai_cost"; error: string }>;
}

function parseObjectPath(fullPath: string): { bucketName: string; objectName: string } {
  const parts = fullPath.replace(/^\/+/, "").split("/");
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

function bucketPrefix(): string {
  // `DWH_PARQUET_BUCKET_PREFIX` er primær. Format: "<bucket>/<root-prefix>"
  // (eks: "matrixcore-dwh-prod/parquet"). Hvis ikke satt: bruk
  // `PRIVATE_OBJECT_DIR` + "/observability-dwh" så jobben kan kjøre lokalt
  // mot Replit-object-storage uten ekstra config (men logges som
  // fallback slik at prod-deploys ikke uoppdaget havner på feil sted).
  const explicit = process.env.DWH_PARQUET_BUCKET_PREFIX;
  if (explicit && explicit.trim().length > 0) {
    return explicit.trim().replace(/^\/+|\/+$/g, "");
  }
  const fallback = process.env.PRIVATE_OBJECT_DIR;
  if (!fallback) {
    throw new Error(
      "DWH_PARQUET_BUCKET_PREFIX (eller PRIVATE_OBJECT_DIR som fallback) må være satt",
    );
  }
  return `${fallback.replace(/^\/+|\/+$/g, "")}/observability-dwh`;
}

function isEnabled(): boolean {
  // Default OFF for å unngå at uploaderen begynner å pumpe data ut til en
  // bøtte før DWH-teamet er klar. Settes til "true" i prod-env når
  // bøtten er provisjonert.
  return (process.env.DWH_PARQUET_EXPORT_ENABLED ?? "").toLowerCase() === "true";
}

function previousUtcDay(now: Date = new Date()): { from: Date; to: Date; date: string } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
  const date = start.toISOString().slice(0, 10);
  return { from: start, to: new Date(end.getTime() - 1), date };
}

async function uploadBuffer(path: string, buf: Buffer): Promise<void> {
  const { bucketName, objectName } = parseObjectPath(path);
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(buf, {
    contentType: "application/vnd.apache.parquet",
    resumable: false,
    metadata: {
      cacheControl: "private, max-age=0",
    },
  });
}

async function alreadyCompleted(scopeRef: string, date: string): Promise<boolean> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ id: automationRuns.id })
    .from(automationRuns)
    .where(
      and(
        eq(automationRuns.kind, AUTOMATION_KIND),
        eq(automationRuns.referenceId, scopeRef),
        eq(automationRuns.status, "completed"),
        gte(automationRuns.startedAt, since),
      ),
    )
    .limit(1);
  // Filtrer på faktisk dato i details.date (since-vinduet er en
  // index-friendly forhåndsfilter; selve idempotens-nøkkelen er
  // (scopeRef, date) for å unngå at en kjøring rett etter midnatt
  // tolkes som "i går ble den gjort").
  if (rows.length === 0) return false;
  const row = (await db.execute(sql`
    SELECT 1 FROM automation_runs
    WHERE kind = ${AUTOMATION_KIND}
      AND reference_id = ${scopeRef}
      AND status = 'completed'
      AND details->>'date' = ${date}
    LIMIT 1
  `)).rows;
  return row.length > 0;
}

async function recordRun(
  scopeRef: string,
  date: string,
  status: "completed" | "failed",
  details: Record<string, unknown>,
  errorMessage?: string,
): Promise<void> {
  await db.insert(automationRuns).values({
    kind: AUTOMATION_KIND,
    referenceId: scopeRef,
    status,
    errorMessage: errorMessage ?? null,
    details: { date, ...details },
  });
}

async function emitFailureAlert(scope: string, kind: string, err: unknown): Promise<void> {
  try {
    const { createOrbNotification, ensureOrbTables } = await import("../../orb-memory");
    await ensureOrbTables();
    await createOrbNotification(
      "dwh_parquet_upload_failed",
      "DWH-eksport feilet",
      `Parquet-opplasting for ${kind} (${scope}) feilet: ${String(err).slice(0, 240)}`,
      "error",
      { scope, kind, error: String(err) },
    );
  } catch (alertErr) {
    logger.error(TAG, "Kunne ikke sende Orb-varsel om DWH-feil", {
      scope,
      kind,
      error: String(alertErr),
    });
  }
}

export async function runDwhParquetUpload(): Promise<UploadResult> {
  const result: UploadResult = {
    enabled: isEnabled(),
    attempted: 0,
    uploaded: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  if (!result.enabled) {
    return result;
  }

  const prefix = bucketPrefix();
  const { from, to, date } = previousUtcDay();

  // 1) Audit (global — audit_logs mangler tenant_id-kolonne).
  const auditScope = "global";
  const auditRef = `audit:${auditScope}`;
  result.attempted++;
  try {
    if (await alreadyCompleted(auditRef, date)) {
      result.skipped++;
    } else {
      const buf = await exportAuditParquet({ from, to });
      const path = `${prefix}/audit/dt=${date}/schema_v${AUDIT_PARQUET_SCHEMA_VERSION}/global.parquet`;
      await uploadBuffer(path, buf);
      await recordRun(auditRef, date, "completed", {
        path,
        bytes: buf.byteLength,
        schemaVersion: AUDIT_PARQUET_SCHEMA_VERSION,
      });
      result.uploaded++;
      logger.info(TAG, `Uploaded audit parquet (${buf.byteLength} bytes) → ${path}`);
    }
  } catch (err) {
    result.failed++;
    result.errors.push({ scope: auditScope, kind: "audit", error: String(err) });
    await recordRun(auditRef, date, "failed", { schemaVersion: AUDIT_PARQUET_SCHEMA_VERSION }, String(err));
    await emitFailureAlert(auditScope, "audit", err);
    logger.error(TAG, "Audit parquet-opplasting feilet", { error: String(err) });
  }

  // 2) ai_cost — én fil per aktiv tenant.
  const activeTenants = await db
    .select({ id: tenants.id, slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.status, "active"));

  for (const t of activeTenants) {
    const scopeRef = `ai_cost:${t.id}`;
    result.attempted++;
    try {
      if (await alreadyCompleted(scopeRef, date)) {
        result.skipped++;
        continue;
      }
      const buf = await exportAiCostParquet({ tenantId: t.id, from, to });
      const path = `${prefix}/ai_cost/dt=${date}/schema_v${AI_COST_PARQUET_SCHEMA_VERSION}/tenant=${t.id}.parquet`;
      await uploadBuffer(path, buf);
      await recordRun(scopeRef, date, "completed", {
        path,
        bytes: buf.byteLength,
        tenantSlug: t.slug,
        schemaVersion: AI_COST_PARQUET_SCHEMA_VERSION,
      });
      result.uploaded++;
      logger.info(TAG, `Uploaded ai_cost parquet for ${t.slug} (${buf.byteLength} bytes) → ${path}`);
    } catch (err) {
      result.failed++;
      result.errors.push({ scope: `tenant=${t.slug}`, kind: "ai_cost", error: String(err) });
      await recordRun(scopeRef, date, "failed", { tenantSlug: t.slug, schemaVersion: AI_COST_PARQUET_SCHEMA_VERSION }, String(err));
      await emitFailureAlert(`tenant=${t.slug}`, "ai_cost", err);
      logger.error(TAG, `ai_cost parquet-opplasting feilet for ${t.slug}`, { error: String(err) });
    }
  }

  return result;
}

// Eksportert for tester / manuell trigger fra admin-rute.
export const __testing = { previousUtcDay, bucketPrefix, isEnabled };
