import Anthropic from "@anthropic-ai/sdk";
import { db } from "./db";
import { keywordSuggestions, articles, contentPlanItems, keywordRankings, orders } from "@shared/schema";
import { eq, and, sql, or, ilike, desc, gte } from "drizzle-orm";
import { isDataForSEOConfigured, enrichKeywords } from "./dataforseo";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

export interface KeywordOpportunity {
  keyword: string;
  searchVolume: number;
  difficulty: number;
  searchIntent: string;
  relevanceScore: number;
  opportunityScore: number;
  isQuestion: boolean;
}

async function generateRelatedQueries(pillarKeywords: string[]): Promise<string[]> {
  const prompt = `Du er en SEO-ekspert for Royal Tan, et norsk betakaroten-kosttilskuddselskap.

Basert på disse kjernesøkeordene: ${pillarKeywords.join(", ")}

Generer 25-30 relaterte søkeord på norsk (bokmål) som dekker BREDT:

**Kjerne — direkte relatert:**
- Spørsmål folk stiller ("Hva er betakaroten?", "betakaroten bivirkninger")
- Long-tail fraser ("betakaroten for brunere hud naturlig")
- "Folk spør også"-stil spørsmål
- Sammenligninger ("betakaroten vs astaxanthin", "betakaroten vs selvbruning")

**Relaterte temaer — utvidet tematisk autoritet:**
- Hudpleie og hudtyper (tørr hud, sensitiv hud, anti-aging, hudbeskyttelse)
- Ernæring og kosthold (antioksidanter, superfoods, vitamin A-rike matvarer, karotenoider)
- Livsstil og velvære (stressmestring, søvn og hud, trening og utseende)
- Sol og UV (solbeskyttelse, D-vitamin, solkrem vs kosttilskudd, solskader)
- Trender (clean beauty, naturlige kosttilskudd, biohacking, wellness-trender Norge)
- Sesong (sommerhud, vinterhud, vårtegn hud, høstpleie)
- Helse generelt (immunforsvar, tarmhelse og hud, inflammasjon, hormoner og hud)
- Skjønnhet innenfra (kollagen, hyaluronsyre, biotin, hår-hud-negler tilskudd)

**Strategi:**
- Inkluder minst 5 søkeord som IKKE nevner betakaroten direkte, men som dekker relaterte emner der Royal Tan kan posisjonere seg
- Varier mellom informational, commercial og transactional intent
- Inkluder minst 3 søkeord med høyt søkevolum-potensial (brede termer)

Kontekst: Royal Tan selger betakaroten-kosttilskudd for naturlig solbrun glød. Målgruppe er norske kvinner 25-55 år. Vi bygger tematisk autoritet innen hud, ernæring og skjønnhet innenfra.

Returner kun en JSON-array med søkeordene, ingen forklaring:
["søkeord 1", "søkeord 2", ...]`;

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1024,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse søkeordforslag fra AI");
  }
  return JSON.parse(jsonMatch[0]) as string[];
}

async function estimateKeywordMetrics(keywords: string[]): Promise<Map<string, { volume: number; difficulty: number; intent: string }>> {
  const prompt = `Du er en SEO-ekspert. Estimer søkevolum, vanskelighetsgrad og søkeintensjon for disse norske søkeordene.

Søkeord:
${keywords.map((k, i) => `${i + 1}. ${k}`).join("\n")}

For hvert søkeord, estimer:
- searchVolume: månedlig søkevolum i Norge (tall mellom 10-10000)
- difficulty: SEO-vanskelighetsgrad 0-100 (høyere = vanskeligere)
- searchIntent: "informational", "commercial", "transactional", eller "navigational"

Returner kun JSON-array, ingen forklaring:
[{"keyword": "...", "searchVolume": 100, "difficulty": 30, "searchIntent": "informational"}, ...]`;

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2048,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\[[\s\S]*\]/);
  const result = new Map<string, { volume: number; difficulty: number; intent: string }>();

  if (jsonMatch) {
    const parsed = JSON.parse(jsonMatch[0]) as Array<{ keyword: string; searchVolume: number; difficulty: number; searchIntent: string }>;
    for (const item of parsed) {
      result.set(item.keyword.toLowerCase(), {
        volume: item.searchVolume,
        difficulty: item.difficulty,
        intent: item.searchIntent,
      });
    }
  }

  return result;
}

