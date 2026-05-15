// Task #2489 — Error-tracker. Skriver server-side feil til `tenant_errors`
// med tenant-tag, request-id og stack-trace. Best-effort.
import type { Request } from "express";
import { db } from "../../db";
import { tenantErrors } from "@shared/schema";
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

export async function recordTenantError(input: RecordErrorInput): Promise<void> {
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
    });
  } catch (err) {
    logger.warn(TAG, "recordTenantError failed", {
      error: err instanceof Error ? err.message : String(err),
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
