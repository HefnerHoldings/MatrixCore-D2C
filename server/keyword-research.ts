import Anthropic from "@anthropic-ai/sdk";
import { db } from "./db";
import { keywordSuggestions, articles, contentPlanItems } from "@shared/schema";
import { eq, sql, or, ilike, desc } from "drizzle-orm";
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

Generer 15-20 relaterte søkeord på norsk (bokmål) som dekker:
- Spørsmål folk stiller ("Hva er betakaroten?", "betakaroten bivirkninger")
- Long-tail fraser ("betakaroten for brunere hud naturlig")
- "Folk spør også"-stil spørsmål
- Sammenligninger ("betakaroten vs astaxanthin")
- Fordels-søk ("betakaroten for hud", "betakaroten fordeler")
- Sesongbaserte søk relatert til sol, sommer, brun hud
- Relaterte emner (hudpleie, vitamin A, kosttilskudd, solbeskyttelse)

Kontekst: Royal Tan selger betakaroten-kosttilskudd for naturlig solbrun glød. Målgruppe er norske kvinner 25-55 år.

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

  const relevantTerms = ["hud", "sol", "brun", "tan", "beta", "karoten", "vitamin", "kosttilskudd", "glød", "pigment", "melanin", "kollagen"];
  for (const term of relevantTerms) {
    if (lowerQuery.includes(term)) {
      score += 5;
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

export async function getRecentResearchKeywords(limit: number = 10): Promise<string[]> {
  const rows = await db
    .select({ keyword: keywordSuggestions.keyword })
    .from(keywordSuggestions)
    .where(eq(keywordSuggestions.source, "auto_research"))
    .orderBy(desc(keywordSuggestions.createdAt))
    .limit(limit);
  return rows.map(r => r.keyword);
}
