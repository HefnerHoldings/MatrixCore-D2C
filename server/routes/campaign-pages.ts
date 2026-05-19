import type { Express, Request, Response } from "express";
import { requireAdmin, currentSessionFrontId } from "../auth";
import { db } from "../db";
import { eq, desc, and, inArray, gte, sql, type SQL } from "drizzle-orm";
import { campaignPages, campaignPageSegmentViewsDaily, insertCampaignPageSchema, subscriptions as subscriptionsTable, users } from "@shared/schema";
import {
  getLandingPageSignificance,
  resolveMinViews,
  updateLandingPageSignificance,
  landingPageSignificanceInputSchema,
  getFrontViewStats,
} from "../services/landing-page-significance";
import {
  getLpDailyRetentionSettings,
  updateLpDailyRetentionSettings,
  getLpDailyPruneLastRun,
  getLpDailyPruneLastSuccessAt,
  LP_DAILY_PRUNE_STALE_THRESHOLD_MS,
  processLpDailyPrune,
  lpDailyRetentionInputSchema,
} from "../scheduler/lp-daily-prune";
import {
  getStorefrontProductEventsRetentionSettings,
  updateStorefrontProductEventsRetentionSettings,
  getStorefrontProductEventsPruneLastRun,
  getStorefrontProductEventsPruneLastSuccessAt,
  STOREFRONT_PRODUCT_EVENTS_PRUNE_STALE_THRESHOLD_MS,
  processStorefrontProductEventsPrune,
  storefrontProductEventsRetentionInputSchema,
} from "../scheduler/storefront-product-events-prune";
import {
  getAiSuggestionLatencyRetentionSettings,
  updateAiSuggestionLatencyRetentionSettings,
  getAiSuggestionLatencyPruneLastRun,
  getAiSuggestionLatencyPruneLastSuccessAt,
  AI_SUGGESTION_LATENCY_PRUNE_STALE_THRESHOLD_MS,
  processAiSuggestionLatencyPrune,
  aiSuggestionLatencyRetentionInputSchema,
} from "../scheduler/ai-suggestion-latency-prune";
import {
  getVideoReviewUploadsCleanupLastRun,
  getVideoReviewUploadsCleanupLastSuccessAt,
  getVideoReviewUploadsCleanupTrend,
  detectVideoReviewUploadsCleanupAnomalies,
  VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
  VIDEO_REVIEW_UPLOADS_CLEANUP_DEFAULT_AGE_HOURS,
  VIDEO_REVIEW_UPLOADS_CLEANUP_TREND_DAYS,
  VIDEO_REVIEW_UPLOADS_CLEANUP_ANOMALY_MULTIPLIER,
  VIDEO_REVIEW_UPLOADS_CLEANUP_ANOMALY_MIN_LATEST,
  processVideoReviewUploadsCleanup,
} from "../scheduler/video-review-uploads-cleanup";
import {
  getStudioLegacyVideosCleanupLastRun,
  getStudioLegacyVideosCleanupLastSuccessAt,
  STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
  STUDIO_LEGACY_VIDEOS_CLEANUP_DEFAULT_AGE_HOURS,
  processStudioLegacyVideosCleanup,
} from "../scheduler/studio-legacy-videos-cleanup";
import {
  getUploadImageOrphansCleanupLastRun,
  getUploadImageOrphansCleanupLastSuccessAt,
  getUploadImageOrphansCleanupTrend,
  detectUploadImageOrphansCleanupAnomalies,
  processUploadImageOrphansCleanup,
  UPLOAD_IMAGE_ORPHANS_CLEANUP_DEFAULT_AGE_HOURS,
  UPLOAD_IMAGE_ORPHANS_CLEANUP_STALE_THRESHOLD_MS,
  UPLOAD_IMAGE_ORPHANS_CLEANUP_TREND_DAYS,
  UPLOAD_IMAGE_ORPHANS_CLEANUP_ANOMALY_MULTIPLIER,
  UPLOAD_IMAGE_ORPHANS_CLEANUP_ANOMALY_MIN_LATEST,
} from "../scheduler/upload-image-orphans-cleanup";
import { logAudit } from "../audit";
import { segmentKey as segmentKeySchema, type SegmentKey } from "@shared/contracts/storefront-v1";
import type { CampaignPageSection } from "@shared/schema";
import { z } from "zod";
import {
  generateCampaignPageContent,
  evaluateMessageMatch,
  generateUtmParams,
  getTemplateSpecs,
  type PageGenerationInput,
} from "../engines/campaign-page-engine";
import { markSlotConfigured } from "../services/design-progress-scanner";
import { getDefaultFront } from "../storage/fronts";
import { logger } from "../logger";

// Task #774 — Marker landings-side som "configured" på riktig front
// når den publiseres fra LandingsBygger. Tabellen `campaign_pages` har
// ingen front_id-kolonne, så vi binder til admins session-front (front-
// scoped admin) eller fallback til default-fronten (superadmin).
async function resolvePublishFrontId(req: Request): Promise<string | null> {
  const sessionFrontId = currentSessionFrontId(req);
  if (sessionFrontId) return sessionFrontId;
  const def = await getDefaultFront();
  return def?.id ?? null;
}

async function markLandingPagePublished(req: Request, slug: string): Promise<void> {
  try {
    const frontId = await resolvePublishFrontId(req);
    if (!frontId) return;
    const actor = req.session?.userId ?? null;
    // Hele landings-siden er én "slot" på `landing:<slug>`-flaten —
    // sub-blokker dukker opp via batch-skann av frontens HTML.
    await markSlotConfigured({
      frontId,
      surface: `landing:${slug}`,
      slotId: "page",
      updatedBy: actor,
    });
  } catch (e) {
    logger.warn("CampaignPages", "markSlotConfigured failed", { err: String(e), slug });
  }
}

// Task #1511 — Storefront-rendrede landingssider må velge segment-variant
// per request. `CampaignPageSection.contentBySegment` skrives fra
// LandingsBygger, men `/api/lp/:slug` returnerte tidligere hele page-raden
// uten å plukke variant. Vi følger samme mønster som `/segment-hero`:
//   1. Aktiv kunde-sesjon med aktivt abonnement → "subscriber".
//   2. Kunde-sesjon uten aktivt abonnement       → "returning".
//   3. Eksplisitt `?segment=…` (admin-preview).
//   4. `mc_segment`-cookie fra forrige besøk    → "returning"/"subscriber".
//   5. Default                                   → "anonymous".
async function resolveRequestSegment(req: Request): Promise<SegmentKey> {
  const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId;
  if (customerId) {
    try {
      const activeSub = await db
        .select({ id: subscriptionsTable.id })
        .from(subscriptionsTable)
        .where(and(
          eq(subscriptionsTable.customerId, customerId),
          inArray(subscriptionsTable.status, ["active", "trialing"]),
        ))
        .limit(1);
      return activeSub.length > 0 ? "subscriber" : "returning";
    } catch (err) {
      logger.warn("CampaignPages", "subscription-oppslag for segment feilet", { err: String(err) });
    }
  }
  const querySeg = typeof req.query.segment === "string" ? req.query.segment : null;
  const cookieHeader = req.headers.cookie ?? "";
  const cookieRaw = /(?:^|;\s*)mc_segment=([^;]+)/.exec(cookieHeader)?.[1] ?? null;
  // Bruker-kontrollert cookie kan være ugyldig URI-encoded; vi vil ikke
  // 500'e LP-ruten på sånn input — fall tilbake til rå verdi og la
  // segmentKeySchema avvise den.
  let cookieSeg: string | null = cookieRaw;
  if (cookieRaw) {
    try { cookieSeg = decodeURIComponent(cookieRaw); } catch { cookieSeg = cookieRaw; }
  }
  const candidate = querySeg || cookieSeg;
  if (candidate) {
    const validated = segmentKeySchema.safeParse(candidate);
    if (validated.success) return validated.data;
  }
  return "anonymous";
}

