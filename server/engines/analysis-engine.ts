import { db } from "../db";
import { eq, and, inArray } from "drizzle-orm";
import {
  adCreativeVariants, adPerformanceSnapshots, creativeDnaTags, adCreatives,
  type AdCreativeVariant, type CreativeDnaTag,
} from "@shared/schema";

export interface PerformanceMetrics {
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  revenue: number;
  roas: number;
  ctr: number;
  cpa: number;
}

export interface PatternResult {
  pattern: string;
  score: number;
  occurrences: number;
}

export interface DimensionPerformance {
  impressions: number;
  clicks: number;
  conversions: number;
  roas: number;
  ctr: number;
}

export interface AnalysisResult {
  winningPatterns: PatternResult[];
  losingPatterns: PatternResult[];
  hookPerformance: Record<string, DimensionPerformance>;
  ctaPerformance: Record<string, DimensionPerformance>;
  visualPatternPerformance: Record<string, DimensionPerformance>;
  nextTestRecommendations: Array<{ recommendation: string; rationale: string; priority: string }>;
  summary: string;
  variantsAnalyzed: number;
}

function extractHookFromText(text: string): string {
  if (!text) return "unknown";
  const firstSentence = text.split(/[.!?]/)[0]?.trim() || "";
  if (firstSentence.length > 80) return firstSentence.substring(0, 80);
  return firstSentence || "unknown";
}

function classifyTone(text: string): string {
  if (!text) return "neutral";
  const lower = text.toLowerCase();
  if (/gratis|tilbud|spar|rabatt|kun/.test(lower)) return "promotional";
  if (/visste du|forskning|studie|bevist/.test(lower)) return "educational";
  if (/drøm|føl|opplev|fantastisk/.test(lower)) return "emotional";
  if (/prøv nå|bestill|kjøp|start/.test(lower)) return "direct";
  if (/problem|løsning|sliter|plage/.test(lower)) return "problem_solution";
  return "neutral";
}

function classifyVisualPattern(variant: AdCreativeVariant): string {
  if (variant.imageUrl) {
    if (variant.imageUrl.includes("lifestyle")) return "lifestyle";
    if (variant.imageUrl.includes("product")) return "product_shot";
    if (variant.imageUrl.includes("ugc")) return "ugc_style";
  }
  return "standard";
}

export async function mapPerformanceToDNA(
  variantIds: string[],
  productSlug?: string
): Promise<CreativeDnaTag[]> {
  const variants = await db.select().from(adCreativeVariants)
    .where(inArray(adCreativeVariants.id, variantIds));

  const creativeIds = [...new Set(variants.map(v => v.creativeId))];
  const creatives = creativeIds.length > 0
    ? await db.select().from(adCreatives).where(inArray(adCreatives.id, creativeIds))
    : [];
  const creativeMap = new Map(creatives.map(c => [c.id, c]));

  const tags: CreativeDnaTag[] = [];

  for (const variant of variants) {
    const existing = await db.select().from(creativeDnaTags)
      .where(eq(creativeDnaTags.variantId, variant.id));

    if (existing.length > 0) {
      tags.push(...existing);
      continue;
    }

    const creative = creativeMap.get(variant.creativeId);
    const fullText = [variant.primaryText, variant.headline, variant.description].filter(Boolean).join(" ");

    const dnaData = {
      variantId: variant.id,
      campaignId: variant.campaignId,
      hook: extractHookFromText(variant.primaryText || variant.headline || ""),
      trigger: classifyTone(fullText),
      cta: variant.callToAction || "SHOP_NOW",
      tone: classifyTone(fullText),
      visualPattern: classifyVisualPattern(variant),
      copyFramework: creative?.copyFramework || null,
      angleType: null as string | null,
      audienceSegment: null as string | null,
      productSlug: productSlug || null,
    };

    const [inserted] = await db.insert(creativeDnaTags).values(dnaData).returning();
    tags.push(inserted);
  }

  return tags;
}

