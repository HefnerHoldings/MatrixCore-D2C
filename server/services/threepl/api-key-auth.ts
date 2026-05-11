// API-nøkkel-autentisering for 3PL-endepunkter. Nøkler ligger som hash i
// `system_settings.threepl_partners` (én pr. partner). Vi krever
// HMAC-signatur for write-endepunkter, og rate-limiter pr. partner.

import type { Request, Response, NextFunction } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import { db } from "../../db";
import { eq } from "drizzle-orm";
import { systemSettings } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "ThreePLAuth";

export interface ThreePLPartner {
  id: string;
  name: string;
  apiKeyHash: string;     // sha256(apiKey)
  hmacSecret: string;     // for body-signature
  allowedFronts?: string[]; // begrens til disse front-id-ene; undefined = alle
  rateLimitPerMin?: number;
  contactEmail?: string;
  // Task #1971 — hvilke warehouses tilhører partneren. Brukes av
  // `pullPendingShipments` til å filtrere så hver partner kun ser
  // sine egne ordre. Kan også resolves dynamisk fra
  // `warehouses.threepl_partner_id = partner.id` for partnere som er
  // synket fra `threepl_partners`-tabellen.
  warehouseIds?: string[];
}

interface ThreePLConfig {
  partners: ThreePLPartner[];
}

const SETTING_KEY = "threepl_partners";

export async function loadThreePLConfig(): Promise<ThreePLConfig> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, SETTING_KEY));
  if (!row || !row.value) return { partners: [] };
  const v = row.value as { partners?: ThreePLPartner[] } | ThreePLPartner[];
  if (Array.isArray(v)) return { partners: v };
  return { partners: v.partners ?? [] };
}

export async function saveThreePLConfig(cfg: ThreePLConfig): Promise<void> {
  await db.insert(systemSettings).values({ key: SETTING_KEY, value: cfg })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: cfg, updatedAt: new Date() } });
}

function sha256Hex(s: string): string {
  return createHmac("sha256", "").update(s).digest("hex");
}

function eqConstantTime(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try { return timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch { return false; }
}

// In-memory rate limiter (per partner; resets every minute). Enkel og
// tilstrekkelig for én-instans deployment.
const rlBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(partnerId: string, limitPerMin: number): boolean {
  const now = Date.now();
  let b = rlBuckets.get(partnerId);
  if (!b || b.resetAt < now) {
    b = { count: 0, resetAt: now + 60_000 };
    rlBuckets.set(partnerId, b);
  }
  b.count++;
  return b.count <= limitPerMin;
}

declare global {
  namespace Express {
    interface Request {
      threeplPartner?: ThreePLPartner;
    }
  }
}

/**
 * Middleware: verifiser X-3PL-Key (delt-hemmelighet) og — for write —
 * X-3PL-Signature (HMAC-SHA256 av request-body).
 */
export function require3PLAuth(opts: { requireSignature?: boolean } = {}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const apiKey = (req.headers["x-3pl-key"] as string | undefined)?.trim();
    if (!apiKey) {
      res.status(401).json({ error: "missing X-3PL-Key" });
      return;
    }
    const cfg = await loadThreePLConfig();
    const keyHash = sha256Hex(apiKey);
    const partner = cfg.partners.find((p) => eqConstantTime(p.apiKeyHash, keyHash));
    if (!partner) {
      logger.warn(TAG, "Unauthorized 3PL request", { ip: req.ip, path: req.path });
      res.status(401).json({ error: "invalid api key" });
      return;
    }

    const limit = partner.rateLimitPerMin ?? 120;
    if (!checkRateLimit(partner.id, limit)) {
      res.status(429).json({ error: "rate limit exceeded" });
      return;
    }

    if (opts.requireSignature) {
      const sig = (req.headers["x-3pl-signature"] as string | undefined)?.trim();
      if (!sig) {
        res.status(401).json({ error: "missing X-3PL-Signature" });
        return;
      }
      const raw = (req as unknown as { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      const expected = createHmac("sha256", partner.hmacSecret).update(raw).digest("hex");
      if (!eqConstantTime(expected, sig)) {
        res.status(401).json({ error: "invalid signature" });
        return;
      }
    }

    req.threeplPartner = partner;
    next();
  };
}

export function hashApiKey(plain: string): string {
  return sha256Hex(plain);
}
