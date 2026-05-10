// Task #1966 — Enkel IP-basert rate-limit for /api/discount-codes/apply.
//
// Mål: bremse brute-force-prøving av rabatt-koder fra én IP.
// Vindu: rullerende 60s — 10 forsøk per minutt. Etter 30 forsøk
// innenfor det rullerende vinduet (3x grensen) blokkeres IP-en i 1
// time. In-process-Map er mer enn nok for én eller noen få noder;
// hvis vi senere flytter til flere instanser kan transporten byttes
// til Redis/Postgres NOTIFY uten å endre kontrakten.

import type { Request, Response, NextFunction } from "express";
import { logger } from "../logger";

interface Bucket {
  hits: number[];     // unix-ms av siste forsøk
  blockedUntil: number; // unix-ms; 0 = ikke blokkert
}

const WINDOW_MS = 60_000;
const SOFT_LIMIT_PER_WINDOW = 10;
const HARD_BLOCK_LIMIT = 30;
const HARD_BLOCK_DURATION_MS = 60 * 60_000; // 1t

const buckets = new Map<string, Bucket>();

function extractIp(req: Request): string {
  // Sikkerhets-detalj: vi stoler KUN på `req.ip` (som Express utleder
  // kontrollert basert på `app.set('trust proxy', …)`). Direkte lesing
  // av X-Forwarded-For-headeren kunne latt en angriper rotere "IP" i
  // hver request og dermed bypasse både soft-limit og hard-block.
  return (req.ip || req.socket?.remoteAddress || "0.0.0.0").toString();
}

function gc(now: number): void {
  if (buckets.size < 5_000) return;
  for (const [ip, b] of buckets.entries()) {
    if (b.blockedUntil > now) continue;
    const recent = b.hits.filter((t) => now - t < WINDOW_MS);
    if (recent.length === 0) buckets.delete(ip);
    else b.hits = recent;
  }
}

export function ipRateLimitDiscountApply(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const ip = extractIp(req);
  let b = buckets.get(ip);
  if (!b) {
    b = { hits: [], blockedUntil: 0 };
    buckets.set(ip, b);
  }
  if (b.blockedUntil > now) {
    res.status(429).json({
      ok: false,
      error: "For mange forsøk. Vent litt og prøv igjen.",
      errorCode: "RATE_LIMITED",
      retryAfterSec: Math.ceil((b.blockedUntil - now) / 1000),
    });
    return;
  }
  b.hits = b.hits.filter((t) => now - t < WINDOW_MS);
  b.hits.push(now);
  gc(now);
  if (b.hits.length > HARD_BLOCK_LIMIT) {
    b.blockedUntil = now + HARD_BLOCK_DURATION_MS;
    logger.warn("IpRateLimit", `IP blokkert 1t etter ${b.hits.length} forsøk`, { ip });
    res.status(429).json({
      ok: false,
      error: "For mange forsøk. Konto midlertidig blokkert.",
      errorCode: "RATE_LIMITED",
      retryAfterSec: Math.ceil(HARD_BLOCK_DURATION_MS / 1000),
    });
    return;
  }
  if (b.hits.length > SOFT_LIMIT_PER_WINDOW) {
    res.status(429).json({
      ok: false,
      error: "For mange forsøk. Vent et minutt.",
      errorCode: "RATE_LIMITED",
      retryAfterSec: 60,
    });
    return;
  }
  next();
}

/** Test-only: tøm buckets. */
export function _resetIpRateLimitForTests(): void {
  buckets.clear();
}