async function getExistingKeywordsAndPhrases(): Promise<Set<string>> {
  const existing = new Set<string>();

  const usedKeywords = await db
    .select({ keyword: keywordSuggestions.keyword })
    .from(keywordSuggestions)
    .where(eq(keywordSuggestions.used, true));

  for (const k of usedKeywords) {
    existing.add(k.keyword.toLowerCase());
  }

  const existingArticles = await db
    .select({ searchPhrase: articles.searchPhrase })
    .from(articles)
    .where(sql`${articles.searchPhrase} IS NOT NULL`);

  for (const a of existingArticles) {
    if (a.searchPhrase) {
      existing.add(a.searchPhrase.toLowerCase());
    }
  }

  const plannedItems = await db
    .select({ searchPhrase: contentPlanItems.searchPhrase })
    .from(contentPlanItems);

  for (const item of plannedItems) {
    existing.add(item.searchPhrase.toLowerCase());
  }

  return existing;
}

export async function discoverOpportunityKeywords(pillarKeywords: string[]): Promise<KeywordOpportunity[]> {
  console.log(`[keyword-research] Discovering opportunities from ${pillarKeywords.length} pillar keywords...`);

  const relatedQueries = await generateRelatedQueries(pillarKeywords);
  console.log(`[keyword-research] AI generated ${relatedQueries.length} related queries`);

  let metricsMap = new Map<string, { volume: number; difficulty: number; intent: string }>();

  if (isDataForSEOConfigured()) {
    console.log("[keyword-research] Enriching with DataForSEO...");
    const enriched = await enrichKeywords(relatedQueries);

    for (const item of enriched) {
      metricsMap.set(item.keyword.toLowerCase(), {
        volume: item.searchVolume ?? 50,
        difficulty: item.keywordDifficulty ?? 40,
        intent: item.searchIntent ?? "informational",
      });
    }
  } else {
    console.log("[keyword-research] DataForSEO not configured, using AI estimates...");
    metricsMap = await estimateKeywordMetrics(relatedQueries);
  }

  const existing = await getExistingKeywordsAndPhrases();

  const opportunities: KeywordOpportunity[] = [];

  for (const query of relatedQueries) {
    const lowerQuery = query.toLowerCase();

    if (existing.has(lowerQuery)) {
      continue;
    }

    const metrics = metricsMap.get(lowerQuery) || { volume: 50, difficulty: 40, intent: "informational" };
    const isQuestion = /^(hva|hvordan|hvorfor|når|hvilke|kan|er|bør|hvor)\s/i.test(query) || query.includes("?");

    const relevanceScore = calculateRelevance(query, pillarKeywords);
    const opportunityScore = (metrics.volume * relevanceScore) / (metrics.difficulty + 1);

    opportunities.push({
      keyword: query,
      searchVolume: metrics.volume,
      difficulty: metrics.difficulty,
      searchIntent: metrics.intent,
      relevanceScore,
      opportunityScore: Math.round(opportunityScore * 100) / 100,
      isQuestion,
    });
  }

  opportunities.sort((a, b) => b.opportunityScore - a.opportunityScore);

  const topOpportunities = opportunities.slice(0, 10);
  console.log(`[keyword-research] Found ${topOpportunities.length} opportunities (filtered from ${relatedQueries.length})`);

  return topOpportunities;
}

