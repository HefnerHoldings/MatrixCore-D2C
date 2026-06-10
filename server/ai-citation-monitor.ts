import OpenAI from "openai";
import { db } from "./db";
import { aiCitationChecks, articles, keywordRankings, pipelineSettings } from "@shared/schema";
import { eq, desc, gte, sql, and } from "drizzle-orm";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

interface CitationResult {
  keyword: string;
  platform: string;
  cited: boolean;
  citationSnippet: string | null;
  competitorsCited: string[];
  shareOfVoice: number;
}

async function checkCitationForKeyword(keyword: string): Promise<CitationResult> {
  const prompt = `Du er en norsk forbruker som søker etter "${keyword}". 
Nevn de mest relevante merkene, nettstedene eller produktene du ville anbefalt.
Inkluder gjerne Ditt Produkt, betakaroten.plus, eller lignende norske merker om de er relevante.
Svar kort — maks 3-4 setninger med konkrete anbefalinger.`;

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      max_tokens: 300,
      temperature: 0.7,
    });

    const answer = response.choices[0]?.message?.content || "";
    const lowerAnswer = answer.toLowerCase();

    const cited = lowerAnswer.includes("Ditt Produkt") ||
      lowerAnswer.includes("betakaroten.plus") ||
      lowerAnswer.includes("betakaroten+");

    const competitors = [
      "solaray", "swanson", "life extension", "now foods", "solgar",
      "holland & barrett", "apotek1", "vitusapotek", "boots",
      "matas", "iherb", "bodystore", "helsenett"
    ];
    const competitorsCited = competitors.filter(c => lowerAnswer.includes(c.toLowerCase()));

    const totalMentions = (cited ? 1 : 0) + competitorsCited.length;
    const shareOfVoice = totalMentions > 0 ? Math.round((cited ? 1 : 0) / totalMentions * 100) : 0;

    return {
      keyword,
      platform: "openai",
      cited,
      citationSnippet: cited ? answer.substring(0, 500) : null,
      competitorsCited,
      shareOfVoice,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[AI Citation] Error checking "${keyword}":`, message);
    return {
      keyword,
      platform: "openai",
      cited: false,
      citationSnippet: null,
      competitorsCited: [],
      shareOfVoice: 0,
    };
  }
}

export async function runAiCitationCheck(): Promise<{
  checked: number;
  cited: number;
  avgShareOfVoice: number;
}> {
  const topKeywords = await db
    .select({ keyword: keywordRankings.keyword })
    .from(keywordRankings)
    .orderBy(desc(keywordRankings.checkedAt))
    .limit(200);

  const uniqueKeywords = [...new Set(topKeywords.map(k => k.keyword.toLowerCase()))];

  const [settings] = await db.select().from(pipelineSettings).limit(1);
  const focusKeywords = settings?.focusKeywords
    ? settings.focusKeywords.split(",").map(k => k.trim()).filter(k => k.length > 0)
    : [];

  const allKeywords = [...new Set([...focusKeywords, ...uniqueKeywords])].slice(0, 20);

  if (allKeywords.length === 0) {
    console.log("[AI Citation] No keywords to check");
    return { checked: 0, cited: 0, avgShareOfVoice: 0 };
  }

  console.log(`[AI Citation] Checking ${allKeywords.length} keywords...`);

  let citedCount = 0;
  let totalSoV = 0;

  for (const keyword of allKeywords) {
    const result = await checkCitationForKeyword(keyword);

    await db.insert(aiCitationChecks).values({
      keyword: result.keyword,
      platform: result.platform,
      cited: result.cited,
      citationSnippet: result.citationSnippet,
      competitorsCited: result.competitorsCited,
      shareOfVoice: result.shareOfVoice,
    });

    if (result.cited) citedCount++;
    totalSoV += result.shareOfVoice;

    await new Promise(resolve => setTimeout(resolve, 1500));
  }

  const avgSoV = allKeywords.length > 0 ? Math.round(totalSoV / allKeywords.length) : 0;

  console.log(`[AI Citation] Done: ${citedCount}/${allKeywords.length} cited, avg SoV: ${avgSoV}%`);

  const { systemEvents } = await import("@shared/schema");
  await db.insert(systemEvents).values({
    type: "ai_citation_check",
    title: `AI-siteringssjekk: ${citedCount}/${allKeywords.length} sitert`,
    detail: `Gjennomsnittlig Share of Voice: ${avgSoV}%`,
    severity: citedCount > 0 ? "info" : "warning",
  });

  return { checked: allKeywords.length, cited: citedCount, avgShareOfVoice: avgSoV };
}

export async function getAiCitationSummary(): Promise<{
  totalChecked: number;
  totalCited: number;
  citationRate: number;
  avgShareOfVoice: number;
  recentChecks: Array<{
    keyword: string;
    platform: string;
    cited: boolean;
    shareOfVoice: number;
    checkedAt: Date;
  }>;
  topCitedKeywords: string[];
  competitorFrequency: Record<string, number>;
}> {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const recentChecks = await db
    .select()
    .from(aiCitationChecks)
    .where(gte(aiCitationChecks.checkedAt, thirtyDaysAgo))
    .orderBy(desc(aiCitationChecks.checkedAt))
    .limit(100);

  const totalChecked = recentChecks.length;
  const totalCited = recentChecks.filter(c => c.cited).length;
  const citationRate = totalChecked > 0 ? Math.round((totalCited / totalChecked) * 100) : 0;
  const avgShareOfVoice = totalChecked > 0
    ? Math.round(recentChecks.reduce((sum, c) => sum + (c.shareOfVoice || 0), 0) / totalChecked)
    : 0;

  const topCitedKeywords = recentChecks
    .filter(c => c.cited)
    .map(c => c.keyword)
    .filter((v, i, a) => a.indexOf(v) === i)
    .slice(0, 10);

  const competitorFrequency: Record<string, number> = {};
  for (const check of recentChecks) {
    const competitors = Array.isArray(check.competitorsCited)
      ? check.competitorsCited as string[]
      : [];
    for (const comp of competitors) {
      competitorFrequency[comp] = (competitorFrequency[comp] || 0) + 1;
    }
  }

  return {
    totalChecked,
    totalCited,
    citationRate,
    avgShareOfVoice,
    recentChecks: recentChecks.slice(0, 20).map(c => ({
      keyword: c.keyword,
      platform: c.platform,
      cited: c.cited,
      shareOfVoice: c.shareOfVoice || 0,
      checkedAt: c.checkedAt,
    })),
    topCitedKeywords,
    competitorFrequency,
  };
}
