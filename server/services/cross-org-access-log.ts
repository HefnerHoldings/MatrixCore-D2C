// Task #2294 — Cross-org tilgangs-logg.
//
// Insertes hver gang en bruker leser data fra en annen organization enn
// sin primære. For sporing og GDPR. Skriving er fire-and-forget — vi
// blokkerer ALDRI request-pathen pga. logg-feil.
import type { Request } from "express";
import { db } from "../db";
import { crossOrgAccessLog } from "@shared/schema";
import { logger } from "../logger";
import type { TenantContext } from "../middleware/tenant-scope";
import type { CrossOrgPermission } from "@shared/schema";

export interface RecordCrossOrgAccessInput {
  ctx: TenantContext;
  targetOrgId: string;
  resourceType: string;
  resourceId?: string | null;
  permission?: CrossOrgPermission | null;
  via: "via_role" | "via_grant";
  ipAddress?: string | null;
}

export async function recordCrossOrgAccess(input: RecordCrossOrgAccessInput): Promise<void> {
  try {
    await db.insert(crossOrgAccessLog).values({
      tenantId: input.ctx.tenantId,
      userId: input.ctx.userId,
      sourceOrgId: input.ctx.organizationId,
      targetOrgId: input.targetOrgId,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      accessVia: input.via,
      permission: input.permission ?? null,
      ipAddress: input.ipAddress ?? null,
    });
  } catch (err) {
    logger.warn("CrossOrgAccessLog", "insert failed", { error: String(err) });
  }
}

export function recordCrossOrgAccessForRequest(
  req: Request,
  args: Omit<RecordCrossOrgAccessInput, "ctx" | "ipAddress"> & { ctx?: TenantContext },
): void {
  const ctx = args.ctx ?? req.tenantContext;
  if (!ctx) return;
  const ip = (req.ip ?? req.headers["x-forwarded-for"] ?? null) as string | null;
  // userId-feltet på loggen skal være _bruker_-id, ikke org-id. Fiks her:
  void recordCrossOrgAccess({
    ctx: { ...ctx },
    targetOrgId: args.targetOrgId,
    resourceType: args.resourceType,
    resourceId: args.resourceId ?? null,
    permission: args.permission ?? null,
    via: args.via,
    ipAddress: ip,
  }).catch(() => {
    /* allerede logget i recordCrossOrgAccess */
  });
}
