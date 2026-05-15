// Strukturert audit-logging av alle /api/v1/* kall.
import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "../../db";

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
        ${req.ip ?? null},
        ${(req.headers["user-agent"] as string | undefined) ?? null},
        ${req.apiRequestId ?? null},
        ${errorCode ? String(errorCode) : null}
      )
    `).catch(() => {});
  });
  next();
}