function calculateRelevance(query: string, pillarKeywords: string[]): number {
  const lowerQuery = query.toLowerCase();
  let score = 50;

  for (const pillar of pillarKeywords) {
    const lowerPillar = pillar.toLowerCase();
    if (lowerQuery.includes(lowerPillar)) {
      score += 30;
      break;
    }
    const pillarWords = lowerPillar.split(/\s+/);
    for (const word of pillarWords) {
      if (word.length > 3 && lowerQuery.includes(word)) {
        score += 15;
        break;
      }
    }
  }

  const coreTerms = ["hud", "sol", "brun", "tan", "beta", "karoten", "vitamin", "kosttilskudd", "glød", "pigment", "melanin"];
  const broadTerms = ["kollagen", "antioksidant", "ernæring", "kosthold", "skjønnhet", "pleie", "anti-aging", "selvbruning", "solkrem", "uv", "tarmhelse", "immunforsvar", "biotin", "hyaluronsyre", "superfoods", "clean beauty", "velvære", "wellness", "tilskudd", "helse"];
  for (const term of coreTerms) {
    if (lowerQuery.includes(term)) {
      score += 8;
    }
  }
  for (const term of broadTerms) {
    if (lowerQuery.includes(term)) {
      score += 4;
    }
  }

  return Math.min(score, 100);
}

export function selectBestResearchKeyword(opportunities: KeywordOpportunity[]): KeywordOpportunity {
  if (opportunities.length === 0) {
    throw new Error("No keyword opportunities available");
  }
  return opportunities[0];
}

export async function saveDiscoveredKeywords(opportunities: KeywordOpportunity[]): Promise<void> {
  for (const opp of opportunities) {
    const existing = await db
      .select({ id: keywordSuggestions.id })
      .from(keywordSuggestions)
      .where(ilike(keywordSuggestions.keyword, opp.keyword))
      .limit(1);

    if (existing.length > 0) {
      continue;
    }

    await db.insert(keywordSuggestions).values({
      keyword: opp.keyword,
      searchVolume: opp.searchVolume,
      difficulty: opp.difficulty,
      searchIntent: opp.searchIntent,
      relevanceScore: opp.relevanceScore,
      isLongTail: opp.keyword.split(/\s+/).length >= 4,
      source: "auto_research",
      suggested: true,
      used: false,
      approved: false,
      estimatedTraffic: Math.round(opp.searchVolume * 0.3),
    });
  }

  console.log(`[keyword-research] Saved ${opportunities.length} keywords to keyword_suggestions`);
}

export interface KeywordWithScore {
  keyword: string;
  revenueOpportunityScore: number;
  estimatedValue: number;
  searchVolume: number;
  reason: string;
}

