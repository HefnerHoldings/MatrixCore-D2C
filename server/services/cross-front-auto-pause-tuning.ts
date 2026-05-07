// Task #1536 — Tuning av auto-pause-prompten i CrossFrontSyncIndicator.
//
// Klienten leser disse verdiene ved oppstart og bruker dem i stedet for
// hardkodede konstanter (SAVE_BURST_THRESHOLD, SAVE_BURST_WINDOW_MS,
// AUTO_PAUSE_EXPIRY_MS) i `client/src/components/admin/CrossFrontPublishDialog.tsx`.
// Verdiene kan justeres fra Innsikt → Cross-front auto-pause uten ny deploy.

import { z } from "zod";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { logger } from "../logger";

const TAG = "CrossFrontAutoPauseTuning";

export const crossFrontAutoPauseTuningSchema = z.object({
  saveBurstThreshold: z.number().int().min(2).max(50).default(3),
  saveBurstWindowMs: z.number().int().min(15_000).max(30 * 60 * 1000).default(2 * 60 * 1000),
  autoPauseExpiryMs: z.number().int().min(60_000).max(2 * 60 * 60 * 1000).default(10 * 60 * 1000),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type CrossFrontAutoPauseTuning = z.infer<typeof crossFrontAutoPauseTuningSchema>;

export const crossFrontAutoPauseTuningInputSchema = z.object({
  saveBurstThreshold: z.number().int().min(2).max(50).optional(),
  saveBurstWindowMs: z.number().int().min(15_000).max(30 * 60 * 1000).optional(),
  autoPauseExpiryMs: z.number().int().min(60_000).max(2 * 60 * 60 * 1000).optional(),
});
export type CrossFrontAutoPauseTuningInput = z.infer<typeof crossFrontAutoPauseTuningInputSchema>;

export const DEFAULT_CROSS_FRONT_AUTO_PAUSE_TUNING: CrossFrontAutoPauseTuning = {
  saveBurstThreshold: 3,
  saveBurstWindowMs: 2 * 60 * 1000,
  autoPauseExpiryMs: 10 * 60 * 1000,
};

export async function getCrossFrontAutoPauseTuning(): Promise<CrossFrontAutoPauseTuning> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.CROSS_FRONT_AUTO_PAUSE_TUNING);
    if (!raw) return { ...DEFAULT_CROSS_FRONT_AUTO_PAUSE_TUNING };
    const parsed = crossFrontAutoPauseTuningSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(TAG, "Lagret tuning validerte ikke — bruker default", { issues: parsed.error.flatten() });
      return { ...DEFAULT_CROSS_FRONT_AUTO_PAUSE_TUNING };
    }
    return parsed.data;
  } catch (err) {
    logger.error(TAG, "Kunne ikke hente tuning — bruker default", { error: String(err) });
    return { ...DEFAULT_CROSS_FRONT_AUTO_PAUSE_TUNING };
  }
}

export async function updateCrossFrontAutoPauseTuning(
  patch: CrossFrontAutoPauseTuningInput,
  updatedBy: string | null = null,
): Promise<CrossFrontAutoPauseTuning> {
  const current = await getCrossFrontAutoPauseTuning();
  const next: CrossFrontAutoPauseTuning = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.CROSS_FRONT_AUTO_PAUSE_TUNING, next);
  return next;
}
