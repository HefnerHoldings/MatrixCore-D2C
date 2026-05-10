// Task #2000 (S-4) — CPM-konfig for kostnadsforventning før manuell sync.
// Verdier er NOK pr. 1000 medlemmer pushet til kanalen. Lagres i
// `system_settings.audience_sync_cpm` så drift kan justere uten ny deploy.

import { z } from "zod";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { logger } from "../logger";

const TAG = "AudienceSyncCpm";

export const SUPPORTED_CHANNELS = [
  "meta",
  "google",
  "klaviyo",
  "tiktok",
  "snapchat",
  "pinterest",
] as const;
export type AudienceChannel = (typeof SUPPORTED_CHANNELS)[number];

export const audienceSyncCpmSchema = z.object({
  meta: z.number().min(0).max(10_000).default(45),
  google: z.number().min(0).max(10_000).default(35),
  klaviyo: z.number().min(0).max(10_000).default(0),
  tiktok: z.number().min(0).max(10_000).default(40),
  snapchat: z.number().min(0).max(10_000).default(30),
  pinterest: z.number().min(0).max(10_000).default(25),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type AudienceSyncCpm = z.infer<typeof audienceSyncCpmSchema>;

export const audienceSyncCpmInputSchema = audienceSyncCpmSchema
  .omit({ updatedAt: true, updatedBy: true })
  .partial();
export type AudienceSyncCpmInput = z.infer<typeof audienceSyncCpmInputSchema>;

export const DEFAULT_AUDIENCE_SYNC_CPM: AudienceSyncCpm = {
  meta: 45,
  google: 35,
  klaviyo: 0,
  tiktok: 40,
  snapchat: 30,
  pinterest: 25,
};

export async function getAudienceSyncCpm(): Promise<AudienceSyncCpm> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.AUDIENCE_SYNC_CPM);
    if (!raw) return { ...DEFAULT_AUDIENCE_SYNC_CPM };
    const parsed = audienceSyncCpmSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(TAG, "Lagret CPM validerte ikke — bruker default", { issues: parsed.error.flatten() });
      return { ...DEFAULT_AUDIENCE_SYNC_CPM };
    }
    return parsed.data;
  } catch (err) {
    logger.error(TAG, "Kunne ikke hente CPM — bruker default", { error: String(err) });
    return { ...DEFAULT_AUDIENCE_SYNC_CPM };
  }
}

export async function updateAudienceSyncCpm(
  patch: AudienceSyncCpmInput,
  updatedBy: string | null = null,
): Promise<AudienceSyncCpm> {
  const current = await getAudienceSyncCpm();
  const next: AudienceSyncCpm = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.AUDIENCE_SYNC_CPM, next);
  return next;
}

export function estimateSyncCostNok(channel: AudienceChannel, memberCount: number, cpm: AudienceSyncCpm): number {
  const rate = cpm[channel] ?? 0;
  return Math.round((memberCount / 1000) * rate * 100) / 100;
}
