// Per-API-key rate limit. Postgres-backed sliding minute counter.
// Returns 429 + Retry-After on burst, sets RateLimit-* headers always.
import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { sendProblem } from "./problem-details";

const DEFAULT_LIMIT_PER_MIN = 600;

function windowStart(d: Date = new Date()): Date {
  const s = new Date(d);
  s.setUTCSeconds(0, 0);
  return s;
}

export async function rateLimitMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const ctx = req.apiContext;
  if (!ctx) return next();
  const limit = ctx.rateLimitPerMin ?? DEFAULT_LIMIT_PER_MIN;
  const ws = windowStart();
  const wsIso = ws.toISOString();
  const resetAt = new Date(ws.getTime() + 60_000);

  try {
    const result = await db.execute(sql`
      INSERT INTO baas_rate_limit_counters (api_key_id, window_start, count)
      VALUES (${ctx.apiKeyId}, ${wsIso}, 1)
      ON CONFLICT (api_key_id, window_start) DO UPDATE SET count = baas_rate_limit_counters.count + 1
      RETURNING count
    `);
    const rows = (result as unknown as { rows?: Array<{ count: number }> }).rows ?? [];
    const count = Number(rows[0]?.count ?? 1);
    const remaining = Math.max(0, limit - count);
    res.setHeader("X-RateLimit-Limit", String(limit));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.floor(resetAt.getTime() / 1000)));
    if (count > limit) {
      const retryAfter = Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/rate_limited",
        title: "Too Many Requests",
        status: 429,
        code: "rate_limited",
        detail: `API key exceeded ${limit} requests/minute.`,
        instance: req.originalUrl,
      });
    }
    next();
  } catch {
    // Fail-open: rate-limit storage glitch shouldn't break the request.
    next();
  }
}

// Background job: prune old counters (older than 10 minutes).
export async function pruneRateLimitCounters(): Promise<number> {
  const result = await db.execute(sql`
    DELETE FROM baas_rate_limit_counters WHERE window_start < NOW() - INTERVAL '10 minutes'
  `);
  return (result as unknown as { rowCount?: number }).rowCount ?? 0;
}

// Background job: prune expired idempotency keys.
export async function pruneIdempotencyKeys(): Promise<number> {
  const result = await db.execute(sql`
    DELETE FROM baas_idempotency_keys WHERE expires_at < NOW()
  `);
  return (result as unknown as { rowCount?: number }).rowCount ?? 0;
}
