import OpenAI from "openai";
import { db } from "../db";
import { adCampaigns } from "@shared/schema";
import { inArray } from "drizzle-orm";
import { getFullReport, type ReportFilters } from "./ads-partner-report-service";

let openai: OpenAI | null = null;
if (process.env.OPENAI_API_KEY) {
  openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

interface CachedAnalysis {
  result: AdsAIAnalysisResult;
  timestamp: number;
}

const analysisCache = new Map<string, CachedAnalysis>();
const CACHE_TTL_MS = 15 * 60 * 1000;

export interface ScoredItem {
  id: string;
  name: string;
  score: number;
  rank: number;
  metrics: Record<string, number | string | null>;
}

export interface AdsAIAnalysisResult {
  campaigns: ScoredItem[];
  adSets: ScoredItem[];
  variants: ScoredItem[];
  recommendations: string[];
  landingPageInsights: string[];
  typeComparison: string[];
  generatedAt: string;
}

function getCacheKey(filters: ReportFilters): string {
  return JSON.stringify({
    campaignIds: filters.campaignIds ? [...filters.campaignIds].sort() : undefined,
    adSetId: filters.adSetId || undefined,
    variantId: filters.variantId || undefined,
    landingPageUrl: filters.landingPageUrl || undefined,
    startDate: filters.startDate.toISOString().split("T")[0],
    endDate: filters.endDate.toISOString().split("T")[0],
  });
}

function getCachedResult(filters: ReportFilters): AdsAIAnalysisResult | null {
  const key = getCacheKey(filters);
  const cached = analysisCache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.result;
  }
  if (cached) analysisCache.delete(key);
  return null;
}

function setCachedResult(filters: ReportFilters, result: AdsAIAnalysisResult): void {
  const key = getCacheKey(filters);
  analysisCache.set(key, { result, timestamp: Date.now() });

  if (analysisCache.size > 100) {
    const oldest = Array.from(analysisCache.entries())
      .sort((a, b) => a[1].timestamp - b[1].timestamp);
    for (let i = 0; i < oldest.length - 50; i++) {
      analysisCache.delete(oldest[i][0]);
    }
  }
}

export async function runAIAnalysis(filters: ReportFilters): Promise<AdsAIAnalysisResult> {
  const cached = getCachedResult(filters);
  if (cached) return cached;

  const report = await getFullReport(filters);

  let campaigns: { id: string; name: string; totalSpend: number; totalRevenue: number }[] = [];
  if (filters.campaignIds?.length) {
    const rows = await db.select().from(adCampaigns)
      .where(inArray(adCampaigns.id, filters.campaignIds));
    campaigns = rows.map(c => ({
      id: c.id,
      name: c.name,
      totalSpend: Number(c.totalSpend ?? 0),
      totalRevenue: Number(c.totalRevenue ?? 0),
    }));
  }

  const hasCost = report.overview.cost > 0 || campaigns.some(c => c.totalSpend > 0);

  const prompt = buildAnalysisPrompt(report, campaigns, hasCost, filters);

  if (!openai) {
    throw new Error("Missing OPENAI_API_KEY. Cannot run AI analysis.");
  }

  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      {
        role: "system",
        content: `Du er en ekspert på digital markedsføring og kampanjeanalyse for e-handel i Norge.
Analyser kampanjedata og gi konkrete, handlingsbare anbefalinger.
Svar alltid på norsk. Bruk konkrete tall fra dataene.
Gi ALDRI vage konklusjoner — bare konkrete, handlingsbare råd.
Inntekt er i hele kroner (NOK).

Returner JSON med nøyaktig dette formatet:
{
  "campaigns": [{"id": "...", "name": "...", "score": 0-100, "rank": 1, "metrics": {...}}],
  "adSets": [{"id": "...", "name": "...", "score": 0-100, "rank": 1, "metrics": {...}}],
  "variants": [{"id": "...", "name": "...", "score": 0-100, "rank": 1, "metrics": {...}}],
  "recommendations": ["Konkret anbefaling 1", "Konkret anbefaling 2"],
  "landingPageInsights": ["Konkret innsikt om landingssider"],
  "typeComparison": ["Konkret sammenligning av annonsetyper"]
}`,
      },
      { role: "user", content: prompt },
    ],
    temperature: 0.3,
    response_format: { type: "json_object" },
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error("Tom respons fra AI");
  }

  let parsed: any;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("Kunne ikke parse AI-respons");
  }

  const result: AdsAIAnalysisResult = {
    campaigns: (parsed.campaigns || []).map((c: any, i: number) => ({
      id: c.id || "",
      name: c.name || "",
      score: Math.min(100, Math.max(0, Number(c.score) || 0)),
      rank: c.rank || i + 1,
      metrics: c.metrics || {},
    })),
    adSets: (parsed.adSets || []).map((a: any, i: number) => ({
      id: a.id || "",
      name: a.name || "",
      score: Math.min(100, Math.max(0, Number(a.score) || 0)),
      rank: a.rank || i + 1,
      metrics: a.metrics || {},
    })),
    variants: (parsed.variants || []).map((v: any, i: number) => ({
      id: v.id || "",
      name: v.name || "",
      score: Math.min(100, Math.max(0, Number(v.score) || 0)),
      rank: v.rank || i + 1,
      metrics: v.metrics || {},
    })),
    recommendations: parsed.recommendations || [],
    landingPageInsights: parsed.landingPageInsights || [],
    typeComparison: parsed.typeComparison || [],
    generatedAt: new Date().toISOString(),
  };

  setCachedResult(filters, result);
  return result;
}