// Task #1519 — Sett `mc_segment`-cookien fra `/api/lp/:slug` slik at
// fronten husker hvilken variant en besøkende fikk. Cookien leses av
// både storefront-fronten (`useSegment`/`useSegmentHero` via
// document.cookie) og av server-resolvere som denne ruten — derfor
// httpOnly=false. Attributtene speiler resten av storefront-flyten:
// Path=/, SameSite=Lax, Secure i prod. 30 dagers TTL gir tilstrekkelig
// minne på tvers av besøk uten å bli "klistret" for evig.
const SEGMENT_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
function persistSegmentCookie(res: Response, segment: SegmentKey): void {
  const isProduction = process.env.NODE_ENV === "production";
  const parts = [
    `mc_segment=${encodeURIComponent(segment)}`,
    "Path=/",
    `Max-Age=${SEGMENT_COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
  ];
  if (isProduction) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

// Anvend segment-variant per `sections[*]`. Variantene lagres som partielle
// overstyringer (kun ikke-tomme felter), så vi merger over `content` og
// faller tilbake til base for manglende felter — samme semantikk som
// SegmentHero. `contentBySegment` strippes fra responsen så fronten ikke
// trenger å gjenta valget. Vi inkluderer `_resolvedSegment` for å
// tydeliggjøre hvilken variant som ble valgt (nyttig for logging/preview).
export function applySegmentToPage<T extends { sections?: CampaignPageSection[] | null }>(
  page: T,
  segment: SegmentKey,
): T & { _resolvedSegment: SegmentKey } {
  const sections = (page.sections ?? []).map((sec) => {
    const variant = segment === "anonymous" ? null : sec.contentBySegment?.[segment] ?? null;
    const baseContent = (sec.content ?? {}) as Record<string, unknown>;
    const merged = variant && typeof variant === "object"
      ? { ...baseContent, ...(variant as Record<string, unknown>) }
      : baseContent;
    const { contentBySegment: _drop, ...rest } = sec;
    return { ...rest, content: merged } as CampaignPageSection;
  });
  return { ...page, sections, _resolvedSegment: segment };
}

export function registerCampaignPageRoutes(app: Express) {
  app.get("/api/campaign-pages", requireAdmin, async (_req, res) => {
    try {
      const pages = await db.select().from(campaignPages).orderBy(desc(campaignPages.createdAt)).limit(100);
      res.json(pages);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch campaign pages" });
    }
  });

  // Task #2083 — Sider-oversikten i admin trenger en ekte liste med
  // 7-dagers visninger/konvertering aggregert pr side. Vi leser
  // `campaign_pages` (master-listen) og venstre-joiner mot
  // `campaign_page_segment_views_daily` for siste 7 dager (alle segmenter
  // summeres). Sider uten daglig aktivitet i vinduet returneres med
  // `views7d=0`. Templates leses fra eksisterende
  // `/api/campaign-pages/templates`-endepunkt; A/B-eksperimenter fra
  // `/api/admin/experiments`. Front-scoped admin får alle pages — det
  // finnes ingen front_id-kolonne på `campaign_pages` (jf.
  // `resolvePublishFrontId` over).
  app.get("/api/admin/pages", requireAdmin, async (_req, res) => {
    try {
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const start = new Date(today);
      start.setUTCDate(today.getUTCDate() - 6);
      const startIso = start.toISOString().slice(0, 10);

      const pages = await db
        .select({
          id: campaignPages.id,
          campaignId: campaignPages.campaignId,
          title: campaignPages.title,
          slug: campaignPages.slug,
          pageType: campaignPages.pageType,
          status: campaignPages.status,
          views: campaignPages.views,
          conversions: campaignPages.conversions,
          abVariantOf: campaignPages.abVariantOf,
          abVariantLabel: campaignPages.abVariantLabel,
          updatedAt: campaignPages.updatedAt,
          createdAt: campaignPages.createdAt,
          publishedAt: campaignPages.publishedAt,
        })
        .from(campaignPages)
        .orderBy(desc(campaignPages.updatedAt))
        .limit(500);

      // Task #2091 — Hent dag-for-dag-array (lengde 7) pr side slik at
      // Sider-tabellen kan rendre en mini-sparkline ved siden av totalen.
      // Vi summerer over alle segmenter pr (pageId, day) i samme spørring
      // som totalene, og bygger så en dense 7-dagers serie pr side i
      // applikasjonen (sider uten aktivitet får [0,0,0,0,0,0,0]).
      const daily = await db
        .select({
          pageId: campaignPageSegmentViewsDaily.pageId,
          day: campaignPageSegmentViewsDaily.day,
          views: sql<number>`COALESCE(SUM(${campaignPageSegmentViewsDaily.views}), 0)`,
          conversions: sql<number>`COALESCE(SUM(${campaignPageSegmentViewsDaily.conversions}), 0)`,
        })
        .from(campaignPageSegmentViewsDaily)
        .where(gte(campaignPageSegmentViewsDaily.day, startIso))
        .groupBy(campaignPageSegmentViewsDaily.pageId, campaignPageSegmentViewsDaily.day);

      const days: string[] = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(start);
        d.setUTCDate(start.getUTCDate() + i);
        days.push(d.toISOString().slice(0, 10));
      }

      const byId = new Map<
        string,
        { views7d: number; conversions7d: number; viewsByDay: Map<string, number> }
      >();
      for (const row of daily) {
        const dayStr = typeof row.day === "string"
          ? row.day
          : new Date(row.day as unknown as string).toISOString().slice(0, 10);
        const v = Number(row.views ?? 0);
        const c = Number(row.conversions ?? 0);
        const entry = byId.get(row.pageId) ?? {
          views7d: 0,
          conversions7d: 0,
          viewsByDay: new Map<string, number>(),
        };
        entry.views7d += v;
        entry.conversions7d += c;
        entry.viewsByDay.set(dayStr, (entry.viewsByDay.get(dayStr) ?? 0) + v);
        byId.set(row.pageId, entry);
      }

      const rows = pages.map((p) => {
        const seven = byId.get(p.id);
        const views7d = seven?.views7d ?? 0;
        const conversions7d = seven?.conversions7d ?? 0;
        const cvr = views7d > 0 ? conversions7d / views7d : null;
        const viewsTrend7d = days.map((d) => seven?.viewsByDay.get(d) ?? 0);
        return {
          id: p.id,
          campaignId: p.campaignId,
          title: p.title,
          slug: p.slug,
          pageType: p.pageType,
          status: p.status,
          lifetimeViews: Number(p.views ?? 0),
          lifetimeConversions: Number(p.conversions ?? 0),
          views7d,
          conversions7d,
          conversionRate7d: cvr,
          viewsTrend7d,
          abVariantOf: p.abVariantOf,
          abVariantLabel: p.abVariantLabel,
          updatedAt: p.updatedAt?.toISOString() ?? null,
          createdAt: p.createdAt?.toISOString() ?? null,
          publishedAt: p.publishedAt?.toISOString() ?? null,
        };
      });

      const counts = {
        all: rows.length,
        conversion_lp: rows.filter((r) => r.pageType === "conversion_lp").length,
        native_advertorial: rows.filter((r) => r.pageType === "native_advertorial").length,
        editorial_review: rows.filter((r) => r.pageType === "editorial_review").length,
        ab_variants: rows.filter((r) => r.abVariantOf !== null).length,
        drafts: rows.filter((r) => r.status === "draft").length,
        published: rows.filter((r) => r.status === "published").length,
      };

      res.json({ rows, counts });
    } catch (e) {
      logger.error("CampaignPages", "Failed to build admin pages list", { error: String(e) });
      res.status(500).json({ error: "Failed to fetch admin pages" });
    }
  });

  // Task #1546 — Bulk CSV-eksport av CVR pr segment for alle landingssider.
  // Marketing/analyse trenger å kunne dumpe hele tabellen til Excel/Sheets
  // for ad-hoc-analyse uten å være begrenset til topp-12 i UI-en. Vi
  // bygger CSV-en server-side direkte fra `viewsBySegment` /
  // `conversionsBySegment` på `campaign_pages` (én SELECT, ingen N+1 mot
  // segment-report-endepunktet). Norsk Excel forventer `;` som
  // kolonneskille og UTF-8 BOM for å tolke æøå riktig — derfor bruker vi
  // begge deler her. Tomme segmenter (0 visn.) rendres som tom celle for
  // å speile "—"-konvensjonen i UI-tabellen, ikke som "0".
  // Registreres FØR `/api/campaign-pages/:id` slik at ".csv"-stien ikke
  // matcher som side-id.
  app.get("/api/campaign-pages/segment-report.csv", requireAdmin, async (req, res) => {
    try {
      // Task #1549 — Filtrér eksporten på status (kommaseparert) og
      // `updatedSince=YYYY-MM-DD`. Marketing/analyse vil ofte ha "bare
      // live + siste 90 dager" eller "bare arkiverte" uten å rense i
      // Excel. Vi tolker ukjente statuser ved å bare bruke gjenkjente
      // verdier; helt tom liste = ingen filter (eksporter alt).
      const allowedStatuses = new Set(["draft", "published", "archived"]);
      const rawStatus = typeof req.query.status === "string" ? req.query.status : "";
      const statusFilter = rawStatus
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter((s) => allowedStatuses.has(s));

      const rawUpdatedSince = typeof req.query.updatedSince === "string" ? req.query.updatedSince.trim() : "";
      let updatedSinceDate: Date | null = null;
      if (rawUpdatedSince) {
        // Aksepter `YYYY-MM-DD` (tolkes som UTC midnatt) — alt annet
        // ignoreres for å unngå overraskelser fra fritekst.
        if (/^\d{4}-\d{2}-\d{2}$/.test(rawUpdatedSince)) {
          const parsed = new Date(`${rawUpdatedSince}T00:00:00.000Z`);
          if (!Number.isNaN(parsed.getTime())) {
            updatedSinceDate = parsed;
          }
        }
      }

      const conditions: SQL[] = [];
      if (statusFilter.length > 0) {
        conditions.push(inArray(campaignPages.status, statusFilter));
      }
      if (updatedSinceDate) {
        conditions.push(gte(campaignPages.updatedAt, updatedSinceDate));
      }

      const baseQuery = db
        .select({
          id: campaignPages.id,
          slug: campaignPages.slug,
          title: campaignPages.title,
          status: campaignPages.status,
          views: campaignPages.views,
          conversions: campaignPages.conversions,
          viewsBySegment: campaignPages.viewsBySegment,
          conversionsBySegment: campaignPages.conversionsBySegment,
          conversionsBySegmentAttribution: campaignPages.conversionsBySegmentAttribution,
          directConversions: campaignPages.directConversions,
          indirectConversions: campaignPages.indirectConversions,
          updatedAt: campaignPages.updatedAt,
        })
        .from(campaignPages);

      const rows = await (conditions.length > 0
        ? baseQuery.where(and(...conditions)).orderBy(desc(campaignPages.updatedAt))
        : baseQuery.orderBy(desc(campaignPages.updatedAt)));

      const segments: SegmentKey[] = ["anonymous", "returning", "subscriber"];
      const segLabel: Record<SegmentKey, string> = {
        anonymous: "Anonyme",
        returning: "Returnerende",
        subscriber: "Abonnenter",
      };

      const headers = [
        "Tittel",
        "Slug",
        "Status",
        "Visninger totalt",
        "Konverteringer totalt",
        "Direkte konv.",
        "Indirekte konv.",
        "Sist endret",
      ];
      for (const s of segments) {
        headers.push(`Visn ${segLabel[s]}`);
        headers.push(`Konv ${segLabel[s]}`);
        headers.push(`Direkte konv ${segLabel[s]}`);
        headers.push(`Indirekte konv ${segLabel[s]}`);
        headers.push(`CVR ${segLabel[s]} (%)`);
      }

      // CSV-escaping: dobbel-kvote felter som inneholder skilletegn,
      // anførselstegn eller linjeskift; doble anførselstegn dobles opp.
      function csvCell(v: unknown): string {
        if (v === null || v === undefined) return "";
        const s = String(v);
        if (s === "") return "";
        if (/[";\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
      }

      const lines: string[] = [];
      lines.push(headers.map(csvCell).join(";"));

      for (const r of rows) {
        const v = (r.viewsBySegment ?? {}) as Record<string, number | null | undefined>;
        const c = (r.conversionsBySegment ?? {}) as Record<string, number | null | undefined>;
        const a = (r.conversionsBySegmentAttribution ?? {}) as Record<
          string,
          { direct?: number | null; indirect?: number | null } | null | undefined
        >;
        const cells: (string | number)[] = [
          r.title ?? "",
          r.slug ?? "",
          r.status ?? "",
          r.views ?? 0,
          r.conversions ?? 0,
          r.directConversions ?? 0,
          r.indirectConversions ?? 0,
          r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt ?? ""),
        ];
        for (const s of segments) {
          const sv = Number(v[s]) || 0;
          const sc = Number(c[s]) || 0;
          if (sv === 0) {
            // Tomme segmenter -> tomme celler (speiler "—" i UI).
            cells.push("", "", "", "", "");
          } else {
            const segAttr = a[s] ?? null;
            const direct = Number(segAttr?.direct) || 0;
            const indirect = Number(segAttr?.indirect) || 0;
            const cvrPct = (sc / sv) * 100;
            cells.push(sv, sc, direct, indirect, cvrPct.toFixed(1).replace(".", ","));
          }
        }
        lines.push(cells.map(csvCell).join(";"));
      }

      const csv = "\uFEFF" + lines.join("\r\n") + "\r\n";
      const stamp = new Date().toISOString().slice(0, 10);
      // Task #1549 — Filnavnet reflekterer valgt omfang slik at admin
      // ser hva som faktisk ble eksportert (f.eks. "live" vs "alle").
      const scopeParts: string[] = [];
      if (statusFilter.length > 0) {
        scopeParts.push(statusFilter.slice().sort().join("-"));
      } else {
        scopeParts.push("alle");
      }
      if (updatedSinceDate) {
        scopeParts.push(`fra-${rawUpdatedSince}`);
      }
      const scopeSuffix = scopeParts.join("_");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="landingssider-cvr-pr-segment-${scopeSuffix}-${stamp}.csv"`,
      );
      res.send(csv);
    } catch (e) {
      logger.error("CampaignPages", "Failed to build segment-report CSV", { err: String(e) });
      res.status(500).json({ error: "Failed to build segment-report CSV" });
    }
  });

  // Task #1550 — Daglig views-trend pr (side × segment) som egen CSV.
  // Den eksisterende `segment-report.csv` aggregerer kun totaler pr
  // segment, mens segment-rapport-endepunktet allerede leverer en
  // 30-dagers tidsserie pr segment (`trend.bySegment`). Analyseteamet
  // bygger sparkline / uke-aggregater i Sheets manuelt i dag — vi
  // eksponerer derfor en egen CSV med én rad pr (side × segment × dag)
  // siste 30 dager. Vi leser direkte fra `campaign_page_segment_views_daily`
  // i én SELECT (ingen N+1) og JOIN-er mot `campaign_pages` for tittel/slug.
  // Eksporten er DENSE: vi emitterer én rad pr (side × segment × dag) i
  // hele 30-dagers vinduet, med `views=0` for dager uten trafikk. Dette
  // matcher row-granularity-kontrakten i tasken og lar Sheets-formler
  // (sparkline, ukessummer) jobbe direkte uten å fylle inn null-rader.
  // ALLE sider fra `campaign_pages` inkluderes — også de uten registrert
  // aktivitet i vinduet — slik at det er trygt å pivotere/joine mot
  // master-listen i Sheets.
  // Registreres FØR `/api/campaign-pages/:id` slik at ".csv"-stien ikke
  // matcher som side-id.
  app.get("/api/campaign-pages/segment-trend.csv", requireAdmin, async (_req, res) => {
    try {
      const TREND_DAYS = 30;
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const startDate = new Date(today);
      startDate.setUTCDate(today.getUTCDate() - (TREND_DAYS - 1));
      const startIso = startDate.toISOString().slice(0, 10);

      // Hent ALLE landingssider — også de uten daglig aktivitet i
      // vinduet — slik at eksporten gir én rad pr (side × segment × dag)
      // for HELE master-listen (gjør det trygt å pivot/joine i Sheets).
      const allPages = await db
        .select({
          id: campaignPages.id,
          slug: campaignPages.slug,
          title: campaignPages.title,
          status: campaignPages.status,
        })
        .from(campaignPages)
        .orderBy(campaignPages.title);

      const dailyRows = await db
        .select({
          pageId: campaignPageSegmentViewsDaily.pageId,
          segment: campaignPageSegmentViewsDaily.segment,
          day: campaignPageSegmentViewsDaily.day,
          views: campaignPageSegmentViewsDaily.views,
          conversions: campaignPageSegmentViewsDaily.conversions,
        })
        .from(campaignPageSegmentViewsDaily)
        .where(gte(campaignPageSegmentViewsDaily.day, startIso));

      const segLabel: Record<string, string> = {
        anonymous: "Anonyme",
        returning: "Returnerende",
        subscriber: "Abonnenter",
      };

      function csvCell(v: unknown): string {
        if (v === null || v === undefined) return "";
        const s = String(v);
        if (s === "") return "";
        if (/[";\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
      }

      const headers = [
        "Tittel",
        "Slug",
        "Status",
        "Segment",
        "Segment-etikett",
        "Dag",
        "Visninger",
        // Task #1540 — Daglige konverteringer pr (side × segment) slik at
        // analyseteamet kan bygge CVR-trend i Sheets uten å pivotere
        // mot et separat endepunkt.
        "Konverteringer",
      ];
      const lines: string[] = [];
      lines.push(headers.map(csvCell).join(";"));

      // Bygg dense dag-rekke for vinduet [startDate, today].
      const days: string[] = [];
      for (let i = 0; i < TREND_DAYS; i++) {
        const d = new Date(startDate);
        d.setUTCDate(startDate.getUTCDate() + i);
        days.push(d.toISOString().slice(0, 10));
      }
      const segments: SegmentKey[] = ["anonymous", "returning", "subscriber"];

      // Indekser sparse DB-rader pr (pageId, segment, day) -> views/conv.
      const viewsByKey = new Map<string, number>();
      const convByKey = new Map<string, number>();
      for (const r of dailyRows) {
        const dayStr = typeof r.day === "string"
          ? r.day
          : new Date(r.day as unknown as string).toISOString().slice(0, 10);
        const key = `${r.pageId}|${r.segment}|${dayStr}`;
        viewsByKey.set(key, Number(r.views) || 0);
        convByKey.set(key, Number(r.conversions) || 0);
      }
      // Emit én rad pr (side × segment × dag) for ALLE sider, også de
      // uten registrert aktivitet i vinduet.
      for (const page of allPages) {
        for (const segment of segments) {
          for (const day of days) {
            const key = `${page.id}|${segment}|${day}`;
            const cells: (string | number)[] = [
              page.title ?? "",
              page.slug ?? "",
              page.status ?? "",
              segment,
              segLabel[segment] ?? segment,
              day,
              viewsByKey.get(key) ?? 0,
              convByKey.get(key) ?? 0,
            ];
            lines.push(cells.map(csvCell).join(";"));
          }
        }
      }

      const csv = "\uFEFF" + lines.join("\r\n") + "\r\n";
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="landingssider-segment-trend-${stamp}.csv"`,
      );
      res.send(csv);
    } catch (e) {
      logger.error("CampaignPages", "Failed to build segment-trend CSV", { err: String(e) });
      res.status(500).json({ error: "Failed to build segment-trend CSV" });
    }
  });

  app.get("/api/campaign-pages/templates", requireAdmin, async (_req, res) => {
    try {
      res.json(getTemplateSpecs());
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch templates" });
    }
  });

  app.get("/api/campaign-pages/:id", requireAdmin, async (req, res) => {
    try {
      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.id, req.params.id));
      if (!page) return res.status(404).json({ error: "Not found" });
      res.json(page);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch campaign page" });
    }
  });

  app.get("/api/lp/:slug", async (req, res) => {
    try {
      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.slug, req.params.slug));
      if (!page || page.status !== "published") {
        return res.status(404).json({ error: "Page not found" });
      }
      const segment = await resolveRequestSegment(req);
      // Task #1519 — Vedlikehold `mc_segment`-cookien for besøkende som
      // lander direkte på en kampanjeside. Uten dette ville en anonym
      // bruker som blir oppgradert til "returning"/"subscriber" via
      // sesjonen aldri få cookien satt før de besøkte storefronten,
      // og påfølgende anonyme besøk ville falle tilbake til "anonymous".
      // Cookien må være lesbar av storefront-fronten (useSegment leser
      // den via document.cookie), derfor httpOnly=false. Path/SameSite/
      // Secure speiler resten av storefront-flyten.
      if (segment === "returning" || segment === "subscriber") {
        persistSegmentCookie(res, segment);
      }
      // Task #1520 — Bump både totalt og per segment slik at admin kan se
      // fordelingen av trafikk pr kunde-segment i LandingsBygger-rapporten.
      const prevBySegment = (page.viewsBySegment ?? {}) as Record<string, number>;
      const nextBySegment = {
        ...prevBySegment,
        [segment]: (Number(prevBySegment[segment]) || 0) + 1,
      };
      await db.update(campaignPages)
        .set({
          views: (page.views || 0) + 1,
          viewsBySegment: nextBySegment as any,
        })
        .where(eq(campaignPages.id, page.id));
      // Task #1535 — Bump også daglig tidsserie-rad pr (page, segment).
      // `day` brukes som dato (UTC) slik at sparkline-visningen i
      // LandingsBygger kan tegne 30 dager med views pr segment. Feil
      // her må aldri velte LP-responsen — vi logger og fortsetter.
      try {
        const today = new Date().toISOString().slice(0, 10);
        await db.insert(campaignPageSegmentViewsDaily)
          .values({ pageId: page.id, segment, day: today, views: 1 })
          .onConflictDoUpdate({
            target: [
              campaignPageSegmentViewsDaily.pageId,
              campaignPageSegmentViewsDaily.segment,
              campaignPageSegmentViewsDaily.day,
            ],
            set: { views: sql`${campaignPageSegmentViewsDaily.views} + 1` },
          });
      } catch (err) {
        logger.warn("CampaignPages", "daglig segment-views logging feilet", { err: String(err), slug: req.params.slug });
      }
      res.json(applySegmentToPage(page, segment));
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch landing page" });
    }
  });

  // Task #1520 — Segment-rapport for én landings-side. Returnerer
  // views/konverteringer pr segment + en oversikt over hvilke seksjoner
  // som faktisk har `contentBySegment` definert vs ikke (slik at admin
  // ser om en variant er konfigurert eller om besøket faller tilbake
  // til Standard).
  app.get("/api/campaign-pages/:id/segment-report", requireAdmin, async (req, res) => {
    try {
      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.id, req.params.id));
      if (!page) return res.status(404).json({ error: "Not found" });
      // Task #1547 — Returner gjeldende min-N for signifikans-beregningen
      // (resolved for sesjons-fronten) slik at klienten bruker samme
      // verdi som server-konfigen uten å hardkode noe.
      const sigCfg = await getLandingPageSignificance();
      const sigFrontId = currentSessionFrontId(req);
      const minViewsForSignificance = resolveMinViews(sigCfg, sigFrontId);
      const v = (page.viewsBySegment ?? {}) as Record<string, number>;
      const c = (page.conversionsBySegment ?? {}) as Record<string, number>;
      // Task #1585 — `conversions_by_segment_attribution` holder
      // { direct, indirect } pr segment. Skrives av
      // `recordCampaignPageConversion` i samme UPDATE som totalen, så
      // summen av direct + indirect pr segment = `c[segment]`. Eldre
      // rader kan mangle bøtter (NULL/undefined) — vi defaulter til 0.
      const a = (page.conversionsBySegmentAttribution ?? {}) as Record<
        string,
        { direct?: number | null; indirect?: number | null } | null | undefined
      >;
      const segments: SegmentKey[] = ["anonymous", "returning", "subscriber"];
      const perSegment = Object.fromEntries(segments.map((s) => {
        const views = Number(v[s]) || 0;
        const conversions = Number(c[s]) || 0;
        const cvr = views > 0 ? conversions / views : null;
        const segAttr = a[s] ?? null;
        const direct = Number(segAttr?.direct) || 0;
        const indirect = Number(segAttr?.indirect) || 0;
        return [s, { views, conversions, cvr, direct, indirect }];
      })) as Record<
        SegmentKey,
        { views: number; conversions: number; cvr: number | null; direct: number; indirect: number }
      >;
      const sections = (page.sections ?? []).map((s) => ({
        id: s.id,
        type: s.type,
        order: s.order,
        hasReturning: !!s.contentBySegment?.returning && Object.keys(s.contentBySegment.returning).length > 0,
        hasSubscriber: !!s.contentBySegment?.subscriber && Object.keys(s.contentBySegment.subscriber).length > 0,
      }));
      const sectionsConfigured = {
        returning: sections.filter((s) => s.hasReturning).length,
        subscriber: sections.filter((s) => s.hasSubscriber).length,
      };

      // Task #1535 — Tidsserie siste 30 dager pr segment. Vi bygger en
      // dense rekke (en verdi pr dag, 0 for dager uten trafikk) slik at
      // sparkline-visningen i LandingsBygger får jevn lengde og det er
      // tydelig om en variant nylig har stoppet å levere.
      // Task #1539 — `?days=` kan utvide trend-vinduet (f.eks. 90/180/365)
      // slik at admin kan se trafikken før/etter en arkivert side ble
      // pauset. Klampes mellom 7 og 365 for å unngå absurde vindu.
      const rawDays = Number.parseInt(String(req.query.days ?? ""), 10);
      const TREND_DAYS = Number.isFinite(rawDays) && rawDays > 0
        ? Math.min(365, Math.max(7, rawDays))
        : 30;
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const startDate = new Date(today);
      startDate.setUTCDate(today.getUTCDate() - (TREND_DAYS - 1));
      const startIso = startDate.toISOString().slice(0, 10);
      const trendRows = await db
        .select({
          segment: campaignPageSegmentViewsDaily.segment,
          day: campaignPageSegmentViewsDaily.day,
          views: campaignPageSegmentViewsDaily.views,
          conversions: campaignPageSegmentViewsDaily.conversions,
        })
        .from(campaignPageSegmentViewsDaily)
        .where(and(
          eq(campaignPageSegmentViewsDaily.pageId, page.id),
          gte(campaignPageSegmentViewsDaily.day, startIso),
        ));
      // Bygg `day -> views/konverteringer` map pr segment, så fyll inn dense rekke.
      const bySegmentDay: Record<string, Record<string, number>> = {
        anonymous: {}, returning: {}, subscriber: {},
      };
      // Task #1540 — separat map for konverteringer slik at vi kan
      // returnere CVR-trend pr segment, ikke bare visnings-trend.
      const bySegmentDayConv: Record<string, Record<string, number>> = {
        anonymous: {}, returning: {}, subscriber: {},
      };
      for (const r of trendRows) {
        if (!bySegmentDay[r.segment]) continue;
        // Drizzle returnerer `date` som ISO-string ("YYYY-MM-DD") i node-postgres.
        const dayStr = typeof r.day === "string" ? r.day : new Date(r.day as unknown as string).toISOString().slice(0, 10);
        bySegmentDay[r.segment][dayStr] = Number(r.views) || 0;
        bySegmentDayConv[r.segment][dayStr] = Number(r.conversions) || 0;
      }
      const days: string[] = [];
      for (let i = 0; i < TREND_DAYS; i++) {
        const d = new Date(startDate);
        d.setUTCDate(startDate.getUTCDate() + i);
        days.push(d.toISOString().slice(0, 10));
      }
      const trend: Record<SegmentKey, number[]> = {
        anonymous:  days.map((d) => bySegmentDay.anonymous[d]  ?? 0),
        returning:  days.map((d) => bySegmentDay.returning[d]  ?? 0),
        subscriber: days.map((d) => bySegmentDay.subscriber[d] ?? 0),
      };
      const trendConv: Record<SegmentKey, number[]> = {
        anonymous:  days.map((d) => bySegmentDayConv.anonymous[d]  ?? 0),
        returning:  days.map((d) => bySegmentDayConv.returning[d]  ?? 0),
        subscriber: days.map((d) => bySegmentDayConv.subscriber[d] ?? 0),
      };

      res.json({
        pageId: page.id,
        slug: page.slug,
        title: page.title,
        totals: {
          views: page.views ?? 0,
          conversions: page.conversions ?? 0,
          // Task #1544 — Splitt direkte vs indirekte attribusjon. Direkte
          // = utmContent eller `/lp/<slug>` på selve checkouten. Indirekte
          // = matchet via `touchpoints`-fallback (kunde gikk til
          // produkt-side først). Summen = `conversions`.
          directConversions: page.directConversions ?? 0,
          indirectConversions: page.indirectConversions ?? 0,
        },
        perSegment,
        sections,
        sectionsConfigured,
        sectionCount: sections.length,
        trend: {
          days,
          bySegment: trend,
          // Task #1540 — daglige konverteringer pr segment for CVR-sparkline.
          bySegmentConversions: trendConv,
        },
        minViewsForSignificance,
      });
    } catch (e) {
      res.status(500).json({ error: "Failed to build segment report" });
    }
  });

  app.get("/api/lp/:slug/preview", requireAdmin, async (req, res) => {
    try {
      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.slug, req.params.slug));
      if (!page) return res.status(404).json({ error: "Page not found" });
      const segment = await resolveRequestSegment(req);
      res.json(applySegmentToPage(page, segment));
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch landing page preview" });
    }
  });

  app.post("/api/campaign-pages", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCampaignPageSchema.parse(req.body);
      const [page] = await db.insert(campaignPages).values(parsed as any).returning();
      if (page && page.status === "published" && page.slug) {
        await markLandingPagePublished(req, page.slug);
      }
      res.json(page);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create campaign page" });
    }
  });

  app.put("/api/campaign-pages/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCampaignPageSchema.partial().parse(req.body);
      // Task #1524 — Pre-sjekk slug-unikhet slik at klienten kan vise
      // "Slug er allerede i bruk" deterministisk via 409 + code-felt,
      // i stedet for å gjette på generisk 500-melding ved DB-konflikt.
      if (typeof parsed.slug === "string" && parsed.slug.length > 0) {
        const conflict = await db
          .select({ id: campaignPages.id })
          .from(campaignPages)
          .where(and(eq(campaignPages.slug, parsed.slug), sql`${campaignPages.id} <> ${req.params.id}`))
          .limit(1);
        if (conflict.length > 0) {
          return res.status(409).json({ error: "Slug er allerede i bruk", code: "SLUG_TAKEN" });
        }
      }
      const updateData: Record<string, unknown> = { ...parsed, updatedAt: new Date() };
      if (parsed.status === "published") {
        updateData.publishedAt = new Date();
      }
      try {
        const [page] = await db.update(campaignPages)
          .set(updateData as any)
          .where(eq(campaignPages.id, req.params.id))
          .returning();
        if (!page) return res.status(404).json({ error: "Not found" });
        if (page.status === "published" && page.slug) {
          await markLandingPagePublished(req, page.slug);
        }
        res.json(page);
      } catch (dbErr) {
        // Race-condition fallback: en parallell skriving kan rekke å
        // ta slug-en mellom pre-sjekken og UPDATE-en. Postgres
        // unique_violation = 23505.
        const code = (dbErr as { code?: string } | null)?.code;
        const msg = String((dbErr as Error)?.message ?? "");
        if (code === "23505" || /campaign_pages_slug|slug.*unique|duplicate key/i.test(msg)) {
          return res.status(409).json({ error: "Slug er allerede i bruk", code: "SLUG_TAKEN" });
        }
        throw dbErr;
      }
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update campaign page" });
    }
  });

  app.delete("/api/campaign-pages/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(campaignPages).where(eq(campaignPages.id, req.params.id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete campaign page" });
    }
  });

  const generateSchema = z.object({
    pageType: z.enum(["conversion_lp", "native_advertorial", "editorial_review"]),
    angle: z.string().min(1),
    tone: z.string().min(1),
    productProfile: z.object({
      name: z.string().min(1),
      description: z.string().min(1),
      ingredients: z.string().optional(),
      price: z.string().optional(),
      usp: z.string().optional(),
    }),
    brandRules: z.object({
      approvedClaims: z.array(z.string()).optional(),
      forbiddenClaims: z.array(z.string()).optional(),
    }).optional(),
    galleryAssets: z.array(z.object({
      url: z.string(),
      alt: z.string().optional(),
      category: z.string().optional(),
    })).optional(),
    adCopyText: z.string().optional(),
    campaignId: z.string().optional(),
    slug: z.string().optional(),
  });

  app.post("/api/campaign-pages/generate", requireAdmin, async (req, res) => {
    try {
      const input = generateSchema.parse(req.body);

      const genInput: PageGenerationInput = {
        pageType: input.pageType,
        angle: input.angle,
        tone: input.tone,
        productProfile: input.productProfile,
        brandRules: input.brandRules,
        galleryAssets: input.galleryAssets,
        adCopyText: input.adCopyText,
      };

      const generated = await generateCampaignPageContent(genInput);

      const slug = input.slug || `${input.pageType.replace('_', '-')}-${Date.now().toString(36)}`;
      const utm = generateUtmParams({
        slug,
        pageType: input.pageType,
        campaignId: input.campaignId || null,
      });

      const pageData = {
        pageType: input.pageType,
        title: generated.title,
        slug,
        status: "draft" as const,
        sections: generated.sections,
        seoMeta: generated.seoMeta,
        angle: input.angle,
        tone: input.tone,
        campaignId: input.campaignId || null,
        conversionChecks: generated.conversionChecks,
        generationInput: input as Record<string, unknown>,
        ...utm,
      };

      const [page] = await db.insert(campaignPages).values(pageData as any).returning();
      res.json(page);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      console.error("Campaign page generation error:", e);
      res.status(500).json({ error: "Failed to generate campaign page" });
    }
  });

  app.post("/api/campaign-pages/:id/message-match", requireAdmin, async (req, res) => {
    try {
      const { adText } = z.object({ adText: z.string().min(1) }).parse(req.body);

      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.id, req.params.id));
      if (!page) return res.status(404).json({ error: "Not found" });

      const result = await evaluateMessageMatch(adText, page.sections || []);

      const [updated] = await db.update(campaignPages)
        .set({
          messageMatchScore: result.score,
          messageMatchDetails: {
            adText: result.adTextSummary,
            lpSummary: result.lpSummary,
            matchedElements: result.matchedElements,
            suggestions: result.suggestions,
          },
          updatedAt: new Date(),
        } as any)
        .where(eq(campaignPages.id, req.params.id))
        .returning();

      res.json({ ...result, page: updated });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      console.error("Message match error:", e);
      res.status(500).json({ error: "Failed to evaluate message match" });
    }
  });

  app.post("/api/campaign-pages/:id/duplicate", requireAdmin, async (req, res) => {
    try {
      const [original] = await db.select().from(campaignPages).where(eq(campaignPages.id, req.params.id));
      if (!original) return res.status(404).json({ error: "Not found" });

      const variantLabel = req.body.variantLabel || "B";
      const newSlug = `${original.slug}-${variantLabel.toLowerCase()}`;

      const [variant] = await db.insert(campaignPages).values({
        pageType: original.pageType,
        title: `${original.title} (${variantLabel})`,
        slug: newSlug,
        status: "draft",
        sections: original.sections,
        seoMeta: original.seoMeta,
        angle: original.angle,
        tone: original.tone,
        campaignId: original.campaignId,
        productProfileId: original.productProfileId,
        abVariantOf: original.id,
        abVariantLabel: variantLabel,
        conversionChecks: original.conversionChecks,
        generationInput: original.generationInput,
        utmSource: original.utmSource,
        utmMedium: original.utmMedium,
        utmCampaign: original.utmCampaign,
        utmContent: `${original.slug}-${variantLabel.toLowerCase()}`,
      } as any).returning();

      res.json(variant);
    } catch (e) {
      res.status(500).json({ error: "Failed to duplicate campaign page" });
    }
  });

  app.get("/api/campaign-pages/by-campaign/:campaignId", requireAdmin, async (req, res) => {
    try {
      const pages = await db.select().from(campaignPages)
        .where(eq(campaignPages.campaignId, req.params.campaignId))
        .orderBy(desc(campaignPages.createdAt));
      res.json(pages);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch campaign pages" });
    }
  });

  app.get("/api/partner/campaign-pages", async (req, res) => {
    try {
      if (!req.session.partnerId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { partners } = await import("@shared/schema");
      const [partner] = await db.select().from(partners).where(eq(partners.id, req.session.partnerId)).limit(1);
      if (!partner) return res.status(401).json({ error: "Partner not found" });

      const campaignIds: string[] = partner.campaignIds || [];
      if (campaignIds.length === 0) return res.json([]);

      const allPages = [];
      for (const cid of campaignIds) {
        const pages = await db.select().from(campaignPages)
          .where(and(
            eq(campaignPages.campaignId, cid),
            eq(campaignPages.status, "published")
          ));
        allPages.push(...pages);
      }
      res.json(allPages);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch partner campaign pages" });
    }
  });

  // Task #1547 — Hent + oppdater terskel for "for lite data" pr front /
  // globalt. Lese-endepunktet er åpent for alle admins (klienten bruker
  // `resolved` for å rendre signifikans-badgene). Skriving er begrenset
  // til superadmin (users.frontId IS NULL).
  app.get("/api/admin/landing-page-significance", requireAdmin, async (req, res) => {
    try {
      const cfg = await getLandingPageSignificance();
      const frontId = currentSessionFrontId(req);
      const resolved = resolveMinViews(cfg, frontId);
      // Task #1556 — Inkluder p50/p90 visninger pr (front, segment) siste
      // 30 dager slik at superadmin kan sette terskelen faktabasert i
      // stedet for med magefølelse. `?includeStats=0` slår av for
      // klienter som ikke trenger det (kun signifikans-terskler-flaten
      // bruker det i dag).
      const includeStats = req.query.includeStats !== "0";
      // Task #1564 — superadmin kan velge tidsvindu (7/30/90) for
      // visningsstatistikken. Default er 30 dager (uendret oppførsel for
      // klienter som ikke sender param). Ugyldige verdier faller tilbake
      // til 30 i stedet for å feile request-en.
      const ALLOWED_STATS_DAYS = [7, 30, 90] as const;
      const rawDays = Number(req.query.statsDays);
      const statsDays = (ALLOWED_STATS_DAYS as readonly number[]).includes(rawDays) ? rawDays : 30;
      const stats = includeStats ? await getFrontViewStats(statsDays) : null;
      res.json({ ...cfg, resolved, sessionFrontId: frontId, frontStats: stats });
    } catch (error) {
      logger.error("CampaignPages", "Hente landing-page-significance feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente konfig" });
    }
  });

  // Task #1592 — Hent + oppdater retention-konfig for `lp_daily_prune`-
  // jobben (hvor lenge `campaign_page_segment_views_daily` skal ta vare
  // på dag-rader). Lese-endepunktet er åpent for alle admins (UI-en
  // viser default uten edit-tilgang); skriving er begrenset til
  // superadmin (users.frontId IS NULL) på samme måte som
  // `landing-page-significance`. Last-run-card hentes fra
  // `automation_runs` (kind='lp_daily_prune').
  app.get("/api/admin/lp-daily-retention", requireAdmin, async (_req, res) => {
    try {
      const settings = await getLpDailyRetentionSettings();
      const lastRun = await getLpDailyPruneLastRun();
      // Task #1616 — Egen "siste vellykkede kjøring" + stale-flagg slik at
      // klienten kan rendre et advarselsbanner uten å duplisere
      // 26-timers-grensen i UI-koden.
      const lastSuccessAt = await getLpDailyPruneLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > LP_DAILY_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        settings,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(LP_DAILY_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("CampaignPages", "Hente lp-daily-retention feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente konfig" });
    }
  });

  app.put("/api/admin/lp-daily-retention", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId, email: users.email })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan endre retention" });
      }
      const parsed = lpDailyRetentionInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig konfig", issues: parsed.error.flatten() });
      }
      const next = await updateLpDailyRetentionSettings(parsed.data, u.email ?? userId);
      await logAudit(req, "lp_daily_retention_update", "system_settings", "lp_daily_retention", { next });
      const lastRun = await getLpDailyPruneLastRun();
      const lastSuccessAt = await getLpDailyPruneLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > LP_DAILY_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        settings: next,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(LP_DAILY_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("CampaignPages", "Oppdatere lp-daily-retention feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere konfig" });
    }
  });

  // Manuell trigger — superadmin kan kjøre prune-jobben med en gang og
  // se hvor mange rader som ble slettet uten å vente til natten. Lar
  // også drift verifisere at en ny retention-verdi gir det forventede
  // resultatet.
  app.post("/api/admin/lp-daily-retention/run-now", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan kjøre prune manuelt" });
      }
      const result = await processLpDailyPrune();
      await logAudit(req, "lp_daily_retention_run_now", "system_settings", "lp_daily_retention", { result });
      const lastRun = await getLpDailyPruneLastRun();
      // `processLpDailyPrune` fanger sine egne feil og returnerer
      // `{ status: "failed", reason }` i stedet for å kaste. Vi må derfor
      // ikke blindt rapportere `ok: true` her — ellers viser klient-toast
      // "Prune kjørt" selv om sletting feilet. Vi svarer med HTTP 200 (selve
      // request-en gikk gjennom) men setter `ok: false` + propagerer
      // `result.reason` slik at klient-mutasjonen rendrer feil-toast med
      // detaljer i stedet for et generisk nettverksavbrudd.
      const ok = result.status !== "failed";
      res.json({
        ok,
        result,
        lastRun,
        ...(ok ? {} : { error: result.reason ?? "Prune-jobben rapporterte feil" }),
      });
    } catch (error) {
      logger.error("CampaignPages", "lp-daily-retention run-now feilet", { error: String(error) });
      res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });

  // ---------------------------------------------------------------------
  // Task #1719 — Hent + oppdater retention-konfig for
  // `storefront_product_events_prune`-jobben (hvor lenge
  // `storefront_product_events` skal ta vare på event-rader). Lese-
  // endepunktet er åpent for alle admins (lese-modus uten edit-tilgang);
  // skriving og manuell trigger er begrenset til superadmin (frontId
  // IS NULL). Last-run-card hentes fra `automation_runs`
  // (kind='storefront_product_events_prune').
  // ---------------------------------------------------------------------
  app.get("/api/admin/storefront-product-events-retention", requireAdmin, async (_req, res) => {
    try {
      const settings = await getStorefrontProductEventsRetentionSettings();
      const lastRun = await getStorefrontProductEventsPruneLastRun();
      const lastSuccessAt = await getStorefrontProductEventsPruneLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > STOREFRONT_PRODUCT_EVENTS_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        settings,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(STOREFRONT_PRODUCT_EVENTS_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("CampaignPages", "Hente storefront-product-events-retention feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente konfig" });
    }
  });

  app.put("/api/admin/storefront-product-events-retention", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId, email: users.email })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan endre retention" });
      }
      const parsed = storefrontProductEventsRetentionInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig konfig", issues: parsed.error.flatten() });
      }
      const next = await updateStorefrontProductEventsRetentionSettings(parsed.data, u.email ?? userId);
      await logAudit(req, "storefront_product_events_retention_update", "system_settings", "storefront_product_events_retention", { next });
      const lastRun = await getStorefrontProductEventsPruneLastRun();
      const lastSuccessAt = await getStorefrontProductEventsPruneLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > STOREFRONT_PRODUCT_EVENTS_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        settings: next,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(STOREFRONT_PRODUCT_EVENTS_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("CampaignPages", "Oppdatere storefront-product-events-retention feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere konfig" });
    }
  });

  app.post("/api/admin/storefront-product-events-retention/run-now", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan kjøre prune manuelt" });
      }
      const result = await processStorefrontProductEventsPrune();
      await logAudit(req, "storefront_product_events_retention_run_now", "system_settings", "storefront_product_events_retention", { result });
      const lastRun = await getStorefrontProductEventsPruneLastRun();
      const ok = result.status !== "failed";
      res.json({
        ok,
        result,
        lastRun,
        ...(ok ? {} : { error: result.reason ?? "Prune-jobben rapporterte feil" }),
      });
    } catch (error) {
      logger.error("CampaignPages", "storefront-product-events-retention run-now feilet", { error: String(error) });
      res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });

  // ---------------------------------------------------------------------
  // Task #2216 — Hent + oppdater retention-konfig for
  // `ai_suggestion_latency_prune`-jobben (hvor lenge
  // `ai_suggestion_latency_samples` skal ta vare på rader). Speiler
  // LP-dag-retention og storefront-events-retention. Lese-endepunktet
  // er åpent for alle admins (lese-modus uten edit-tilgang); skriving
  // og manuell trigger er begrenset til superadmin (frontId IS NULL).
  // Last-run-card hentes fra `automation_runs`
  // (kind='ai_suggestion_latency_prune').
  // ---------------------------------------------------------------------
  app.get("/api/admin/ai-suggestion-latency-retention", requireAdmin, async (_req, res) => {
    try {
      const settings = await getAiSuggestionLatencyRetentionSettings();
      const lastRun = await getAiSuggestionLatencyPruneLastRun();
      const lastSuccessAt = await getAiSuggestionLatencyPruneLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > AI_SUGGESTION_LATENCY_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        settings,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(AI_SUGGESTION_LATENCY_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("CampaignPages", "Hente ai-suggestion-latency-retention feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente konfig" });
    }
  });

  app.put("/api/admin/ai-suggestion-latency-retention", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId, email: users.email })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan endre retention" });
      }
      const parsed = aiSuggestionLatencyRetentionInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig konfig", issues: parsed.error.flatten() });
      }
      const next = await updateAiSuggestionLatencyRetentionSettings(parsed.data, u.email ?? userId);
      await logAudit(req, "ai_suggestion_latency_retention_update", "system_settings", "ai_suggestion_latency_retention", { next });
      const lastRun = await getAiSuggestionLatencyPruneLastRun();
      const lastSuccessAt = await getAiSuggestionLatencyPruneLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > AI_SUGGESTION_LATENCY_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        settings: next,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(AI_SUGGESTION_LATENCY_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("CampaignPages", "Oppdatere ai-suggestion-latency-retention feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere konfig" });
    }
  });

  app.post("/api/admin/ai-suggestion-latency-retention/run-now", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan kjøre prune manuelt" });
      }
      const result = await processAiSuggestionLatencyPrune();
      await logAudit(req, "ai_suggestion_latency_retention_run_now", "system_settings", "ai_suggestion_latency_retention", { result });
      const lastRun = await getAiSuggestionLatencyPruneLastRun();
      const ok = result.status !== "failed";
      res.json({
        ok,
        result,
        lastRun,
        ...(ok ? {} : { error: result.reason ?? "Prune-jobben rapporterte feil" }),
      });
    } catch (error) {
      logger.error("CampaignPages", "ai-suggestion-latency-retention run-now feilet", { error: String(error) });
      res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });

  // ---------------------------------------------------------------------
  // Task #2227 — Last-run-status + stale-watch for den nattlige
  // `video_review_uploads_cleanup`-jobben (Task #2222). Jobben har ingen
  // bruker-justerbar retention (kun env-overstyring av `ageHours`), så
  // dette endepunktet er kun lese-status. Manuell trigger er begrenset
  // til superadmin (frontId IS NULL).
  // ---------------------------------------------------------------------
  app.get("/api/admin/video-review-uploads-cleanup", requireAdmin, async (_req, res) => {
    try {
      const lastRun = await getVideoReviewUploadsCleanupLastRun();
      const lastSuccessAt = await getVideoReviewUploadsCleanupLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS;
      const trend = await getVideoReviewUploadsCleanupTrend(VIDEO_REVIEW_UPLOADS_CLEANUP_TREND_DAYS);
      const anomalies = detectVideoReviewUploadsCleanupAnomalies(trend);
      res.json({
        defaultAgeHours: VIDEO_REVIEW_UPLOADS_CLEANUP_DEFAULT_AGE_HOURS,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS / 3_600_000),
        trend,
        trendDays: VIDEO_REVIEW_UPLOADS_CLEANUP_TREND_DAYS,
        anomalies,
        anomalyMultiplier: VIDEO_REVIEW_UPLOADS_CLEANUP_ANOMALY_MULTIPLIER,
        anomalyMinLatest: VIDEO_REVIEW_UPLOADS_CLEANUP_ANOMALY_MIN_LATEST,
      });
    } catch (error) {
      logger.error("CampaignPages", "Hente video-review-uploads-cleanup feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente status" });
    }
  });

  // ---------------------------------------------------------------------
  // Task #2610 — Last-run-status + stale-watch for den nattlige
  // `studio_legacy_videos_cleanup`-jobben (Task #2609). Jobben rydder
  // gamle Studio-renders under `videos/`-prefikset. Ingen kilde-tagging
  // (alle objekter har samme `videos/<uuid>/<filename>`-form), så vi
  // viser kun last-run-kort + stale-banner, ikke trend/anomalier.
  // Manuell trigger begrenset til superadmin (frontId IS NULL).
  // ---------------------------------------------------------------------
  app.get("/api/admin/studio-legacy-videos-cleanup", requireAdmin, async (_req, res) => {
    try {
      const lastRun = await getStudioLegacyVideosCleanupLastRun();
      const lastSuccessAt = await getStudioLegacyVideosCleanupLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS;
      res.json({
        defaultAgeHours: STUDIO_LEGACY_VIDEOS_CLEANUP_DEFAULT_AGE_HOURS,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("CampaignPages", "Hente studio-legacy-videos-cleanup feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente status" });
    }
  });

  app.post("/api/admin/studio-legacy-videos-cleanup/run-now", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan kjøre cleanup manuelt" });
      }
      const result = await processStudioLegacyVideosCleanup();
      await logAudit(req, "studio_legacy_videos_cleanup_run_now", "automation_runs", "studio_legacy_videos_cleanup", { result });
      const lastRun = await getStudioLegacyVideosCleanupLastRun();
      const ok = result.status !== "failed";
      res.json({
        ok,
        result,
        lastRun,
        ...(ok ? {} : { error: result.reason ?? "Cleanup-jobben rapporterte feil" }),
      });
    } catch (error) {
      logger.error("CampaignPages", "studio-legacy-videos-cleanup run-now feilet", { error: String(error) });
      res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/api/admin/video-review-uploads-cleanup/run-now", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan kjøre cleanup manuelt" });
      }
      const result = await processVideoReviewUploadsCleanup();
      await logAudit(req, "video_review_uploads_cleanup_run_now", "automation_runs", "video_review_uploads_cleanup", { result });
      const lastRun = await getVideoReviewUploadsCleanupLastRun();
      const ok = result.status !== "failed";
      res.json({
        ok,
        result,
        lastRun,
        ...(ok ? {} : { error: result.reason ?? "Cleanup-jobben rapporterte feil" }),
      });
    } catch (error) {
      logger.error("CampaignPages", "video-review-uploads-cleanup run-now feilet", { error: String(error) });
      res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });

  // ---------------------------------------------------------------------
  // Task #2233 — Last-run-status + 30-dagers kilde-fordeling +
  // anomali-deteksjon for `upload_image_orphans_cleanup`-jobben
  // (Task #2228 / #2230). Drift må kunne se kilde-tagginga uten å
  // grave i rå JSON i `automation_runs.details`. Manuell trigger er
  // begrenset til superadmin (frontId IS NULL).
  // ---------------------------------------------------------------------
  app.get("/api/admin/upload-image-orphans-cleanup", requireAdmin, async (_req, res) => {
    try {
      const lastRun = await getUploadImageOrphansCleanupLastRun();
      const lastSuccessAt = await getUploadImageOrphansCleanupLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > UPLOAD_IMAGE_ORPHANS_CLEANUP_STALE_THRESHOLD_MS;
      const trend = await getUploadImageOrphansCleanupTrend(UPLOAD_IMAGE_ORPHANS_CLEANUP_TREND_DAYS);
      const anomalies = detectUploadImageOrphansCleanupAnomalies(trend);
      res.json({
        defaultAgeHours: UPLOAD_IMAGE_ORPHANS_CLEANUP_DEFAULT_AGE_HOURS,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(UPLOAD_IMAGE_ORPHANS_CLEANUP_STALE_THRESHOLD_MS / 3_600_000),
        trend,
        trendDays: UPLOAD_IMAGE_ORPHANS_CLEANUP_TREND_DAYS,
        anomalies,
        anomalyMultiplier: UPLOAD_IMAGE_ORPHANS_CLEANUP_ANOMALY_MULTIPLIER,
        anomalyMinLatest: UPLOAD_IMAGE_ORPHANS_CLEANUP_ANOMALY_MIN_LATEST,
      });
    } catch (error) {
      logger.error("CampaignPages", "Hente upload-image-orphans-cleanup feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente status" });
    }
  });

  app.post("/api/admin/upload-image-orphans-cleanup/run-now", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan kjøre cleanup manuelt" });
      }
      const result = await processUploadImageOrphansCleanup();
      await logAudit(req, "upload_image_orphans_cleanup_run_now", "automation_runs", "upload_image_orphans_cleanup", { result });
      const lastRun = await getUploadImageOrphansCleanupLastRun();
      const ok = result.status !== "failed";
      res.json({
        ok,
        result,
        lastRun,
        ...(ok ? {} : { error: result.reason ?? "Cleanup-jobben rapporterte feil" }),
      });
    } catch (error) {
      logger.error("CampaignPages", "upload-image-orphans-cleanup run-now feilet", { error: String(error) });
      res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.patch("/api/admin/landing-page-significance", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId, email: users.email })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan endre signifikans-terskelen" });
      }
      const parsed = landingPageSignificanceInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig konfig", issues: parsed.error.flatten() });
      }
      const next = await updateLandingPageSignificance(parsed.data, u.email ?? userId);
      await logAudit(req, "landing_page_significance_update", "system_settings", "landing_page_significance", { next });
      const frontId = currentSessionFrontId(req);
      const resolved = resolveMinViews(next, frontId);
      // Task #1556 — Returner frontStats også fra PATCH slik at klienten
      // ikke mister stats-kolonnene mens den venter på re-fetch.
      // Task #1564 — respekter valgt tidsvindu (7/30/90) slik at PATCH-
      // svaret matcher det klienten viser.
      const ALLOWED_STATS_DAYS = [7, 30, 90] as const;
      const rawDays = Number(req.query.statsDays);
      const statsDays = (ALLOWED_STATS_DAYS as readonly number[]).includes(rawDays) ? rawDays : 30;
      const stats = await getFrontViewStats(statsDays);
      res.json({ ...next, resolved, sessionFrontId: frontId, frontStats: stats });
    } catch (error) {
      logger.error("CampaignPages", "Oppdatere landing-page-significance feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere konfig" });
    }
  });
}
