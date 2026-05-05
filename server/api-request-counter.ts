import type { Request, Response, NextFunction } from "express";
import { db } from "./db";
import { apiRequestCounts } from "@shared/schema";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

const FLUSH_INTERVAL_MS = 10_000;

const pendingDeltas = new Map<string, number>();
let flushTimer: NodeJS.Timeout | null = null;
let flushing = false;

function todayUtcKey(): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function flushApiRequestCounts(): Promise<void> {
  if (flushing) return;
  if (pendingDeltas.size === 0) return;
  flushing = true;
  const snapshot = Array.from(pendingDeltas.entries());
  pendingDeltas.clear();
  try {
    for (const [date, delta] of snapshot) {
      if (delta <= 0) continue;
      await db.execute(sql`
        INSERT INTO ${apiRequestCounts} (date, count, updated_at)
        VALUES (${date}, ${delta}, NOW())
        ON CONFLICT (date) DO UPDATE
          SET count = ${apiRequestCounts.count} + EXCLUDED.count,
              updated_at = NOW()
      `);
    }
  } catch (err) {
    for (const [date, delta] of snapshot) {
      pendingDeltas.set(date, (pendingDeltas.get(date) ?? 0) + delta);
    }
    logger.warn("ApiRequestCounter", "Klarte ikke flushe api_request_counts", {
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    flushing = false;
  }
}

function ensureFlushTimer() {
  if (flushTimer) return;
  flushTimer = setInterval(() => {
    flushApiRequestCounts().catch(() => {});
  }, FLUSH_INTERVAL_MS);
  if (typeof flushTimer.unref === "function") flushTimer.unref();
}

export function apiRequestCounterMiddleware() {
  ensureFlushTimer();
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.path.startsWith("/api")) {
      const key = todayUtcKey();
      pendingDeltas.set(key, (pendingDeltas.get(key) ?? 0) + 1);
    }
    next();
  };
}

export function stopApiRequestCounter() {
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
}