export async function scoreKeywordsByRevenuePotential(
  candidateKeywords: string[],
): Promise<KeywordWithScore[]> {
  if (candidateKeywords.length === 0) return [];

  const rankings = await db
    .select({
      keyword: keywordRankings.keyword,
      position: keywordRankings.position,
      url: keywordRankings.url,
      searchVolume: keywordRankings.searchVolume,
      checkedAt: keywordRankings.checkedAt,
    })
    .from(keywordRankings)
    .orderBy(desc(keywordRankings.checkedAt));

  const latestRanking = new Map<string, { position: number | null; url: string | null; searchVolume: number | null }>();
  for (const r of rankings) {
    const key = r.keyword.toLowerCase();
    if (!latestRanking.has(key)) {
      latestRanking.set(key, { position: r.position, url: r.url, searchVolume: r.searchVolume });
    }
  }

  const since90 = new Date();
  since90.setDate(since90.getDate() - 90);

  const completedOrders = await db
    .select({
      landingPage: orders.landingPage,
      orderValue: orders.orderValue,
    })
    .from(orders)
    .where(and(
      eq(orders.status, "completed"),
      gte(orders.createdAt, since90),
      sql`${orders.landingPage} IS NOT NULL`
    ));

  const revenueBySlug = new Map<string, { conversions: number; revenue: number }>();
  for (const o of completedOrders) {
    if (!o.landingPage) continue;
    const slug = o.landingPage.replace(/^\/artikkel\//, "").replace(/^\/blogg\//, "");
    const existing = revenueBySlug.get(slug) || { conversions: 0, revenue: 0 };
    existing.conversions++;
    existing.revenue += o.orderValue || 0;
    revenueBySlug.set(slug, existing);
  }

  const publishedArticles = await db
    .select({ slug: articles.slug, keywords: articles.keywords, searchPhrase: articles.searchPhrase, categoryId: articles.categoryId })
    .from(articles)
    .where(eq(articles.status, "published"));

  const categoryRevenue = new Map<string, { conversions: number; revenue: number; articleCount: number }>();
  for (const art of publishedArticles) {
    if (!art.categoryId) continue;
    const slugRev = revenueBySlug.get(art.slug) || { conversions: 0, revenue: 0 };
    const existing = categoryRevenue.get(art.categoryId) || { conversions: 0, revenue: 0, articleCount: 0 };
    existing.conversions += slugRev.conversions;
    existing.revenue += slugRev.revenue;
    existing.articleCount++;
    categoryRevenue.set(art.categoryId, existing);
  }

  let totalConversions = 0;
  let totalRevenue = 0;
  revenueBySlug.forEach((r) => {
    totalConversions += r.conversions;
    totalRevenue += r.revenue;
  });
  const avgRevenuePerConversion = totalConversions > 0 ? totalRevenue / totalConversions : 200;
  const avgConversionRate = publishedArticles.length > 0 && totalConversions > 0
    ? totalConversions / publishedArticles.length
    : 0.02;

  const existingKeywords = new Set(
    publishedArticles.flatMap(a => {
      const kws: string[] = [];
      if (a.searchPhrase) kws.push(a.searchPhrase.toLowerCase());
      if (a.keywords) {
        for (const k of a.keywords.split(",")) {
          const trimmed = k.trim().toLowerCase();
          if (trimmed) kws.push(trimmed);
        }
      }
      return kws;
    })
  );

  const kwSuggestions = await db
    .select({ keyword: keywordSuggestions.keyword, searchVolume: keywordSuggestions.searchVolume })
    .from(keywordSuggestions)
    .where(eq(keywordSuggestions.approved, true));

  const suggestionVolume = new Map<string, number>();
  for (const s of kwSuggestions) {
    suggestionVolume.set(s.keyword.toLowerCase(), s.searchVolume || 50);
  }

  const results: KeywordWithScore[] = [];

  for (const keyword of candidateKeywords) {
    const lower = keyword.toLowerCase();
    const ranking = latestRanking.get(lower);
    let score = 50;
    let reason = "";

    const volume = ranking?.searchVolume || suggestionVolume.get(lower) || 50;

    if (ranking && ranking.position !== null && ranking.position <= 3) {
      score = 5;
      reason = `Allerede topp ${ranking.position} — lav prioritet`;
    } else if (ranking && ranking.position !== null && ranking.position <= 10) {
      score = 30;
      reason = `Rangerer ${ranking.position} — middels prioritet`;
    } else {
      const conversionPotential = volume * avgConversionRate;
      score = Math.round(conversionPotential * avgRevenuePerConversion / 10);
      reason = `Ny mulighet — estimert konv.potensial basert på volum`;
    }

    const estimatedValue = Math.round(volume * avgConversionRate * avgRevenuePerConversion);

    results.push({
      keyword,
      revenueOpportunityScore: Math.max(1, Math.min(score, 1000)),
      estimatedValue,
      searchVolume: volume,
      reason,
    });
  }

  results.sort((a, b) => b.revenueOpportunityScore - a.revenueOpportunityScore);
  return results;
}

export async function getRecentResearchKeywords(limit: number = 10): Promise<string[]> {
  const rows = await db
    .select({ keyword: keywordSuggestions.keyword })
    .from(keywordSuggestions)
    .where(and(
      eq(keywordSuggestions.source, "auto_research"),
      eq(keywordSuggestions.approved, true),
      eq(keywordSuggestions.used, false)
    ))
    .orderBy(desc(keywordSuggestions.createdAt))
    .limit(limit);
  return rows.map(r => r.keyword);
}