function buildAnalysisPrompt(
  report: Awaited<ReturnType<typeof getFullReport>>,
  campaigns: { id: string; name: string; totalSpend: number; totalRevenue: number }[],
  hasCost: boolean,
  filters: ReportFilters,
): string {
  const parts: string[] = [];

  parts.push(`=== KAMPANJEDATA FOR ANALYSE ===`);
  parts.push(`Periode: ${filters.startDate.toISOString().split("T")[0]} – ${filters.endDate.toISOString().split("T")[0]}`);
  parts.push(``);

  parts.push(`--- OVERSIKT ---`);
  parts.push(`Besøk: ${report.overview.visitors} (${report.overview.uniqueVisitors} unike)`);
  parts.push(`Sidevisninger: ${report.overview.pageViews}`);
  parts.push(`Konverteringer: ${report.overview.conversions}`);
  parts.push(`Konverteringsrate: ${report.overview.conversionRate}%`);
  parts.push(`Inntekt: ${report.overview.revenue} NOK`);
  if (hasCost) {
    parts.push(`Kostnad: ${report.overview.cost} NOK`);
    parts.push(`ROAS: ${report.overview.roas || "N/A"}`);
  }
  parts.push(`Sider per sesjon: ${report.overview.pagesPerSession}`);
  parts.push(`Snitt tid på side: ${report.overview.avgTimeOnPage}s`);
  parts.push(`Bounce rate: ${report.overview.bounceRate}%`);
  parts.push(`Visninger (impressions): ${report.overview.impressions}`);
  parts.push(`CTR: ${report.overview.ctr}%`);
  parts.push(``);

  if (campaigns.length > 0) {
    parts.push(`--- KAMPANJER ---`);
    for (const c of campaigns) {
      parts.push(`Kampanje: ${c.name} (ID: ${c.id})`);
      parts.push(`  Totalforbruk: ${c.totalSpend} NOK, Totalinntekt: ${c.totalRevenue} NOK`);
      if (c.totalSpend > 0) {
        parts.push(`  ROAS: ${Math.round((c.totalRevenue / c.totalSpend) * 100) / 100}x`);
      }
    }
    parts.push(``);
  }

  if (report.variantBreakdown.length > 0) {
    parts.push(`--- VARIANTER ---`);
    for (const v of report.variantBreakdown) {
      parts.push(`Variant ${v.variantLabel} (ID: ${v.variantId}):`);
      parts.push(`  Sesjoner: ${v.sessions}, Konverteringer: ${v.conversions}, Rate: ${v.conversionRate}%`);
      parts.push(`  Inntekt: ${v.revenue} NOK, Visninger: ${v.impressions}, CTR: ${v.ctr}%`);
      if (v.cost > 0) {
        parts.push(`  Kostnad: ${v.cost} NOK, ROAS: ${v.roas || "N/A"}, CPA: ${v.cpa || "N/A"} NOK`);
      }
    }
    parts.push(``);
  }

  if (report.adSetBreakdown.length > 0) {
    parts.push(`--- ANNONSEGRUPPER (AD SETS) ---`);
    for (const a of report.adSetBreakdown) {
      parts.push(`${a.name} (ID: ${a.creativeId}):`);
      parts.push(`  Sesjoner: ${a.sessions}, Konverteringer: ${a.conversions}, Rate: ${a.conversionRate}%`);
      parts.push(`  Inntekt: ${a.revenue} NOK, Visninger: ${a.impressions}, CTR: ${a.ctr}%`);
    }
    parts.push(``);
  }

  if (report.landingPageComparison.length > 0) {
    parts.push(`--- LANDINGSSIDER ---`);
    for (const lp of report.landingPageComparison) {
      parts.push(`${lp.landingPage}:`);
      parts.push(`  Sesjoner: ${lp.sessions}, Konverteringer: ${lp.conversions}, Rate: ${lp.conversionRate}%`);
      parts.push(`  Bounce: ${lp.bounceRate}%, Scroll: ${lp.avgScrollDepth}%, Tid: ${lp.avgTimeOnPage}s`);
    }
    parts.push(``);
  }

  if (report.placementBreakdown.length > 0) {
    parts.push(`--- PLASSERINGER ---`);
    for (const p of report.placementBreakdown) {
      parts.push(`${p.placement}: ${p.variantCount} varianter, CTR: ${p.ctr}%, Konv.rate: ${p.conversionRate}%`);
    }
    parts.push(``);
  }

  parts.push(`--- KONVERTERINGSTRAKT ---`);
  parts.push(`Landing: ${report.conversionFunnel.landing}`);
  parts.push(`Produktvisning: ${report.conversionFunnel.productView}`);
  parts.push(`Checkout start: ${report.conversionFunnel.checkoutStart}`);
  parts.push(`Kjøp: ${report.conversionFunnel.purchase}`);
  parts.push(``);

  if (hasCost) {
    parts.push(`SCORING-MODELL (med kostnad): Basert på ROAS, CPA, verdi per besøk.`);
  } else {
    parts.push(`SCORING-MODELL (uten kostnad): Basert på konverteringsrate, CTR, engasjement, bounce rate.`);
  }
  parts.push(`Score 0-100 per kampanje, annonsegruppe og variant. Ranger fra best til dårligst.`);
  parts.push(`Gi konkrete anbefalinger med handlingspunkter. Eksempel: "Pause variant C (CTR 0.2%), alloker budsjett til variant A (ROAS 4.2x)".`);
  parts.push(`Sammenlign landingssider og annonsetyper med konkrete tall.`);

  return parts.join("\n");
}
