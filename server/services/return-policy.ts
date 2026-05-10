// Task #2003 (RR-1) — Konfig-foundation for selvbetjent retur. Lagres i
// system_settings under nøkkelen RETURN_POLICY. Default er kjørbar uten
// admin-konfig; admin-UI for redigering kommer i RR-2.

import { z } from "zod";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { logger } from "../logger";

const TAG = "ReturnPolicy";

export const returnPolicySchema = z.object({
  // Norsk angrerettlov: 14 dager fra mottak. Konfigurerbar for fronter
  // som vil tilby utvidet angrefrist som markedsføring.
  withdrawalWindowDays: z.number().int().min(7).max(365).default(14),
  // Reklamasjonsfrist (norsk forbrukerlov: 2 år / 5 år for varige varer).
  // Vi defaulter til 2 år; lengre vinduer kan settes per front.
  warrantyWindowDays: z.number().int().min(30).max(365 * 6).default(730),
  // Bilde obligatorisk for reklamasjon? Default true — uten bilde blir
  // RR-2-saksbehandlingen vesentlig vanskeligere og vi vil pushe kunden
  // til å laste opp før innsending.
  requirePhotoForReklamasjon: z.boolean().default(true),
  // Fraud-flagg: ≥ N returer fra samme identifikator (kunde/email/telefon)
  // de siste 90 dagene markerer saken for manuell review.
  fraudFlagThreshold90d: z.number().int().min(2).max(20).default(3),
  // Maks bilde-størrelse (MB) for opplasting.
  maxPhotoSizeMb: z.number().int().min(1).max(50).default(10),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type ReturnPolicy = z.infer<typeof returnPolicySchema>;

export const returnPolicyInputSchema = returnPolicySchema
  .omit({ updatedAt: true, updatedBy: true })
  .partial();
export type ReturnPolicyInput = z.infer<typeof returnPolicyInputSchema>;

export const DEFAULT_RETURN_POLICY: ReturnPolicy = {
  withdrawalWindowDays: 14,
  warrantyWindowDays: 730,
  requirePhotoForReklamasjon: true,
  fraudFlagThreshold90d: 3,
  maxPhotoSizeMb: 10,
};

export async function getReturnPolicy(): Promise<ReturnPolicy> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.RETURN_POLICY);
    if (!raw) return { ...DEFAULT_RETURN_POLICY };
    const parsed = returnPolicySchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(TAG, "Lagret return_policy validerte ikke — bruker default", {
        issues: parsed.error.flatten(),
      });
      return { ...DEFAULT_RETURN_POLICY };
    }
    return parsed.data;
  } catch (err) {
    logger.error(TAG, "Kunne ikke hente return_policy — bruker default", { error: String(err) });
    return { ...DEFAULT_RETURN_POLICY };
  }
}

export async function updateReturnPolicy(
  patch: ReturnPolicyInput,
  updatedBy: string | null = null,
): Promise<ReturnPolicy> {
  const current = await getReturnPolicy();
  const next: ReturnPolicy = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  const validated = returnPolicySchema.parse(next);
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.RETURN_POLICY, validated);
  return validated;
}
