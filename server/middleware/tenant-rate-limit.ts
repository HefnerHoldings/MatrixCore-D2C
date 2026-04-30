// Task #486 — per-front rate-limit-middleware for admin-API.
// Token-bucket per (frontId) basert på siste 60 sekunders forespørsler.
// Limit hentes fra effektiv plan (`getEffectiveLimits`), med per-front-
// overstyring i `tenantSubscriptions.rateLimitOverride`.
//
// Skipping-regler:
//   - Superadmin uten frontId i session → ingen limit (global tilgang)
//   - Bruker uten innlogget session → middleware lar requesten passere
//     (downstream `requireAdmin` returnerer 401 først)
//   - HEAD/OPTIONS → ikke tellet (preflight skal aldri bli stoppet)
//
// Limit-cache holdes i 60 sek for å unngå DB-treff per request.

import type { Request, Response, NextFunction } from "express";
import { logger } from "../logger";
import { getEffectiveLimits } from "../services/tenant-billing/plans";

type Bucket = { hits: number[] };
const buckets = new Map<string, Bucket>();
const WINDOW_MS = 60_000;

type CachedLimit = { limit: number; expiresAt: number };
const limitCache = new Map<string, CachedLimit>();
const LIMIT_CACHE_TTL_MS = 60_000;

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

function getBucket(frontId: string): Bucket {
  let b = buckets.get(frontId);
  if (!b) { b = { hits: [] }; buckets.set(frontId, b); }
  return b;
}

async function resolveLimit(frontId: string): Promise<number> {
  const now = Date.now();
  const cached = limitCache.get(frontId);
  if (cached && cached.expiresAt > now) return cached.limit;
  let limit = 60; // konservativ default hvis vi ikke får oppløst plan
  try {
    const eff = await getEffectiveLimits(frontId);
    if (eff && typeof eff.limits.api_rate_per_min === "number" && eff.limits.api_rate_per_min > 0) {
      limit = eff.limits.api_rate_per_min;
    } else if (eff && eff.limits.api_rate_per_min < 0) {
      limit = Number.MAX_SAFE_INTEGER; // ubegrenset
    }
  } catch (err) {
    logger.warn("TenantRateLimit", "Failed to resolve plan limit", { frontId, error: String(err) });
  }
  limitCache.set(frontId, { limit, expiresAt: now + LIMIT_CACHE_TTL_MS });
  return limit;
}

export function invalidateTenantRateLimitCache(frontId?: string): void {
  if (frontId) limitCache.delete(frontId);
  else limitCache.clear();
}

// GC for å holde maps små
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) {
    while (b.hits.length > 0 && b.hits[0] <= now - WINDOW_MS) b.hits.shift();
    if (b.hits.length === 0) buckets.delete(k);
  }
  for (const [k, c] of limitCache) {
    if (c.expiresAt <= now) limitCache.delete(k);
  }
}, 60_000).unref?.();

export async function tenantRateLimit(req: Request, res: Response, next: NextFunction): Promise<void> {
  // Preflight og lette metoder må aldri stoppes.
  if (req.method === "HEAD" || req.method === "OPTIONS") {
    next();
    return;
  }

  // Hopp over hvis ingen aktiv session — la `requireAdmin` håndtere auth.
  if (req.session?.isAdmin !== true) {
    next();
    return;
  }

  const frontId = req.session.frontId ?? null;
  // Superadmin uten frontId = global tilgang, ingen rate-limit.
  if (!frontId) {
    next();
    return;
  }

  try {
    const limit = await resolveLimit(frontId);
    if (limit >= Number.MAX_SAFE_INTEGER) {
      next();
      return;
    }
    const bucket = getBucket(frontId);
    const tres = tick(bucket, limit);
    res.setHeader("X-Tenant-RateLimit-Limit", String(limit));
    res.setHeader("X-Tenant-RateLimit-Remaining", String(tres.remaining));
    if (!tres.allowed) {
      res.setHeader("Retry-After", String(tres.retryAfterSec));
      res.status(429).json({
        error: "rate_limited",
        message: `Front-rate-limit (${limit}/min) overskredet. Prøv igjen om ${tres.retryAfterSec}s.`,
        retryAfterSec: tres.retryAfterSec,
      });
      return;
    }
    next();
  } catch (err) {
    logger.warn("TenantRateLimit", "Middleware error — allowing request", { frontId, error: String(err) });
    next();
  }
}
