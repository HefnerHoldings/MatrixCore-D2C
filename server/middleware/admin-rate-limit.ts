// Task #1868 — Per-admin rate-limit på interne abonnement-endepunkter.
//
// Token-bucket per (userId, scope) over de siste 60 sekundene. Dette er
// orthogonalt fra `tenantRateLimit` (per-front) — denne middleware-en
// skal hindre at en enkelt admin-bruker ved et uhell (eller en ondsinnet
// session) sender hundrevis av status-mutasjoner mot subscription-API-et
// (pause/resume/cancel/swap) per minutt og knekker SLA-en for alle andre
// admin-brukere på samme front.
//
// Defaults er 60 req/min per admin per scope; superadmin får ingen ekte
// limit (de driver bulk-operasjoner via admin-konsoll). Konfigurerbar via
// env `ADMIN_RATE_LIMIT_PER_MIN` for ops-justering uten redeploy.

import type { Request, Response, NextFunction } from "express";
import { logger } from "../logger";

type Bucket = { hits: number[] };
const buckets = new Map<string, Bucket>();
const WINDOW_MS = 60_000;

function tick(bucket: Bucket, max: number): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const now = Date.now();
  while (bucket.hits.length > 0 && bucket.hits[0] <= now - WINDOW_MS) bucket.hits.shift();
  if (bucket.hits.length >= max) {
    const oldest = bucket.hits[0] ?? now;
    const retryAfterMs = WINDOW_MS - (now - oldest);
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)), remaining: 0 };
  }
  bucket.hits.push(now);
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, max - bucket.hits.length) };
}

function resolveLimit(): number {
  const raw = process.env.ADMIN_RATE_LIMIT_PER_MIN;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) {
    while (b.hits.length > 0 && b.hits[0] <= now - WINDOW_MS) b.hits.shift();
    if (b.hits.length === 0) buckets.delete(k);
  }
}, 60_000).unref?.();

export function adminRateLimit(scope: string) {
  return function adminRateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (req.method === "HEAD" || req.method === "OPTIONS") { next(); return; }
    if (req.session?.isAdmin !== true) { next(); return; }

    // Superadmin uten frontId = global tilgang, ingen rate-limit (samme
    // mønster som `tenantRateLimit`). Bruk `userId` så det funker selv om
    // session.frontId er satt.
    if (req.session.role === "superadmin" && !req.session.frontId) { next(); return; }

    const userId = req.session.userId;
    if (!userId) { next(); return; }

    const max = resolveLimit();
    const key = `${scope}:${userId}`;
    let bucket = buckets.get(key);
    if (!bucket) { bucket = { hits: [] }; buckets.set(key, bucket); }

    const tres = tick(bucket, max);
    res.setHeader("X-Admin-RateLimit-Limit", String(max));
    res.setHeader("X-Admin-RateLimit-Remaining", String(tres.remaining));
    if (!tres.allowed) {
      res.setHeader("Retry-After", String(tres.retryAfterSec));
      logger.warn("AdminRateLimit", "Admin rate limit hit", { userId, scope, limit: max });
      res.status(429).json({
        error: "rate_limited",
        message: `Admin-rate-limit (${max}/min) overskredet for denne handlingen. Prøv igjen om ${tres.retryAfterSec}s.`,
        retryAfterSec: tres.retryAfterSec,
      });
      return;
    }
    next();
  };
}
