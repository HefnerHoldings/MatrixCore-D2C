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
