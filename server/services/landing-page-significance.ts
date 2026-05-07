// Task #1547 — Justerbar terskel for "for lite data" i signifikans-
// beregningen som vises i Pågående utkast/Segment-rapport i
// LandingsBygger. Tidligere var verdien hardkodet
// (`MIN_VIEWS_FOR_SIGNIFICANCE = 100`). Den hardkodede verdien gir
// rar opplevelse for sider/fronter med svært lav trafikk (alt blir
// "for lite data") og kan være altfor lavt for store kampanjer der
// vi vil kreve mer bevis før vi rapporterer signifikans.
//
// Konfigen lagres i system_settings under nøkkelen
// SYSTEM_SETTING_KEYS.LANDING_PAGE_SIGNIFICANCE som JSONB med:
//   {
//     globalMinViews: number,
//     perFront: { [frontId]: number },
//     updatedAt?: ISO,
//     updatedBy?: string | null
//   }
//
// `resolveMinViews(frontId)` slår opp per-front-overstyringen først
// og faller tilbake til globalMinViews hvis ingen finnes.

import { z } from "zod";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { logger } from "../logger";

const TAG = "LandingPageSignificance";

export const LANDING_PAGE_SIGNIFICANCE_MIN = 10;
export const LANDING_PAGE_SIGNIFICANCE_MAX = 100_000;
export const LANDING_PAGE_SIGNIFICANCE_DEFAULT = 100;

const minViewsField = z
  .number()
  .int()
  .min(LANDING_PAGE_SIGNIFICANCE_MIN)
  .max(LANDING_PAGE_SIGNIFICANCE_MAX);

export const landingPageSignificanceSchema = z.object({
  globalMinViews: minViewsField.default(LANDING_PAGE_SIGNIFICANCE_DEFAULT),
  perFront: z.record(z.string(), minViewsField).default({}),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type LandingPageSignificance = z.infer<typeof landingPageSignificanceSchema>;

export const landingPageSignificanceInputSchema = z.object({
  globalMinViews: minViewsField.optional(),
  // Sett en per-front-verdi: { frontId, minViews }. Bruk `clearFrontId`
  // for å fjerne overstyringen og falle tilbake til globalMinViews.
  setFront: z.object({
    frontId: z.string().min(1),
    minViews: minViewsField,
  }).optional(),
  clearFrontId: z.string().min(1).optional(),
});
export type LandingPageSignificanceInput = z.infer<typeof landingPageSignificanceInputSchema>;

export const DEFAULT_LANDING_PAGE_SIGNIFICANCE: LandingPageSignificance = {
  globalMinViews: LANDING_PAGE_SIGNIFICANCE_DEFAULT,
  perFront: {},
};

export async function getLandingPageSignificance(): Promise<LandingPageSignificance> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.LANDING_PAGE_SIGNIFICANCE);
    if (!raw) return { ...DEFAULT_LANDING_PAGE_SIGNIFICANCE };
    const parsed = landingPageSignificanceSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(TAG, "Lagret signifikans-konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
      return { ...DEFAULT_LANDING_PAGE_SIGNIFICANCE };
    }
    return parsed.data;
  } catch (err) {
    logger.error(TAG, "Kunne ikke hente signifikans-konfig — bruker default", { error: String(err) });
    return { ...DEFAULT_LANDING_PAGE_SIGNIFICANCE };
  }
}

export function resolveMinViews(
  cfg: LandingPageSignificance,
  frontId: string | null | undefined,
): number {
  if (frontId && Object.prototype.hasOwnProperty.call(cfg.perFront, frontId)) {
    return cfg.perFront[frontId];
  }
  return cfg.globalMinViews;
}

export async function updateLandingPageSignificance(
  patch: LandingPageSignificanceInput,
  updatedBy: string | null = null,
): Promise<LandingPageSignificance> {
  const current = await getLandingPageSignificance();
  const nextPerFront = { ...current.perFront };
  if (patch.setFront) {
    nextPerFront[patch.setFront.frontId] = patch.setFront.minViews;
  }
  if (patch.clearFrontId) {
    delete nextPerFront[patch.clearFrontId];
  }
  const next: LandingPageSignificance = {
    globalMinViews: patch.globalMinViews ?? current.globalMinViews,
    perFront: nextPerFront,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.LANDING_PAGE_SIGNIFICANCE, next);
  return next;
}
