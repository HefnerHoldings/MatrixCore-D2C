import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { hypothesisPerformance, dropoutProfiles, visitorClusters } from "@shared/schema";
import { eq, desc, sql, and, isNull } from "drizzle-orm";

export function registerHypothesisRoutes(app: Express) {
  app.get("/api/admin/hypothesis/performance", requireAdmin, async (_req, res) => {
    try {
      const results = await db
        .select()
        .from(hypothesisPerformance)
        .where(isNull(hypothesisPerformance.clusterId))
        .orderBy(desc(hypothesisPerformance.totalHypotheses));

      res.json(results);
    } catch (error) {
      console.error("[hypothesis] Performance error:", error);
      res.status(500).json({ error: "Kunne ikke hente hypotese-ytelse" });
    }
  });

  app.get("/api/admin/hypothesis/triggers", requireAdmin, async (_req, res) => {
    try {
      const results = await db.execute(sql`
        SELECT
          hypothesis_category,
          funnel_stage_reached,
          device_type,
          exit_page,
          COUNT(*) as total,
          COUNT(CASE WHEN treatment_delivered IS NOT NULL THEN 1 END) as treated,
          COUNT(CASE WHEN converted = true THEN 1 END) as converted_count,
          COUNT(CASE WHEN returned = true THEN 1 END) as returned_count,
          COUNT(CASE WHEN converted = true THEN 1 END)::float / NULLIF(COUNT(CASE WHEN treatment_delivered IS NOT NULL THEN 1 END), 0) as conversion_rate,
          AVG(hypothesis_confidence) as avg_confidence,
          AVG(max_scroll_depth) as avg_scroll,
          AVG(total_time_ms) as avg_time_ms
        FROM dropout_profiles
        WHERE hypothesis_category IS NOT NULL
        GROUP BY hypothesis_category, funnel_stage_reached, device_type, exit_page
        HAVING COUNT(*) >= 2
        ORDER BY total DESC
        LIMIT 100
      `);

      const rows = (results.rows || results) as any[];
      res.json(rows.map(r => ({
        hypothesisCategory: r.hypothesis_category,
        funnelStage: r.funnel_stage_reached,
        deviceType: r.device_type,
        exitPage: r.exit_page,
        total: parseInt(r.total),
        treated: parseInt(r.treated),
        converted: parseInt(r.converted_count),
        returned: parseInt(r.returned_count),
        conversionRate: r.conversion_rate ? parseFloat(r.conversion_rate) : 0,
        avgConfidence: r.avg_confidence ? parseFloat(r.avg_confidence) : 0,
        avgScroll: r.avg_scroll ? Math.round(parseFloat(r.avg_scroll)) : 0,
        avgTimeMs: r.avg_time_ms ? Math.round(parseFloat(r.avg_time_ms)) : 0,
      })));
    } catch (error) {
      console.error("[hypothesis] Triggers error:", error);
      res.status(500).json({ error: "Kunne ikke hente trigger-mønstre" });
    }
  });

  app.get("/api/admin/hypothesis/timeline", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const since = new Date(Date.now() - days * 86400000);

      const results = await db.execute(sql`
        SELECT
          DATE_TRUNC('day', created_at) as day,
          hypothesis_category,
          COUNT(*) as total,
          COUNT(CASE WHEN treatment_delivered IS NOT NULL THEN 1 END) as treated,
          COUNT(CASE WHEN returned = true THEN 1 END) as returned_count,
          COUNT(CASE WHEN converted = true THEN 1 END) as converted_count,
          COUNT(CASE WHEN hypothesis_confirmed = true THEN 1 END) as confirmed_count,
          COUNT(CASE WHEN converted = true THEN 1 END)::float / NULLIF(COUNT(CASE WHEN treatment_delivered IS NOT NULL THEN 1 END), 0) as daily_conv_rate
        FROM dropout_profiles
        WHERE created_at >= ${since}
        GROUP BY DATE_TRUNC('day', created_at), hypothesis_category
        ORDER BY day ASC, hypothesis_category
      `);

      const rows = (results.rows || results) as any[];
      res.json(rows.map(r => ({
        day: r.day,
        hypothesisCategory: r.hypothesis_category,
        total: parseInt(r.total),
        treated: parseInt(r.treated),
        returned: parseInt(r.returned_count),
        converted: parseInt(r.converted_count),
        confirmed: parseInt(r.confirmed_count),
        conversionRate: r.daily_conv_rate ? parseFloat(r.daily_conv_rate) : 0,
      })));
    } catch (error) {
      console.error("[hypothesis] Timeline error:", error);
      res.status(500).json({ error: "Kunne ikke hente tidslinje" });
    }
  });

  app.get("/api/admin/hypothesis/by-cluster/:clusterId", requireAdmin, async (req, res) => {
    try {
      const clusterId = parseInt(req.params.clusterId);
      if (isNaN(clusterId)) return res.status(400).json({ error: "Ugyldig cluster ID" });

      const perfResults = await db
        .select()
        .from(hypothesisPerformance)
        .where(eq(hypothesisPerformance.clusterId, clusterId))
        .orderBy(desc(hypothesisPerformance.totalHypotheses));

      const profileStats = await db.execute(sql`
        SELECT
          hypothesis_category,
          COUNT(*) as total,
          COUNT(CASE WHEN treatment_delivered IS NOT NULL THEN 1 END) as treated,
          COUNT(CASE WHEN returned = true THEN 1 END) as returned_count,
          COUNT(CASE WHEN converted = true THEN 1 END) as converted_count,
          COUNT(CASE WHEN hypothesis_confirmed = true THEN 1 END) as confirmed_count,
          AVG(hypothesis_confidence) as avg_confidence
        FROM dropout_profiles
        WHERE visitor_cluster = ${clusterId}
        GROUP BY hypothesis_category
        ORDER BY total DESC
      `);

      const cluster = await db
        .select()
        .from(visitorClusters)
        .where(eq(visitorClusters.clusterId, clusterId))
        .limit(1);

      const profileRows = (profileStats.rows || profileStats) as any[];

      res.json({
        clusterId,
        cluster: cluster[0] || null,
        performance: perfResults,
        distribution: profileRows.map(r => ({
          category: r.hypothesis_category,
          total: parseInt(r.total),
          treated: parseInt(r.treated),
          returned: parseInt(r.returned_count),
          converted: parseInt(r.converted_count),
          confirmed: parseInt(r.confirmed_count),
          avgConfidence: r.avg_confidence ? parseFloat(r.avg_confidence) : 0,
        })),
      });
    } catch (error) {
      console.error("[hypothesis] By-cluster error:", error);
      res.status(500).json({ error: "Kunne ikke hente data for kluster" });
    }
  });

  app.get("/api/admin/hypothesis/matrix", requireAdmin, async (_req, res) => {
    try {
      const results = await db.execute(sql`
        SELECT
          dp.visitor_cluster as cluster_id,
          COALESCE(vc.cluster_name, 'Ukjent') as cluster_name,
          dp.hypothesis_category,
          COUNT(*) as total,
          COUNT(CASE WHEN dp.treatment_delivered IS NOT NULL THEN 1 END) as treated,
          COUNT(CASE WHEN dp.converted = true THEN 1 END) as converted_count,
          COUNT(CASE WHEN dp.converted = true THEN 1 END)::float / NULLIF(COUNT(CASE WHEN dp.treatment_delivered IS NOT NULL THEN 1 END), 0) as conversion_rate,
          MODE() WITHIN GROUP (ORDER BY dp.recommended_treatment) as most_common_treatment,
          MODE() WITHIN GROUP (ORDER BY dp.treatment_platform) as most_common_platform
        FROM dropout_profiles dp
        LEFT JOIN visitor_clusters vc ON vc.cluster_id = dp.visitor_cluster
        WHERE dp.visitor_cluster IS NOT NULL AND dp.hypothesis_category IS NOT NULL
        GROUP BY dp.visitor_cluster, vc.cluster_name, dp.hypothesis_category
        ORDER BY dp.visitor_cluster, dp.hypothesis_category
      `);

      const rows = (results.rows || results) as any[];

      const categories = Array.from(new Set(rows.map((r: any) => r.hypothesis_category)));
      const clusterMap = new Map<number, { id: number; name: string }>();
      for (const r of rows as any[]) {
        if (!clusterMap.has(r.cluster_id)) {
          clusterMap.set(r.cluster_id, { id: r.cluster_id, name: r.cluster_name });
        }
      }
      const clusters = Array.from(clusterMap.values());

      const cells: Record<string, any> = {};
      for (const r of rows as any[]) {
        const key = `${r.cluster_id}_${r.hypothesis_category}`;
        cells[key] = {
          clusterId: r.cluster_id,
          clusterName: r.cluster_name,
          category: r.hypothesis_category,
          total: parseInt(r.total),
          treated: parseInt(r.treated),
          converted: parseInt(r.converted_count),
          conversionRate: r.conversion_rate ? parseFloat(r.conversion_rate) : 0,
          bestTreatment: r.most_common_treatment,
          bestPlatform: r.most_common_platform,
        };
      }

      res.json({ categories, clusters, cells });
    } catch (error) {
      console.error("[hypothesis] Matrix error:", error);
      res.status(500).json({ error: "Kunne ikke hente kryssmatrise" });
    }
  });
}
