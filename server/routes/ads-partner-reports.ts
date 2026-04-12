import type { Express, Request, Response, NextFunction } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { partners, adCampaigns } from "@shared/schema";
import { eq, and, inArray } from "drizzle-orm";
import {
  parseReportFilters,
  getOverviewKPIs,
  getImpressionsAndCTR,
  getVariantBreakdown,
  getAdSetBreakdown,
  getBannerSizeBreakdown,
  getPlacementBreakdown,
  getLandingPageComparison,
  getAdDailyTrends,
  getAdConversionFunnel,
  getFullReport,
} from "../services/ads-partner-report-service";
import { runAIAnalysis } from "../services/ads-ai-analysis-service";

async function requirePartnerAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.partnerId) {
    return res.status(401).json({ error: "Ikke autentisert" });
  }
  try {
    const [partner] = await db.select({
      id: partners.id,
      isActive: partners.isActive,
      campaignIds: partners.campaignIds,
      utmSources: partners.utmSources,
    }).from(partners)
      .where(and(eq(partners.id, req.session.partnerId), eq(partners.isActive, true)))
      .limit(1);
    if (!partner) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: "Partner deaktivert eller slettet" });
    }
    (req as any).partnerCampaignIds = partner.campaignIds || [];
    (req as any).partnerUtmSources = partner.utmSources || [];
    return next();
  } catch {
    return res.status(500).json({ error: "Autentiseringsfeil" });
  }
}

