import type { Request } from "express";
import { db } from "./db";
import { auditLogs } from "@shared/schema";
import { logger } from "./logger";

export async function logAudit(
  req: Request,
  action: string,
  entityType: string,
  entityId?: string | null,
  details?: Record<string, unknown>
): Promise<void> {
  try {
    const adminUser = req.session?.userId || "unknown";
    const ipAddress =
      (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
      req.socket?.remoteAddress ||
      null;

    await db.insert(auditLogs).values({
      adminUser,
      action,
      entityType,
      entityId: entityId || null,
      details: details || null,
      ipAddress,
    });
  } catch (error) {
    logger.error("Audit", "Failed to write audit log", {
      action,
      entityType,
      entityId,
      error: String(error),
    });
  }
}

// Task #2117 — System-side audit-helper for kontekster uten Express
// Request (postback-mottaker, scheduler-jobber, WS-broadcasts). Tar
// `actor`-strengen direkte (typisk "system", "partner:<id>" eller
// "admin:<userId>") så audit-rapporter kan skille opphav.
export async function logAuditSystem(args: {
  actor: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      adminUser: args.actor,
      action: args.action,
      entityType: args.entityType,
      entityId: args.entityId || null,
      details: args.details ?? null,
      ipAddress: args.ipAddress ?? null,
    });
  } catch (error) {
    logger.error("Audit", "Failed to write system audit log", {
      action: args.action,
      entityType: args.entityType,
      entityId: args.entityId,
      error: String(error),
    });
  }
}
