// Task #2489 + #2758 — Error-tracker. Skriver server-side feil til
// `tenant_errors` med tenant-tag, request-id og stack-trace. Beregner i
// tillegg en stabil fingerprint og upsert-er en gruppe-rad i
// `tenant_error_groups` (Sentry-stil dedup). Når en NY fingerprint
// dukker opp første gang, sender vi Orb-varsel slik at on-call ikke
// må polle UI-en for å oppdage nye feil-klasser.
import type { Request } from "express";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { tenantErrors, tenantErrorGroups } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "TenantErrorTracker";

export interface RecordErrorInput {
  tenantId?: string | null;
  organizationId?: string | null;
  frontId?: string | null;
  requestId?: string | null;
  method?: string | null;
  path?: string | null;
  statusCode?: number | null;
  errorName?: string | null;
  errorMessage: string;
  stackTrace?: string | null;
  source?: "express" | "uncaught" | "unhandled-rejection" | "worker";
  userAgent?: string | null;
  ipAddress?: string | null;
}

// Stabil fingerprint = SHA-1 av (errorName | normalisertPath | statusCode |
// første ikke-tomme stack-frame). Path-parametre normaliseres så
// `/api/foo/123/bar` og `/api/foo/456/bar` deler gruppe.
export function computeErrorFingerprint(input: {
  errorName?: string | null;
  path?: string | null;
  statusCode?: number | null;
  stackTrace?: string | null;
  errorMessage?: string | null;
}): string {
  const errorName = (input.errorName ?? "Error").trim();
  const path = normalizePath(input.path ?? "");
  const statusCode = input.statusCode ?? 0;
  const firstFrame = firstStackFrame(input.stackTrace);
  // Fall tilbake til melding hvis vi ikke har stack — siste skanse for
  // dedup når feil er rapportert uten stack (eks. worker uten Error-obj).
  const tail = firstFrame || (input.errorMessage ?? "").slice(0, 200);
  const key = `${errorName}|${path}|${statusCode}|${tail}`;
  return createHash("sha1").update(key).digest("hex").slice(0, 32);
}

function normalizePath(path: string): string {
  if (!path) return "";
  // Strip query.
  const noQuery = path.split("?")[0];
  // Erstatt UUID-er, lange hex- og rene tall-segmenter med plassholder.
  return noQuery
    .split("/")
    .map((seg) => {
      if (!seg) return seg;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ":uuid";
      if (/^[0-9a-f]{16,}$/i.test(seg)) return ":hex";
      if (/^\d+$/.test(seg)) return ":n";
      return seg;
    })
    .join("/");
}

function firstStackFrame(stack?: string | null): string {
  if (!stack) return "";
  for (const line of stack.split("\n")) {
    const t = line.trim();
    if (t.startsWith("at ")) return t.slice(0, 240);
  }
  return "";
}

