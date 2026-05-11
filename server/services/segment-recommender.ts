// Task #2000 (S-4) — Orb-drevet segment-anbefaler basert på ML-felter
// (visitor_cluster, conversion_probability) på kunde-graphen.

import { db } from "../db";
import { customers } from "@shared/schema";
import { sql } from "drizzle-orm";
import { runTemplate } from "./ai-prompts-store";

// Test-override-hook (samme mønster som `__setLowStockReportSendEmailOverride`).
// Holdes private og settes kun fra enhetstester slik at vi kan kjøre
// `recommendSegmentsFromMl` / `suggestSegmentName` uten et levende
// OpenAI-kall. `null` resetter til ekte `runTemplate`.
let runTemplateImpl: typeof runTemplate = runTemplate;
export function __setRunTemplateForTests(impl: typeof runTemplate | null): void {
  runTemplateImpl = impl ?? runTemplate;
}

export type SegmentRecommendation = {
  name: string;
  description: string;
  rules: unknown;
  rationale: string;
};

async function getClusterDistribution(): Promise<Array<{ cluster: number; count: number }>> {
  const rows = await db.execute(sql`
    SELECT visitor_cluster::int AS cluster, COUNT(*)::int AS count
    FROM customers
    WHERE visitor_cluster IS NOT NULL
    GROUP BY visitor_cluster
    ORDER BY count DESC
    LIMIT 20
  `);
  return (rows.rows as any[]).map((r) => ({ cluster: Number(r.cluster), count: Number(r.count) }));
}

async function getProbPercentiles(): Promise<{ p25: number; p50: number; p75: number; p90: number }> {
  const rows = await db.execute(sql`
    SELECT
      percentile_cont(0.25) WITHIN GROUP (ORDER BY conversion_probability) AS p25,
      percentile_cont(0.50) WITHIN GROUP (ORDER BY conversion_probability) AS p50,
      percentile_cont(0.75) WITHIN GROUP (ORDER BY conversion_probability) AS p75,
      percentile_cont(0.90) WITHIN GROUP (ORDER BY conversion_probability) AS p90
    FROM customers
    WHERE conversion_probability IS NOT NULL
  `);
  const r: any = rows.rows?.[0] ?? {};
  return {
    p25: Number(r.p25) || 0,
    p50: Number(r.p50) || 0,
    p75: Number(r.p75) || 0,
    p90: Number(r.p90) || 0,
  };
}

async function getTotalCustomers(): Promise<number> {
  const rows = await db.execute(sql`SELECT COUNT(*)::int AS c FROM customers`);
  return Number((rows.rows as any[])[0]?.c ?? 0);
}

export async function recommendSegmentsFromMl(): Promise<SegmentRecommendation[]> {
  const [clusterDistribution, probPercentiles, totalCustomers] = await Promise.all([
    getClusterDistribution(),
    getProbPercentiles(),
    getTotalCustomers(),
  ]);

  if (totalCustomers === 0 || clusterDistribution.length === 0) {
    return [];
  }

  const result = await runTemplateImpl({
    key: "segment_recommend_from_ml",
    variables: {
      clusterDistribution: JSON.stringify(clusterDistribution),
      probPercentiles: JSON.stringify(probPercentiles),
      totalCustomers: String(totalCustomers),
    },
    expectJson: true,
  });

  if (!result.parsed) return [];
  const parsed = result.parsed as { recommendations?: SegmentRecommendation[] };
  return Array.isArray(parsed.recommendations) ? parsed.recommendations.slice(0, 5) : [];
}

export async function suggestSegmentName(rules: unknown, memberCount: number): Promise<{ name: string; description: string } | null> {
  const result = await runTemplateImpl({
    key: "segment_suggest_name",
    variables: {
      rules: JSON.stringify(rules),
      memberCount: String(memberCount),
    },
    expectJson: true,
  });
  if (!result.parsed) return null;
  const parsed = result.parsed as { name?: string; description?: string };
  if (!parsed.name) return null;
  return {
    name: String(parsed.name).slice(0, 80),
    description: String(parsed.description ?? "").slice(0, 240),
  };
}
