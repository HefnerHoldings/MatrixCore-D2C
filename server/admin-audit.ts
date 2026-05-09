// Task #797 — Strukturert tilgangs-logg for admin-API.
// Brukes av auth-helpers og endepunkter som håndterer sensitive ressurser
// for å registrere både avviste og vellykkede tilgangsforsøk.
import type { Request, Response, NextFunction } from "express";
import { db } from "./db";
import { adminAuditLog } from "@shared/schema";
import { logger } from "./logger";

export type AdminAuditOutcome = "allowed" | "denied";

export interface AdminAuditEvent {
  outcome: AdminAuditOutcome;
  reason: string;
  endpoint?: string;
  resourceType?: string | null;
  resourceId?: string | null;
  details?: Record<string, unknown> | null;
}

function clientIp(req: Request): string | null {
  const fwd = (req.headers["x-forwarded-for"] as string | undefined)
    ?.split(",")[0]
    ?.trim();
  return fwd || req.socket?.remoteAddress || req.ip || null;
}

export async function logAdminAccess(
  req: Request,
  event: AdminAuditEvent,
): Promise<void> {
  try {
    const endpoint = event.endpoint
      || (req.originalUrl ? req.originalUrl.split("?")[0] : req.path)
      || "(unknown)";
    await db.insert(adminAuditLog).values({
      userId: req.session?.userId || null,
      role: req.session?.role || null,
      frontId: req.session?.frontId ?? null,
      ipAddress: clientIp(req),
      method: req.method ?? null,
      endpoint,
      resourceType: event.resourceType ?? null,
      resourceId: event.resourceId ?? null,
      outcome: event.outcome,
      reason: event.reason,
      details: event.details ?? null,
    });
  } catch (err) {
    logger.error("AdminAudit", "Failed to write admin access log", {
      reason: event.reason,
      outcome: event.outcome,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// Wrapper for `userCanAccessFront`-deny: send et standard front_mismatch-svar
// og logg samtidig. Returner true hvis tilgang ble nektet (caller bør
// `return`).
export async function denyFrontMismatch(
  req: Request,
  res: Response,
  opts: {
    resourceType: string;
    resourceId?: string | null;
    resourceFrontId?: string | null;
    // Task #1861 — utvidet til å akseptere vilkårlig respons-payload slik
    // at nyere ruter kan returnere `{ error_code: "ORDER.FRONT_MISMATCH" }`
    // på samme kontrakt som resten av Ordre-API-et. Eldre kallere som
    // sender `{ error: "..." }` fungerer fortsatt.
    okPayload?: Record<string, unknown>,
  },
): Promise<true> {
  const payload = opts.okPayload ?? { error: "front_mismatch" };
  res.status(403).json(payload);
  await logAdminAccess(req, {
    outcome: "denied",
    reason: "front_mismatch",
    resourceType: opts.resourceType,
    resourceId: opts.resourceId ?? null,
    details: {
      sessionFrontId: req.session?.frontId ?? null,
      resourceFrontId: opts.resourceFrontId ?? null,
    },
  });
  return true;
}
