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
import { db } from "../db";
import { sql } from "drizzle-orm";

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

// Task #1556 — Aggreger faktisk antall visninger pr (front, segment) siste
// `days` dager, slik at superadmin kan se hvilken terskel som er
// realistisk pr front. Vi grupperer i to nivåer:
//   1. Sum visninger pr (front, segment, page) for perioden.
//   2. p50/p90 over disse page-totalene innenfor (front, segment).
// Tolkning: "En typisk side på denne fronten får så mange visninger
// pr segment de siste 30 dagene". Det er presis det samme tallet som
// terskelen sammenligner mot i `resolveMinViews`-bruken (`views >= minN`).
//
// Pages uten kobling til en front (campaign_id NULL eller ad_campaigns.front_id
// NULL) bucketes under nøkkelen `__none__` slik at de ikke siver inn i en
// tilfeldig front. Frontend velger om de vil vise dem.
export type FrontSegmentStats = {
  p50: number;
  p90: number;
  pages: number;
  totalViews: number;
};
export type FrontViewStats = Record<
  string,
  {
    perSegment: Record<"anonymous" | "returning" | "subscriber", FrontSegmentStats>;
    totalPages: number;
    totalViews: number;
  }
>;
export const FRONT_VIEW_STATS_NONE_KEY = "__none__";

export async function getFrontViewStats(days = 30): Promise<{ days: number; perFront: FrontViewStats }> {
  const safeDays = Math.max(1, Math.min(365, Math.floor(days)));
  type FrontViewStatsRow = {
    front_id: string | null;
    segment: string;
    p50: string | number | null;
    p90: string | number | null;
    pages: string | number;
    total_views: string | number;
  };
  try {
    const result = await db.execute<FrontViewStatsRow>(sql`
      WITH page_totals AS (
        SELECT
          ac.front_id AS front_id,
          d.segment AS segment,
          d.page_id AS page_id,
          SUM(d.views)::bigint AS page_views
        FROM campaign_page_segment_views_daily d
        JOIN campaign_pages cp ON cp.id = d.page_id
        LEFT JOIN ad_campaigns ac ON ac.id = cp.campaign_id
        WHERE d.day >= (CURRENT_DATE - (${safeDays - 1})::int)
        GROUP BY ac.front_id, d.segment, d.page_id
      )
      SELECT
        front_id,
        segment,
        percentile_disc(0.5) WITHIN GROUP (ORDER BY page_views) AS p50,
        percentile_disc(0.9) WITHIN GROUP (ORDER BY page_views) AS p90,
        COUNT(*)::bigint AS pages,
        COALESCE(SUM(page_views), 0)::bigint AS total_views
      FROM page_totals
      GROUP BY front_id, segment
    `);
    // node-postgres returnerer `{ rows, ... }`; enkelte drizzle-versjoner
    // returnerer arrayet direkte. Vi normaliserer uten `any` ved å sjekke
    // shape-en eksplisitt.
    const list: FrontViewStatsRow[] = Array.isArray(result)
      ? (result as FrontViewStatsRow[])
      : ((result as { rows: FrontViewStatsRow[] }).rows ?? []);
    const perFront: FrontViewStats = {};
    const blankSeg = (): Record<"anonymous" | "returning" | "subscriber", FrontSegmentStats> => ({
      anonymous: { p50: 0, p90: 0, pages: 0, totalViews: 0 },
      returning: { p50: 0, p90: 0, pages: 0, totalViews: 0 },
      subscriber: { p50: 0, p90: 0, pages: 0, totalViews: 0 },
    });
    for (const r of list) {
      const key = r.front_id ?? FRONT_VIEW_STATS_NONE_KEY;
      const seg = r.segment;
      if (seg !== "anonymous" && seg !== "returning" && seg !== "subscriber") continue;
      if (!perFront[key]) perFront[key] = { perSegment: blankSeg(), totalPages: 0, totalViews: 0 };
      const pages = Number(r.pages) || 0;
      const total = Number(r.total_views) || 0;
      perFront[key].perSegment[seg] = {
        p50: Number(r.p50) || 0,
        p90: Number(r.p90) || 0,
        pages,
        totalViews: total,
      };
    }
    // Aggreger total pages/views pr front (max pages over segmenter,
    // siden samme side kan ha trafikk i flere segmenter).
    for (const key of Object.keys(perFront)) {
      const segs = perFront[key].perSegment;
      perFront[key].totalPages = Math.max(segs.anonymous.pages, segs.returning.pages, segs.subscriber.pages);
      perFront[key].totalViews = segs.anonymous.totalViews + segs.returning.totalViews + segs.subscriber.totalViews;
    }
    return { days: safeDays, perFront };
  } catch (err) {
    logger.error(TAG, "Front view stats query feilet", { error: String(err) });
    return { days: safeDays, perFront: {} };
  }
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