export async function detectWinningPatterns(
  variants: AdCreativeVariant[],
  dnaTags: CreativeDnaTag[]
): Promise<PatternResult[]> {
  const dnaMap = new Map(dnaTags.map(t => [t.variantId, t]));
  const patterns = new Map<string, { totalRoas: number; totalCtr: number; count: number }>();

  for (const v of variants) {
    const roas = parseFloat(v.roas || "0");
    const ctr = parseFloat(v.ctr || "0");
    if (roas <= 0 && ctr <= 0) continue;

    const dna = dnaMap.get(v.id);
    if (!dna) continue;

    const dims = [
      dna.hook ? `hook:${dna.hook}` : null,
      dna.tone ? `tone:${dna.tone}` : null,
      dna.cta ? `cta:${dna.cta}` : null,
      dna.visualPattern ? `visual:${dna.visualPattern}` : null,
      dna.copyFramework ? `framework:${dna.copyFramework}` : null,
    ].filter(Boolean) as string[];

    for (const dim of dims) {
      const existing = patterns.get(dim) || { totalRoas: 0, totalCtr: 0, count: 0 };
      existing.totalRoas += roas;
      existing.totalCtr += ctr;
      existing.count++;
      patterns.set(dim, existing);
    }
  }

  const avgRoas = variants.reduce((s, v) => s + parseFloat(v.roas || "0"), 0) / Math.max(variants.length, 1);

  const results: PatternResult[] = [];
  for (const [pattern, data] of patterns) {
    const avgPatternRoas = data.totalRoas / data.count;
    if (avgPatternRoas > avgRoas * 1.1 && data.count >= 2) {
      results.push({
        pattern,
        score: Math.round((avgPatternRoas / Math.max(avgRoas, 0.01)) * 100),
        occurrences: data.count,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 20);
}

export async function detectFailurePatterns(
  variants: AdCreativeVariant[],
  dnaTags: CreativeDnaTag[]
): Promise<PatternResult[]> {
  const dnaMap = new Map(dnaTags.map(t => [t.variantId, t]));
  const patterns = new Map<string, { totalRoas: number; totalCtr: number; count: number; totalSpend: number }>();

  for (const v of variants) {
    const spend = v.spend || 0;
    if (spend < 100) continue;

    const roas = parseFloat(v.roas || "0");
    const dna = dnaMap.get(v.id);
    if (!dna) continue;

    const dims = [
      dna.hook ? `hook:${dna.hook}` : null,
      dna.tone ? `tone:${dna.tone}` : null,
      dna.cta ? `cta:${dna.cta}` : null,
      dna.visualPattern ? `visual:${dna.visualPattern}` : null,
    ].filter(Boolean) as string[];

    for (const dim of dims) {
      const existing = patterns.get(dim) || { totalRoas: 0, totalCtr: 0, count: 0, totalSpend: 0 };
      existing.totalRoas += roas;
      existing.totalCtr += parseFloat(v.ctr || "0");
      existing.count++;
      existing.totalSpend += spend;
      patterns.set(dim, existing);
    }
  }

  const results: PatternResult[] = [];
  for (const [pattern, data] of patterns) {
    const avgPatternRoas = data.totalRoas / data.count;
    if (avgPatternRoas < 1.0 && data.count >= 2 && data.totalSpend > 200) {
      results.push({
        pattern,
        score: Math.round((1 - avgPatternRoas) * 100),
        occurrences: data.count,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 20);
}

function buildDimensionPerformance(
  variants: AdCreativeVariant[],
  dnaTags: CreativeDnaTag[],
  dimension: keyof CreativeDnaTag
): Record<string, DimensionPerformance> {
  const dnaMap = new Map(dnaTags.map(t => [t.variantId, t]));
  const buckets = new Map<string, { impressions: number; clicks: number; conversions: number; revenue: number; spend: number; count: number }>();

  for (const v of variants) {
    const dna = dnaMap.get(v.id);
    if (!dna) continue;
    const key = (dna[dimension] as string) || "unknown";

    const existing = buckets.get(key) || { impressions: 0, clicks: 0, conversions: 0, revenue: 0, spend: 0, count: 0 };
    existing.impressions += v.impressions || 0;
    existing.clicks += v.clicks || 0;
    existing.conversions += v.conversions || 0;
    existing.revenue += v.revenue || 0;
    existing.spend += v.spend || 0;
    existing.count++;
    buckets.set(key, existing);
  }

  const result: Record<string, DimensionPerformance> = {};
  for (const [key, data] of buckets) {
    result[key] = {
      impressions: data.impressions,
      clicks: data.clicks,
      conversions: data.conversions,
      roas: data.spend > 0 ? Math.round((data.revenue / data.spend) * 100) / 100 : 0,
      ctr: data.impressions > 0 ? Math.round((data.clicks / data.impressions) * 10000) / 100 : 0,
    };
  }
  return result;
}

export async function recommendNextTests(
  winningPatterns: PatternResult[],
  losingPatterns: PatternResult[],
  hookPerformance: Record<string, DimensionPerformance>,
  ctaPerformance: Record<string, DimensionPerformance>
): Promise<Array<{ recommendation: string; rationale: string; priority: string }>> {
  const recommendations: Array<{ recommendation: string; rationale: string; priority: string }> = [];

  const sortedHooks = Object.entries(hookPerformance)
    .filter(([k]) => k !== "unknown")
    .sort((a, b) => b[1].roas - a[1].roas);

  if (sortedHooks.length > 0) {
    const bestHook = sortedHooks[0];
    recommendations.push({
      recommendation: `Test varianter med hook "${bestHook[0]}" i kombinasjon med andre CTAer`,
      rationale: `Hook "${bestHook[0]}" har best ROAS (${bestHook[1].roas}x) med ${bestHook[1].conversions} konverteringer`,
      priority: "high",
    });
  }

  const sortedCtas = Object.entries(ctaPerformance)
    .filter(([k]) => k !== "unknown")
    .sort((a, b) => b[1].ctr - a[1].ctr);

  if (sortedCtas.length > 1) {
    const bestCta = sortedCtas[0];
    const worstCta = sortedCtas[sortedCtas.length - 1];
    recommendations.push({
      recommendation: `Bytt CTA fra "${worstCta[0]}" til "${bestCta[0]}" på svakeste varianter`,
      rationale: `"${bestCta[0]}" har CTR ${bestCta[1].ctr}% vs "${worstCta[0]}" med ${worstCta[1].ctr}%`,
      priority: "medium",
    });
  }

  for (const wp of winningPatterns.slice(0, 3)) {
    const [type, value] = wp.pattern.split(":");
    if (type === "tone") {
      recommendations.push({
        recommendation: `Lag flere varianter med "${value}" tone — denne tonen overpresterer`,
        rationale: `Score ${wp.score} basert på ${wp.occurrences} varianter`,
        priority: "medium",
      });
    }
  }

  for (const lp of losingPatterns.slice(0, 2)) {
    recommendations.push({
      recommendation: `Unngå mønsteret "${lp.pattern}" i fremtidige varianter`,
      rationale: `Underpresterer med score ${lp.score} på ${lp.occurrences} varianter`,
      priority: "high",
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      recommendation: "Samle mer data — for få varianter med tilstrekkelig ytelse for å gi anbefalinger",
      rationale: "Minst 2 varianter per mønster kreves for pålitelige anbefalinger",
      priority: "low",
    });
  }

  return recommendations;
}

export async function runReadOnlyAnalysis(): Promise<AnalysisResult> {
  const variants = await db.select().from(adCreativeVariants);

  if (variants.length === 0) {
    return {
      winningPatterns: [],
      losingPatterns: [],
      hookPerformance: {},
      ctaPerformance: {},
      visualPatternPerformance: {},
      nextTestRecommendations: [],
      summary: "Ingen data tilgjengelig for analyse.",
      variantsAnalyzed: 0,
    };
  }

  const existingTags = await db.select().from(creativeDnaTags);
  const variantIds = variants.map(v => v.id);
  const relevantTags = existingTags.filter(t => variantIds.includes(t.variantId));

  const winningPatterns = await detectWinningPatterns(variants, relevantTags);
  const losingPatterns = await detectFailurePatterns(variants, relevantTags);
  const hookPerformance = buildDimensionPerformance(variants, relevantTags, "hook");
  const ctaPerformance = buildDimensionPerformance(variants, relevantTags, "cta");
  const visualPatternPerformance = buildDimensionPerformance(variants, relevantTags, "visualPattern");

  const nextTestRecommendations = await recommendNextTests(
    winningPatterns, losingPatterns, hookPerformance, ctaPerformance
  );

  const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
  const totalRevenue = variants.reduce((s, v) => s + (v.revenue || 0), 0);
  const totalConversions = variants.reduce((s, v) => s + (v.conversions || 0), 0);
  const avgRoas = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(2) : "0";

  return {
    winningPatterns,
    losingPatterns,
    hookPerformance,
    ctaPerformance,
    visualPatternPerformance,
    nextTestRecommendations,
    summary: `Oversikt: ${variants.length} varianter. Forbruk: ${totalSpend} kr, inntekt: ${totalRevenue} kr, ROAS: ${avgRoas}x, konverteringer: ${totalConversions}.`,
    variantsAnalyzed: variants.length,
  };
}

export async function runFullAnalysis(
  campaignId?: string,
  productSlug?: string
): Promise<AnalysisResult> {
  let variants: AdCreativeVariant[];

  if (campaignId) {
    variants = await db.select().from(adCreativeVariants)
      .where(eq(adCreativeVariants.campaignId, campaignId));
  } else if (productSlug) {
    const taggedVariantIds = await db.select({ variantId: creativeDnaTags.variantId })
      .from(creativeDnaTags)
      .where(eq(creativeDnaTags.productSlug, productSlug));
    const ids = taggedVariantIds.map(t => t.variantId);
    variants = ids.length > 0
      ? await db.select().from(adCreativeVariants).where(inArray(adCreativeVariants.id, ids))
      : [];
  } else {
    variants = await db.select().from(adCreativeVariants);
  }

  if (variants.length === 0) {
    return {
      winningPatterns: [],
      losingPatterns: [],
      hookPerformance: {},
      ctaPerformance: {},
      visualPatternPerformance: {},
      nextTestRecommendations: [{
        recommendation: "Ingen varianter funnet for analyse",
        rationale: "Opprett kampanjer og varianter først",
        priority: "low",
      }],
      summary: "Ingen data tilgjengelig for analyse.",
      variantsAnalyzed: 0,
    };
  }

  const variantIds = variants.map(v => v.id);
  const dnaTags = await mapPerformanceToDNA(variantIds, productSlug);

  const winningPatterns = await detectWinningPatterns(variants, dnaTags);
  const losingPatterns = await detectFailurePatterns(variants, dnaTags);

  const hookPerformance = buildDimensionPerformance(variants, dnaTags, "hook");
  const ctaPerformance = buildDimensionPerformance(variants, dnaTags, "cta");
  const visualPatternPerformance = buildDimensionPerformance(variants, dnaTags, "visualPattern");

  const nextTestRecommendations = await recommendNextTests(
    winningPatterns, losingPatterns, hookPerformance, ctaPerformance
  );

  const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
  const totalRevenue = variants.reduce((s, v) => s + (v.revenue || 0), 0);
  const totalConversions = variants.reduce((s, v) => s + (v.conversions || 0), 0);
  const avgRoas = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(2) : "0";

  const summary = `Analyserte ${variants.length} varianter. Totalt forbruk: ${totalSpend} kr, inntekt: ${totalRevenue} kr, ROAS: ${avgRoas}x, konverteringer: ${totalConversions}. Fant ${winningPatterns.length} vinnende og ${losingPatterns.length} tapende mønstre.`;

  return {
    winningPatterns,
    losingPatterns,
    hookPerformance,
    ctaPerformance,
    visualPatternPerformance,
    nextTestRecommendations,
    summary,
    variantsAnalyzed: variants.length,
  };
}
