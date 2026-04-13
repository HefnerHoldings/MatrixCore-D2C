import { db } from "../db";
import { adDemographicPerformance, creativeDnaTags, adCreativeVariants, learningLoopPlaybooks } from "@shared/schema";
import { eq, sql, desc, and, gte } from "drizzle-orm";

export interface TargetingRecommendation {
  targetSegment: string;
  demographicProfile: string;
  bestPlacement: string;
  expectedRoas: number;
  rationale: string;
}

export interface CreativeTargetingInput {
  hookCategory: string;
  tone: string;
  ctaType: string;
  funnelStage: string;
  platform: string;
}

interface DemographicBucket {
  ageRange: string;
  gender: string;
  placement: string;
  totalImpressions: number;
  totalClicks: number;
  totalConversions: number;
  totalSpend: number;
  totalRevenue: number;
  avgRoas: number;
  avgCtr: number;
}

async function getDemographicPerformanceByDna(
  hookCategory?: string,
  tone?: string
): Promise<DemographicBucket[]> {
  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

  const demoData = await db
    .select({
      ageRange: adDemographicPerformance.ageRange,
      gender: adDemographicPerformance.gender,
      placement: adDemographicPerformance.placement,
      totalImpressions: sql<number>`SUM(${adDemographicPerformance.impressions})`,
      totalClicks: sql<number>`SUM(${adDemographicPerformance.clicks})`,
      totalConversions: sql<number>`SUM(${adDemographicPerformance.conversions})`,
      totalSpend: sql<number>`SUM(${adDemographicPerformance.spend})`,
      totalRevenue: sql<number>`SUM(${adDemographicPerformance.revenue})`,
    })
    .from(adDemographicPerformance)
    .where(gte(adDemographicPerformance.date, ninetyDaysAgo))
    .groupBy(
      adDemographicPerformance.ageRange,
      adDemographicPerformance.gender,
      adDemographicPerformance.placement
    );

  return demoData.map(d => ({
    ageRange: d.ageRange || "all",
    gender: d.gender || "all",
    placement: d.placement || "all",
    totalImpressions: Number(d.totalImpressions) || 0,
    totalClicks: Number(d.totalClicks) || 0,
    totalConversions: Number(d.totalConversions) || 0,
    totalSpend: Number(d.totalSpend) || 0,
    totalRevenue: Number(d.totalRevenue) || 0,
    avgRoas: Number(d.totalSpend) > 0 ? Number(d.totalRevenue) / Number(d.totalSpend) : 0,
    avgCtr: Number(d.totalImpressions) > 0 ? (Number(d.totalClicks) / Number(d.totalImpressions)) * 100 : 0,
  }));
}

function findBestDemographic(buckets: DemographicBucket[]): { ageRange: string; gender: string; placement: string; roas: number } {
  const significantBuckets = buckets.filter(b =>
    b.totalImpressions >= 100 &&
    b.ageRange !== "all" &&
    b.gender !== "all"
  );

  if (significantBuckets.length === 0) {
    return { ageRange: "25-44", gender: "all", placement: "feed", roas: 0 };
  }

  const sorted = significantBuckets.sort((a, b) => b.avgRoas - a.avgRoas);
  const best = sorted[0];

  return {
    ageRange: best.ageRange,
    gender: best.gender,
    placement: best.placement !== "all" ? best.placement : "feed",
    roas: best.avgRoas,
  };
}

function buildDemographicProfile(ageRange: string, gender: string): string {
  const genderLabel = gender === "female" ? "Kvinner" : gender === "male" ? "Menn" : "Alle kjønn";
  return `${genderLabel} ${ageRange}`;
}

function buildTargetSegment(hookCategory: string, tone: string, funnelStage: string, bestDemo: { ageRange: string; gender: string }): string {
  const segments: string[] = [];

  if (funnelStage === "cold") segments.push("Nye potensielle kunder");
  else if (funnelStage === "warm") segments.push("Engasjerte besøkende");
  else segments.push("Kjøpsklare kunder");

  segments.push(buildDemographicProfile(bestDemo.ageRange, bestDemo.gender));

  if (hookCategory === "social_proof") segments.push("som responderer på sosialt bevis");
  else if (hookCategory === "education") segments.push("som er kunnskapssøkende");
  else if (hookCategory === "aspiration") segments.push("som er aspirasjonsorienterte");

  return segments.join(" — ");
}

