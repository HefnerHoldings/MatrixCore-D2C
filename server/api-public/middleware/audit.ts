// Strukturert audit-logging av alle /api/v1/* kall.
import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logAuditSystem } from "../../audit";

export function auditMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.on("finish", () => {
    const ctx = req.apiContext;
    const startedAt = req.apiStartedAt ?? Date.now();
    const latency = Date.now() - startedAt;
    const route = req.route?.path
      ? (req.baseUrl ?? "") + req.route.path
      : req.originalUrl.split("?")[0];
    const errorCode = res.statusCode >= 400 ? res.getHeader("X-Error-Code") : null;
    const ip =
      (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      null;
    const userAgent = (req.headers["user-agent"] as string | undefined) ?? null;

    db.execute(sql`
      INSERT INTO baas_api_audit_log
        (tenant_id, api_key_id, method, route, status, latency_ms, ip, user_agent, request_id, error_code)
      VALUES (
        ${ctx?.tenantId ?? null},
        ${ctx?.apiKeyId ?? null},
        ${req.method},
        ${route},
        ${res.statusCode},
        ${latency},
        ${ip},
        ${userAgent},
        ${req.apiRequestId ?? null},
        ${errorCode ? String(errorCode) : null}
      )
    `).catch(() => {});

    // Task #2447 — speil hver BaaS-API-kall til den delte audit-loggen
    // slik at tenant-superadmin og compliance-rapporter får BaaS-aktivitet
    // i samme oversikt som øvrige admin-handlinger. `baas_api_audit_log`
    // beholdes som detaljert per-key view.
    void logAuditSystem({
      actor: ctx?.apiKeyId ? `api_key:${ctx.apiKeyId}` : "api_key:unknown",
      action: "baas_api_call",
      entityType: "baas_api",
      entityId: ctx?.apiKeyId ?? null,
      details: {
        tenantId: ctx?.tenantId ?? null,
        apiKeyId: ctx?.apiKeyId ?? null,
        method: req.method,
        route,
        status: res.statusCode,
        latencyMs: latency,
        requestId: req.apiRequestId ?? null,
        userAgent,
        errorCode: errorCode ? String(errorCode) : null,
      },
      ipAddress: ip,
    });
  });
  next();
}