export async function recordTenantError(input: RecordErrorInput): Promise<void> {
  const fingerprint = computeErrorFingerprint({
    errorName: input.errorName,
    path: input.path,
    statusCode: input.statusCode,
    stackTrace: input.stackTrace,
    errorMessage: input.errorMessage,
  });
  try {
    await db.insert(tenantErrors).values({
      tenantId: input.tenantId ?? null,
      organizationId: input.organizationId ?? null,
      frontId: input.frontId ?? null,
      requestId: input.requestId ?? null,
      method: input.method ?? null,
      path: input.path ?? null,
      statusCode: input.statusCode ?? null,
      errorName: input.errorName ?? null,
      errorMessage: input.errorMessage.slice(0, 4000),
      stackTrace: input.stackTrace ? input.stackTrace.slice(0, 16000) : null,
      source: input.source ?? "express",
      userAgent: input.userAgent ?? null,
      ipAddress: input.ipAddress ?? null,
      fingerprint,
    });
  } catch (err) {
    logger.warn(TAG, "recordTenantError failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  // Upsert gruppe — returnerer `created` for å vite om dette er en NY
  // feil-klasse vi bør varsle om.
  try {
    const isNew = await upsertErrorGroup({
      tenantId: input.tenantId ?? null,
      fingerprint,
      errorName: input.errorName ?? null,
      errorMessage: input.errorMessage.slice(0, 1000),
      path: input.path ?? null,
      statusCode: input.statusCode ?? null,
    });
    if (isNew) {
      await emitNewErrorAlert({
        tenantId: input.tenantId ?? null,
        fingerprint,
        errorName: input.errorName ?? null,
        errorMessage: input.errorMessage,
        path: input.path ?? null,
        statusCode: input.statusCode ?? null,
      });
    }
  } catch (err) {
    logger.warn(TAG, "upsert error group failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// Sann hvis raden ble OPPRETTET (ny gruppe). Atomisk: en enkelt
// INSERT ... ON CONFLICT DO UPDATE returnerer `xmax = 0` for innsetninger
// så vi unngår TOCTOU mellom "finnes?" og "opprett".
async function upsertErrorGroup(g: {
  tenantId: string | null;
  fingerprint: string;
  errorName: string | null;
  errorMessage: string | null;
  path: string | null;
  statusCode: number | null;
}): Promise<boolean> {
  const r = await db.execute<{ created: boolean }>(sql`
    INSERT INTO tenant_error_groups (
      tenant_id, fingerprint, error_name, error_message, path, status_code,
      occurrences, first_seen_at, last_seen_at, status
    ) VALUES (
      ${g.tenantId}, ${g.fingerprint}, ${g.errorName}, ${g.errorMessage},
      ${g.path}, ${g.statusCode}, 1, now(), now(), 'open'
    )
    ON CONFLICT (tenant_id, fingerprint) DO UPDATE SET
      occurrences = tenant_error_groups.occurrences + 1,
      last_seen_at = now(),
      -- Re-åpne resolved grupper automatisk når feilen kommer tilbake.
      status = CASE
        WHEN tenant_error_groups.status = 'resolved' THEN 'open'
        ELSE tenant_error_groups.status
      END,
      error_name    = COALESCE(EXCLUDED.error_name,    tenant_error_groups.error_name),
      error_message = COALESCE(EXCLUDED.error_message, tenant_error_groups.error_message),
      path          = COALESCE(EXCLUDED.path,          tenant_error_groups.path),
      status_code   = COALESCE(EXCLUDED.status_code,   tenant_error_groups.status_code)
    RETURNING (xmax = 0) AS created
  `);
  const rows = (((r as { rows?: Array<{ created: boolean }> }).rows) ?? []);
  return rows[0]?.created === true;
}

async function emitNewErrorAlert(g: {
  tenantId: string | null;
  fingerprint: string;
  errorName: string | null;
  errorMessage: string;
  path: string | null;
  statusCode: number | null;
}): Promise<void> {
  // Marker notified_at først så vi ikke kan dobbel-varsle ved race.
  try {
    await db.execute(sql`
      UPDATE tenant_error_groups
      SET notified_at = now()
      WHERE tenant_id IS NOT DISTINCT FROM ${g.tenantId}
        AND fingerprint = ${g.fingerprint}
        AND notified_at IS NULL
    `);
  } catch (err) {
    logger.warn(TAG, "mark notified failed", { error: String(err) });
  }
  try {
    const { createOrbNotification, ensureOrbTables } = await import("../../orb-memory");
    await ensureOrbTables();
    const title = `Ny feil: ${g.errorName ?? "Error"}`;
    const where = [g.path, g.statusCode ? `(${g.statusCode})` : ""].filter(Boolean).join(" ");
    const body = `${where ? where + " — " : ""}${g.errorMessage.slice(0, 220)}`;
    await createOrbNotification(
      "tenant_error_new_group",
      title,
      body,
      "warning",
      {
        tenantId: g.tenantId,
        fingerprint: g.fingerprint,
        path: g.path,
        statusCode: g.statusCode,
      },
    );
  } catch (alertErr) {
    logger.warn(TAG, "Orb-varsel for ny feil-gruppe feilet", {
      fingerprint: g.fingerprint,
      error: String(alertErr),
    });
  }
}

// Pull tenant/front-id fra `req` på best-effort basis. Vi bruker både
// tenantContext (satt av tenant-scope-middleware) og req.front (fra
// front-resolveren) — uansett hvilken som er populert.
export function extractTenantFromRequest(req: Request): {
  tenantId: string | null;
  organizationId: string | null;
  frontId: string | null;
  requestId: string | null;
} {
  const ctx = req.tenantContext ?? null;
  const reqAny = req as Request & { front?: { frontId?: string } | null; id?: string };
  const headerReqId = req.header?.("x-request-id") ?? req.header?.("X-Request-Id") ?? null;
  return {
    tenantId: ctx?.tenantId ?? null,
    organizationId: ctx?.organizationId ?? null,
    frontId: reqAny.front?.frontId ?? null,
    requestId: reqAny.id ?? headerReqId ?? null,
  };
}