export function registerAdsPartnerReportRoutes(app: Express) {

  app.get("/api/ads-reports/overview", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const [overview, impressionsCtr] = await Promise.all([
        getOverviewKPIs(filters),
        getImpressionsAndCTR(filters),
      ]);
      res.json({ ...overview, ...impressionsCtr });
    } catch (error) {
      console.error("[AdsReport]", "Overview error", { error });
      res.status(500).json({ error: "Kunne ikke hente oversikt" });
    }
  });

  app.get("/api/ads-reports/variants", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await getVariantBreakdown(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "Variant breakdown error", { error });
      res.status(500).json({ error: "Kunne ikke hente variantdata" });
    }
  });

  app.get("/api/ads-reports/adsets", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await getAdSetBreakdown(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "AdSet breakdown error", { error });
      res.status(500).json({ error: "Kunne ikke hente annonsegrupper" });
    }
  });

  app.get("/api/ads-reports/banner-sizes", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await getBannerSizeBreakdown(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "Banner size breakdown error", { error });
      res.status(500).json({ error: "Kunne ikke hente bannerstørrelser" });
    }
  });

  app.get("/api/ads-reports/placements", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await getPlacementBreakdown(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "Placement breakdown error", { error });
      res.status(500).json({ error: "Kunne ikke hente plasseringsdata" });
    }
  });

  app.get("/api/ads-reports/landing-pages", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await getLandingPageComparison(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "Landing page comparison error", { error });
      res.status(500).json({ error: "Kunne ikke hente landingsside-data" });
    }
  });

  app.get("/api/ads-reports/daily-trends", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await getAdDailyTrends(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "Daily trends error", { error });
      res.status(500).json({ error: "Kunne ikke hente daglige trender" });
    }
  });

  app.get("/api/ads-reports/funnel", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await getAdConversionFunnel(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "Funnel error", { error });
      res.status(500).json({ error: "Kunne ikke hente traktdata" });
    }
  });

  app.get("/api/ads-reports/full", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await getFullReport(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "Full report error", { error });
      res.status(500).json({ error: "Kunne ikke hente fullstendig rapport" });
    }
  });

  app.get("/api/ads-reports/ai-analysis", requireAdmin, async (req, res) => {
    try {
      const filters = parseReportFilters(req.query as Record<string, any>);
      const result = await runAIAnalysis(filters);
      res.json(result);
    } catch (error) {
      console.error("[AdsReport]", "AI analysis error", { error });
      res.status(500).json({ error: "Kunne ikke kjøre AI-analyse" });
    }
  });

  app.get("/api/partner/ads-reports/overview", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) {
        return res.json({
          visitors: 0, uniqueVisitors: 0, pageViews: 0, conversions: 0,
          conversionRate: 0, revenue: 0, cost: 0, roas: null,
          pagesPerSession: 0, avgTimeOnPage: 0, bounceRate: 0,
          impressions: 0, clicks: 0, ctr: 0,
        });
      }
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const [overview, impressionsCtr] = await Promise.all([
        getOverviewKPIs(filters),
        getImpressionsAndCTR(filters),
      ]);
      res.json({ ...overview, ...impressionsCtr });
    } catch (error) {
      console.error("[PartnerAdsReport]", "Overview error", { error });
      res.status(500).json({ error: "Kunne ikke hente oversikt" });
    }
  });

  app.get("/api/partner/ads-reports/variants", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) return res.json([]);
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await getVariantBreakdown(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "Variant breakdown error", { error });
      res.status(500).json({ error: "Kunne ikke hente variantdata" });
    }
  });

  app.get("/api/partner/ads-reports/adsets", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) return res.json([]);
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await getAdSetBreakdown(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "AdSet breakdown error", { error });
      res.status(500).json({ error: "Kunne ikke hente annonsegrupper" });
    }
  });

  app.get("/api/partner/ads-reports/banner-sizes", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) return res.json([]);
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await getBannerSizeBreakdown(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "Banner size error", { error });
      res.status(500).json({ error: "Kunne ikke hente bannerstørrelser" });
    }
  });

  app.get("/api/partner/ads-reports/placements", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) return res.json([]);
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await getPlacementBreakdown(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "Placement error", { error });
      res.status(500).json({ error: "Kunne ikke hente plasseringsdata" });
    }
  });

  app.get("/api/partner/ads-reports/landing-pages", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) return res.json([]);
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await getLandingPageComparison(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "Landing page error", { error });
      res.status(500).json({ error: "Kunne ikke hente landingsside-data" });
    }
  });

  app.get("/api/partner/ads-reports/daily-trends", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) return res.json([]);
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await getAdDailyTrends(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "Daily trends error", { error });
      res.status(500).json({ error: "Kunne ikke hente daglige trender" });
    }
  });

  app.get("/api/partner/ads-reports/funnel", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) {
        return res.json({ landing: 0, productView: 0, checkoutStart: 0, purchase: 0 });
      }
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await getAdConversionFunnel(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "Funnel error", { error });
      res.status(500).json({ error: "Kunne ikke hente traktdata" });
    }
  });

  app.get("/api/partner/ads-reports/full", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) {
        return res.json({
          overview: { visitors: 0, uniqueVisitors: 0, pageViews: 0, conversions: 0, conversionRate: 0, revenue: 0, cost: 0, roas: null, pagesPerSession: 0, avgTimeOnPage: 0, bounceRate: 0, impressions: 0, clicks: 0, ctr: 0 },
          variantBreakdown: [], adSetBreakdown: [], bannerSizeBreakdown: [],
          placementBreakdown: [], landingPageComparison: [], dailyTrends: [],
          conversionFunnel: { landing: 0, productView: 0, checkoutStart: 0, purchase: 0 },
        });
      }
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await getFullReport(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "Full report error", { error });
      res.status(500).json({ error: "Kunne ikke hente fullstendig rapport" });
    }
  });

  app.get("/api/partner/ads-reports/ai-analysis", requirePartnerAuth, async (req, res) => {
    try {
      const campaignIds = (req as any).partnerCampaignIds as string[];
      if (!campaignIds.length) {
        return res.json({
          campaigns: [], adSets: [], variants: [],
          recommendations: ["Ingen kampanjer tildelt denne partneren."],
          landingPageInsights: [], typeComparison: [],
          generatedAt: new Date().toISOString(),
        });
      }
      const filters = parseReportFilters(req.query as Record<string, any>, campaignIds);
      const result = await runAIAnalysis(filters);
      res.json(result);
    } catch (error) {
      console.error("[PartnerAdsReport]", "AI analysis error", { error });
      res.status(500).json({ error: "Kunne ikke kjøre AI-analyse" });
    }
  });
}
