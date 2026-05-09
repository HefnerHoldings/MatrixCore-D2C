// Task #1861 — Per-admin rate-limit-tuning for Ordre-API-et.
//
// Speiler mønsteret fra `cross-front-auto-pause-tuning.ts`: vi leser
// terskler fra `system_settings.admin_orders_limits` (validert med Zod),
// faller tilbake til defaults hvis nøkkelen ikke er satt, og cacher
// resultatet i prosess i 30 sekunder slik at hver request ikke trigger
// en DB-rundtur. Express-rate-limit kaller `max`-funksjonen ved hver
// request, så snapshotet hentes synkront fra cachen — re-fetchet i
// bakgrunnen når TTL har utløpt.

import { z } from "zod";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { logger } from "../logger";

const TAG = "AdminOrdersLimits";

export const adminOrdersLimitsSchema = z.object({
  // Task #1861-spec: 60 list/min og 600 detail/min per admin.
  listMax: z.number().int().min(10).max(10_000).default(60),
  listWindowMs: z.number().int().min(10_000).max(60 * 60 * 1000).default(60_000),
  detailMax: z.number().int().min(10).max(10_000).default(600),
  detailWindowMs: z.number().int().min(10_000).max(60 * 60 * 1000).default(60_000),
  exportMax: z.number().int().min(1).max(1_000).default(5),
  exportWindowMs: z.number().int().min(60_000).max(24 * 60 * 60 * 1000).default(15 * 60 * 1000),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type AdminOrdersLimits = z.infer<typeof adminOrdersLimitsSchema>;

export const DEFAULT_ADMIN_ORDERS_LIMITS: AdminOrdersLimits = {
  listMax: 60,
  listWindowMs: 60_000,
  detailMax: 600,
  detailWindowMs: 60_000,
  exportMax: 5,
  exportWindowMs: 15 * 60 * 1000,
};

const CACHE_TTL_MS = 30_000;
let cached: AdminOrdersLimits = { ...DEFAULT_ADMIN_ORDERS_LIMITS };
let cachedAt = 0;
let inflight: Promise<AdminOrdersLimits> | null = null;

export async function getAdminOrdersLimits(): Promise<AdminOrdersLimits> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.ADMIN_ORDERS_LIMITS);
    if (!raw) return { ...DEFAULT_ADMIN_ORDERS_LIMITS };
    const parsed = adminOrdersLimitsSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(TAG, "Lagret tuning validerte ikke — bruker default", { issues: parsed.error.flatten() });
      return { ...DEFAULT_ADMIN_ORDERS_LIMITS };
    }
    return parsed.data;
  } catch (err) {
    logger.error(TAG, "Kunne ikke hente tuning — bruker default", { error: String(err) });
    return { ...DEFAULT_ADMIN_ORDERS_LIMITS };
  }
}

// Synkront snapshot for express-rate-limit. Returnerer alltid en verdi
// (cache eller default) og refetcher i bakgrunnen når TTL er utløpt.
export function getAdminOrdersLimitsSync(): AdminOrdersLimits {
  const now = Date.now();
  if (now - cachedAt > CACHE_TTL_MS && !inflight) {
    inflight = getAdminOrdersLimits()
      .then((next) => {
        cached = next;
        cachedAt = Date.now();
        return next;
      })
      .catch(() => cached)
      .finally(() => { inflight = null; });
  }
  return cached;
}

// Eksponert for routes/admin-API som vil sette nye verdier (UI er
// utenfor scope for Task #1861, men endepunktet er greit å ha klart).
export async function updateAdminOrdersLimits(
  patch: Partial<AdminOrdersLimits>,
  updatedBy: string | null = null,
): Promise<AdminOrdersLimits> {
  const current = await getAdminOrdersLimits();
  const next: AdminOrdersLimits = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  const validated = adminOrdersLimitsSchema.parse(next);
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.ADMIN_ORDERS_LIMITS, validated);
  cached = validated;
  cachedAt = Date.now();
  return validated;
}
