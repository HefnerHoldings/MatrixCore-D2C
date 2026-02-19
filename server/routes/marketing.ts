import type { Express } from "express";
import { requireAdmin } from "../auth";
import { parseDateRange } from "./shared";
import { db } from "../db";
import { adSpend, adPlatformConnections } from "@shared/schema";
import { eq, gte, and, sql, desc, count } from "drizzle-orm";

export function registerMarketingRoutes(app: Express) {
  app.get("/api/marketing/ad-spend", requireAdmin, async (req, res) => {
    try {
      const { startDate, endDate } = parseDateRange(req.query as any, 30);
      
      const spendData = await db
        .select({
          platform: adSpend.platform,
          totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
          totalImpressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
          totalClicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
          totalConversions: sql<number>`COALESCE(SUM(${adSpend.conversions}), 0)`,
          totalReach: sql<number>`COALESCE(SUM(${adSpend.reach}), 0)`,
        })
        .from(adSpend)
        .where(and(
          gte(adSpend.date, startDate),
          sql`${adSpend.date} <= ${endDate}`
        ))
        .groupBy(adSpend.platform);
      
      const campaignData = await db
        .select({
          platform: adSpend.platform,
          campaignId: adSpend.campaignId,
          campaignName: adSpend.campaignName,
          totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
          totalImpressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
          totalClicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
          totalConversions: sql<number>`COALESCE(SUM(${adSpend.conversions}), 0)`,
        })
        .from(adSpend)
        .where(and(
          gte(adSpend.date, startDate),
          sql`${adSpend.date} <= ${endDate}`
        ))
        .groupBy(adSpend.platform, adSpend.campaignId, adSpend.campaignName)
        .orderBy(desc(sql`COALESCE(SUM(${adSpend.spend}), 0)`));

      const dailySpend = await db
        .select({
          date: sql<string>`DATE(${adSpend.date})`,
          platform: adSpend.platform,
          spend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
          clicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
          impressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
        })
        .from(adSpend)
        .where(and(
          gte(adSpend.date, startDate),
          sql`${adSpend.date} <= ${endDate}`
        ))
        .groupBy(sql`DATE(${adSpend.date})`, adSpend.platform)
        .orderBy(sql`DATE(${adSpend.date})`);

      res.json({
        byPlatform: spendData.map(s => ({
          platform: s.platform,
          spend: Number(s.totalSpend),
          impressions: Number(s.totalImpressions),
          clicks: Number(s.totalClicks),
          conversions: Number(s.totalConversions),
          reach: Number(s.totalReach),
          cpc: Number(s.totalClicks) > 0 ? Math.round(Number(s.totalSpend) / Number(s.totalClicks)) : 0,
          ctr: Number(s.totalImpressions) > 0 ? Math.round((Number(s.totalClicks) / Number(s.totalImpressions)) * 10000) / 100 : 0,
        })),
        campaigns: campaignData.map(c => ({
          platform: c.platform,
          campaignId: c.campaignId,
          campaignName: c.campaignName || 'Ukjent kampanje',
          spend: Number(c.totalSpend),
          impressions: Number(c.totalImpressions),
          clicks: Number(c.totalClicks),
          conversions: Number(c.totalConversions),
          cpc: Number(c.totalClicks) > 0 ? Math.round(Number(c.totalSpend) / Number(c.totalClicks)) : 0,
          ctr: Number(c.totalImpressions) > 0 ? Math.round((Number(c.totalClicks) / Number(c.totalImpressions)) * 10000) / 100 : 0,
        })),
        daily: dailySpend.map(d => ({
          date: String(d.date),
          platform: d.platform,
          spend: Number(d.spend),
          clicks: Number(d.clicks),
          impressions: Number(d.impressions),
        })),
      });
    } catch (error) {
      console.error("Ad spend summary error:", error);
      res.status(500).json({ error: "Kunne ikke hente annonsedata" });
    }
  });

  app.get("/api/marketing/connections", requireAdmin, async (req, res) => {
    try {
      const connections = await db.select().from(adPlatformConnections);
      res.json(connections);
    } catch (error) {
      console.error("Ad connections error:", error);
      res.status(500).json({ error: "Kunne ikke hente tilkoblinger" });
    }
  });

  app.post("/api/marketing/ad-spend", requireAdmin, async (req, res) => {
    try {
      const { platform, campaignId, campaignName, adsetName, date, spend, impressions, clicks, conversions, reach } = req.body;
      const [entry] = await db.insert(adSpend).values({
        platform,
        campaignId,
        campaignName,
        adsetName,
        date: new Date(date),
        spend: spend || 0,
        impressions: impressions || 0,
        clicks: clicks || 0,
        conversions: conversions || 0,
        reach: reach || 0,
      }).returning();
      res.json(entry);
    } catch (error) {
      console.error("Add ad spend error:", error);
      res.status(500).json({ error: "Kunne ikke legge til annonsedata" });
    }
  });
}
