// Task #2010 — Admin-konfig for auto-rerute-jobben
// (`server/scheduler/reroute-stale-warehouse-assignments.ts`).
//
// Speiler mønsteret fra `cross-front-auto-pause-tuning.ts` /
// `tracking-auto-poll`-konfig: vi leser `system_settings.warehouse_reroute_settings`
// validert med Zod, faller tilbake til defaults hvis nøkkelen mangler,
// og persisterer siste-pass-telleverk i samme JSONB-blob slik at admin
// kan se "rerouted/alerted/failed" uten en separat tabell.

import { z } from "zod";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { logger } from "../logger";

const TAG = "WarehouseRerouteSettings";

export const warehouseRerouteResultSchema = z.object({
  evaluated: z.number().int().nonnegative().default(0),
  rerouted: z.number().int().nonnegative().default(0),
  unchanged: z.number().int().nonnegative().default(0),
  alerted: z.number().int().nonnegative().default(0),
  failed: z.number().int().nonnegative().default(0),
});
export type WarehouseRerouteResult = z.infer<typeof warehouseRerouteResultSchema>;

export const warehouseRerouteSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  // Maks antall ordrer scheduler-passet vurderer pr. kjøring. Default er
  // den historiske verdien (200) — admin kan heve under sesong-spike
  // eller senke hvis carrier-API-ene presses.
  batchSize: z.number().int().min(10).max(5_000).default(200),
  // Per-front on/off. Mangler en frontId i mappet ⇒ jobben er aktiv for
  // den fronten (default = på). Sett til `false` for å gjøre passet til
  // en no-op for ordrer fra den fronten (Black Week / manuell drift).
  perFrontEnabled: z.record(z.string(), z.boolean()).default({}),
  // Siste-pass-telleverk vises i admin slik at drift kan se hva forrige
  // tikk gjorde uten å grave i logger.
  lastRunAt: z.string().nullable().default(null),
  lastTriggerSource: z.enum(["scheduler", "manual"]).nullable().default(null),
  lastResult: warehouseRerouteResultSchema.nullable().default(null),
  lastError: z.string().nullable().default(null),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type WarehouseRerouteSettings = z.infer<typeof warehouseRerouteSettingsSchema>;

export const warehouseRerouteSettingsInputSchema = z.object({
  enabled: z.boolean().optional(),
  batchSize: z.number().int().min(10).max(5_000).optional(),
  perFrontEnabled: z.record(z.string(), z.boolean()).optional(),
});
export type WarehouseRerouteSettingsInput = z.infer<typeof warehouseRerouteSettingsInputSchema>;

export const DEFAULT_WAREHOUSE_REROUTE_SETTINGS: WarehouseRerouteSettings = {
  enabled: true,
  batchSize: 200,
  perFrontEnabled: {},
  lastRunAt: null,
  lastTriggerSource: null,
  lastResult: null,
  lastError: null,
};

export async function getWarehouseRerouteSettings(): Promise<WarehouseRerouteSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.WAREHOUSE_REROUTE_SETTINGS);
    if (!raw) return { ...DEFAULT_WAREHOUSE_REROUTE_SETTINGS };
    const parsed = warehouseRerouteSettingsSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
      return { ...DEFAULT_WAREHOUSE_REROUTE_SETTINGS };
    }
    return parsed.data;
  } catch (err) {
    logger.error(TAG, "Kunne ikke hente konfig — bruker default", { error: String(err) });
    return { ...DEFAULT_WAREHOUSE_REROUTE_SETTINGS };
  }
}

export async function updateWarehouseRerouteSettings(
  patch: WarehouseRerouteSettingsInput,
  updatedBy: string | null = null,
): Promise<WarehouseRerouteSettings> {
  const current = await getWarehouseRerouteSettings();
  const next: WarehouseRerouteSettings = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  const validated = warehouseRerouteSettingsSchema.parse(next);
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.WAREHOUSE_REROUTE_SETTINGS, validated);
  return validated;
}

export async function recordWarehouseRerouteRun(
  result: WarehouseRerouteResult,
  triggerSource: "scheduler" | "manual",
  error: string | null = null,
): Promise<void> {
  try {
    const current = await getWarehouseRerouteSettings();
    const next: WarehouseRerouteSettings = {
      ...current,
      lastRunAt: new Date().toISOString(),
      lastTriggerSource: triggerSource,
      lastResult: result,
      lastError: error,
    };
    await storage.setSystemSetting(SYSTEM_SETTING_KEYS.WAREHOUSE_REROUTE_SETTINGS, next);
  } catch (err) {
    logger.warn(TAG, "Kunne ikke persistere run-status", { error: String(err) });
  }
}

export function isFrontEnabled(settings: WarehouseRerouteSettings, frontId: string | null): boolean {
  if (!frontId) return true;
  const entry = settings.perFrontEnabled[frontId];
  if (entry === false) return false;
  return true;
}