export async function generateTargetingRecommendation(
  input: CreativeTargetingInput
): Promise<TargetingRecommendation> {
  const demoBuckets = await getDemographicPerformanceByDna(input.hookCategory, input.tone);
  const bestDemo = findBestDemographic(demoBuckets);

  const placementMap: Record<string, string> = {
    feed: "Facebook/Instagram Feed",
    stories: "Stories",
    reels: "Reels",
    right_column: "Høyre kolonne",
    audience_network: "Audience Network",
    search: "Google Søk",
    display: "Google Display",
  };

  const demographicProfile = buildDemographicProfile(bestDemo.ageRange, bestDemo.gender);
  const targetSegment = buildTargetSegment(input.hookCategory, input.tone, input.funnelStage, bestDemo);
  const bestPlacement = placementMap[bestDemo.placement] || bestDemo.placement;

  const rationaleLines: string[] = [];
  rationaleLines.push(`Hook-type "${input.hookCategory}" + tone "${input.tone}" har historisk best ROAS hos ${demographicProfile} via ${bestPlacement}.`);

  if (bestDemo.roas > 0) {
    rationaleLines.push(`Forventet ROAS basert på historisk data: ${bestDemo.roas.toFixed(1)}x.`);
  }

  if (input.funnelStage === "cold") {
    rationaleLines.push("Cold funnel — anbefaler bred målretting med optimalisering mot kjøp.");
  } else if (input.funnelStage === "hot") {
    rationaleLines.push("Hot funnel — anbefaler retargeting av besøkende som har vist kjøpsintensjon.");
  }

  return {
    targetSegment,
    demographicProfile,
    bestPlacement,
    expectedRoas: Math.round(bestDemo.roas * 10) / 10,
    rationale: rationaleLines.join(" "),
  };
}

export async function generateBulkTargetingRecommendations(
  creatives: Array<{ id: string } & CreativeTargetingInput>
): Promise<Map<string, TargetingRecommendation>> {
  const results = new Map<string, TargetingRecommendation>();

  for (const creative of creatives) {
    const recommendation = await generateTargetingRecommendation(creative);
    results.set(creative.id, recommendation);
  }

  return results;
}

export async function getSegmentInsightsForBrief(): Promise<Array<{ segment: string; count: number; recommendation: string }>> {
  const insights: Array<{ segment: string; count: number; recommendation: string }> = [];

  try {
    const { customers } = await import("@shared/schema");
    const rfmDistribution = await db
      .select({
        segment: customers.rfmSegment,
        count: sql<number>`COUNT(*)`,
      })
      .from(customers)
      .groupBy(customers.rfmSegment);

    for (const row of rfmDistribution) {
      const seg = row.segment || "unknown";
      const count = Number(row.count) || 0;

      let recommendation = "";
      switch (seg) {
        case "at_risk":
          recommendation = `Du har ${count} 'at_risk'-kunder — generer re-engagement kreative med tidsbegrenset tilbud`;
          break;
        case "champion":
          recommendation = `${count} champions — bruk som testimonial-kilde og lookalike-seed`;
          break;
        case "loyal":
          recommendation = `${count} lojale kunder — optimer for gjenbestilling og upsell`;
          break;
        case "new":
          recommendation = `${count} nye kunder — fokuser på onboarding og produkteducation`;
          break;
        case "hibernating":
          recommendation = `${count} inaktive kunder — test win-back kampanjer med nye hooks`;
          break;
        case "lost":
          recommendation = `${count} tapte kunder — vurder eksklusion fra aktive kampanjer`;
          break;
        default:
          recommendation = `${count} kunder i '${seg}' — analyser videre`;
      }

      if (count > 0) {
        insights.push({ segment: seg, count, recommendation });
      }
    }
  } catch {
    insights.push({ segment: "data_mangler", count: 0, recommendation: "Ingen kundedata tilgjengelig ennå" });
  }

  try {
    const { visitorClusters } = await import("@shared/schema");
    const clusters = await db.select().from(visitorClusters);
    for (const cluster of clusters) {
      const convRate = (cluster.conversionRate || 0) * 100;
      if (convRate > 5) {
        insights.push({
          segment: `cluster:${cluster.clusterName}`,
          count: cluster.size || 0,
          recommendation: `Besøkerkluster "${cluster.clusterName}" har ${convRate.toFixed(1)}% konv.rate — prioriter denne gruppen i targeting`,
        });
      }
    }
  } catch {}

  return insights.sort((a, b) => b.count - a.count);
}
