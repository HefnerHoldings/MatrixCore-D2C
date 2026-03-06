import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { 
  marketingExperiments, insertMarketingExperimentSchema,
  experimentResults, insertExperimentResultSchema,
  experimentInsights, insertExperimentInsightSchema,
} from "@shared/schema";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";

function generateUtmCampaign(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[æ]/g, "ae").replace(/[ø]/g, "oe").replace(/[å]/g, "aa")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const ts = Date.now().toString(36);
  return `exp_${slug}_${ts}`;
}

export function registerExperimentRoutes(app: Express) {
  app.get("/api/admin/experiments/insights", requireAdmin, async (_req, res) => {
    try {
      const insights = await db.select({
        insight: experimentInsights,
        experimentName: marketingExperiments.name,
        experimentStatus: marketingExperiments.status,
      })
        .from(experimentInsights)
        .leftJoin(marketingExperiments, eq(experimentInsights.experimentId, marketingExperiments.id))
        .orderBy(desc(experimentInsights.createdAt))
        .limit(200);
      res.json(insights.map(r => ({
        ...r.insight,
        experimentName: r.experimentName,
        experimentStatus: r.experimentStatus,
      })));
    } catch (error) {
      console.error("Get insights error:", error);
      res.status(500).json({ error: "Could not fetch insights" });
    }
  });

  app.get("/api/admin/experiments", requireAdmin, async (_req, res) => {
    try {
      const experiments = await db.select()
        .from(marketingExperiments)
        .orderBy(desc(marketingExperiments.createdAt));
      res.json(experiments);
    } catch (error) {
      console.error("Get experiments error:", error);
      res.status(500).json({ error: "Could not fetch experiments" });
    }
  });

  app.get("/api/admin/experiments/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, id));
      if (!experiment) {
        return res.status(404).json({ error: "Experiment not found" });
      }
      const results = await db.select()
        .from(experimentResults)
        .where(eq(experimentResults.experimentId, id))
        .orderBy(desc(experimentResults.date));
      const insights = await db.select()
        .from(experimentInsights)
        .where(eq(experimentInsights.experimentId, id))
        .orderBy(desc(experimentInsights.createdAt));
      res.json({ ...experiment, results, insights });
    } catch (error) {
      console.error("Get experiment error:", error);
      res.status(500).json({ error: "Could not fetch experiment" });
    }
  });

  app.post("/api/admin/experiments", requireAdmin, async (req, res) => {
    try {
      const body = insertMarketingExperimentSchema.parse(req.body);
      const utmCampaign = body.utmCampaign || generateUtmCampaign(body.name);
      const [experiment] = await db.insert(marketingExperiments)
        .values({ ...body, utmCampaign })
        .returning();
      res.status(201).json(experiment);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      console.error("Create experiment error:", error);
      res.status(500).json({ error: "Could not create experiment" });
    }
  });

  app.put("/api/admin/experiments/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const [updated] = await db.update(marketingExperiments)
        .set({ ...updates, updatedAt: new Date() })
        .where(eq(marketingExperiments.id, id))
        .returning();
      if (!updated) {
        return res.status(404).json({ error: "Experiment not found" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Update experiment error:", error);
      res.status(500).json({ error: "Could not update experiment" });
    }
  });

  app.post("/api/admin/experiments/:id/activate", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, id));
      if (!experiment) {
        return res.status(404).json({ error: "Experiment not found" });
      }
      if (experiment.status !== "planned") {
        return res.status(400).json({ error: `Cannot activate experiment with status '${experiment.status}'` });
      }
      const [updated] = await db.update(marketingExperiments)
        .set({
          status: "active",
          startDate: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(marketingExperiments.id, id))
        .returning();
      res.json(updated);
    } catch (error) {
      console.error("Activate experiment error:", error);
      res.status(500).json({ error: "Could not activate experiment" });
    }
  });

  app.post("/api/admin/experiments/:id/complete", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, id));
      if (!experiment) {
        return res.status(404).json({ error: "Experiment not found" });
      }
      if (experiment.status !== "active") {
        return res.status(400).json({ error: `Cannot complete experiment with status '${experiment.status}'` });
      }

      const results = await db.select()
        .from(experimentResults)
        .where(eq(experimentResults.experimentId, id));

      const totalVisits = results.reduce((s, r) => s + (r.visits || 0), 0);
      const totalConversions = results.reduce((s, r) => s + (r.conversions || 0), 0);
      const totalSpend = results.reduce((s, r) => s + (r.spend || 0), 0);
      const totalRevenue = results.reduce((s, r) => s + (r.revenue || 0), 0);
      const overallCR = totalVisits > 0 ? totalConversions / totalVisits : 0;
      const overallCPA = totalConversions > 0 ? totalSpend / totalConversions : 0;
      const overallROAS = totalSpend > 0 ? totalRevenue / totalSpend : 0;

      const autoInsights: { insightType: string; title: string; description: string; confidence: number; dataPoints: any }[] = [];

      autoInsights.push({
        insightType: "learning",
        title: `Eksperiment '${experiment.name}' fullført`,
        description: `Totalt: ${totalVisits} besøk, ${totalConversions} konverteringer (${(overallCR * 100).toFixed(2)}% CR), CPA ${overallCPA.toFixed(0)} kr, ROAS ${overallROAS.toFixed(2)}x. Spend: ${totalSpend} kr, Revenue: ${totalRevenue} kr.`,
        confidence: 0.9,
        dataPoints: { totalVisits, totalConversions, totalSpend, totalRevenue, overallCR, overallCPA, overallROAS },
      });

      if (experiment.goalMetric && experiment.goalTarget) {
        let actualValue = 0;
        if (experiment.goalMetric === "conversion_rate") actualValue = overallCR;
        else if (experiment.goalMetric === "cpa") actualValue = overallCPA;
        else if (experiment.goalMetric === "roas") actualValue = overallROAS;
        else if (experiment.goalMetric === "revenue") actualValue = totalRevenue;

        const hitGoal = experiment.goalMetric === "cpa"
          ? actualValue <= experiment.goalTarget
          : actualValue >= experiment.goalTarget;

        autoInsights.push({
          insightType: hitGoal ? "winner" : "loser",
          title: hitGoal ? `Mål nådd: ${experiment.goalMetric}` : `Mål ikke nådd: ${experiment.goalMetric}`,
          description: `Mål: ${experiment.goalTarget}, Resultat: ${actualValue.toFixed(2)}`,
          confidence: totalConversions >= 30 ? 0.95 : totalConversions >= 10 ? 0.7 : 0.4,
          dataPoints: { goalMetric: experiment.goalMetric, goalTarget: experiment.goalTarget, actualValue, hitGoal },
        });
      }

      const byLandingPage: Record<string, { visits: number; conversions: number }> = {};
      for (const r of results) {
        const lp = r.landingPage || "unknown";
        if (!byLandingPage[lp]) byLandingPage[lp] = { visits: 0, conversions: 0 };
        byLandingPage[lp].visits += r.visits || 0;
        byLandingPage[lp].conversions += r.conversions || 0;
      }
      const lpEntries = Object.entries(byLandingPage).filter(([, v]) => v.visits >= 10);
      if (lpEntries.length >= 2) {
        const sorted = lpEntries.sort((a, b) => (b[1].conversions / b[1].visits) - (a[1].conversions / a[1].visits));
        const best = sorted[0];
        const worst = sorted[sorted.length - 1];
        autoInsights.push({
          insightType: "opportunity",
          title: `Beste landingsside: ${best[0]}`,
          description: `${best[0]}: ${((best[1].conversions / best[1].visits) * 100).toFixed(2)}% CR vs ${worst[0]}: ${((worst[1].conversions / worst[1].visits) * 100).toFixed(2)}% CR`,
          confidence: 0.7,
          dataPoints: { best: { page: best[0], ...best[1] }, worst: { page: worst[0], ...worst[1] } },
        });
      }

      for (const insight of autoInsights) {
        await db.insert(experimentInsights).values({
          experimentId: id,
          ...insight,
        });
      }

      const [updated] = await db.update(marketingExperiments)
        .set({
          status: "completed",
          endDate: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(marketingExperiments.id, id))
        .returning();

      const allInsights = await db.select()
        .from(experimentInsights)
        .where(eq(experimentInsights.experimentId, id));

      res.json({ ...updated, insights: allInsights });
    } catch (error) {
      console.error("Complete experiment error:", error);
      res.status(500).json({ error: "Could not complete experiment" });
    }
  });

  app.get("/api/admin/experiments/:id/utm-links", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, id));
      if (!experiment) {
        return res.status(404).json({ error: "Experiment not found" });
      }

      const baseUrl = process.env.BASE_URL || "https://betakaroten.plus";
      const landingPages = experiment.landingPages?.length ? experiment.landingPages : ["/"];
      const platforms = experiment.platforms?.length ? experiment.platforms : ["meta"];
      const adTypes = experiment.adTypes?.length ? experiment.adTypes : ["standard"];

      const links: { landingPage: string; platform: string; adType: string; url: string }[] = [];
      for (const lp of landingPages) {
        for (const platform of platforms) {
          for (const adType of adTypes) {
            const params = new URLSearchParams({
              utm_source: platform,
              utm_medium: "paid",
              utm_campaign: experiment.utmCampaign || "",
              utm_content: adType,
            });
            links.push({
              landingPage: lp,
              platform,
              adType,
              url: `${baseUrl}${lp}?${params.toString()}`,
            });
          }
        }
      }

      res.json({ experimentId: id, utmCampaign: experiment.utmCampaign, links });
    } catch (error) {
      console.error("UTM links error:", error);
      res.status(500).json({ error: "Could not generate UTM links" });
    }
  });

  app.post("/api/admin/experiments/:id/results", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, id));
      if (!experiment) {
        return res.status(404).json({ error: "Experiment not found" });
      }
      const body = insertExperimentResultSchema.parse({ ...req.body, experimentId: id });
      const [result] = await db.insert(experimentResults)
        .values(body)
        .returning();
      res.status(201).json(result);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      console.error("Add result error:", error);
      res.status(500).json({ error: "Could not add result" });
    }
  });

  app.post("/api/admin/experiments/:id/insights", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const body = insertExperimentInsightSchema.parse({ ...req.body, experimentId: id });
      const [insight] = await db.insert(experimentInsights)
        .values(body)
        .returning();
      res.status(201).json(insight);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      console.error("Add insight error:", error);
      res.status(500).json({ error: "Could not add insight" });
    }
  });
}
