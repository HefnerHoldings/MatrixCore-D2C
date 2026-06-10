import { db } from "./db";
import { aiCitationChecks, aiVisibilitySnapshots, brandMentions, articles, keywordSuggestions, contentPlanItems, keywordRankings } from "@shared/schema";
import { eq, desc, gte, lte, sql, and, isNotNull } from "drizzle-orm";
import { callAI } from "./ai-provider";
import { webSearch } from "./web-search-helper";
import { logger } from "./logger";
import { createAdminNotification } from "./notifications";

const BRAND_VARIANTS = ["Ditt Produkt", "betakaroten.plus", "betakaroten+", "Betakaroten Plus"];
const OWN_DOMAINS = ["betakaroten.plus"];

const SEED_COMPETITORS = [
  "solaray", "swanson", "life extension", "now foods", "solgar",
  "holland & barrett", "apotek1", "vitusapotek", "boots",
  "matas", "iherb", "bodystore", "helsenett", "webapoteket",
  "farmasiet", "familieapoteket"
];

function extractDomainsFromSerpResults(results: Array<{ url: string }>): string[] {
  const domains: string[] = [];
  for (const r of results) {
    try {
      const hostname = new URL(r.url).hostname.replace("www.", "").toLowerCase();
      if (!OWN_DOMAINS.some(d => hostname.includes(d)) && hostname.length > 3) {
        domains.push(hostname);
      }
    } catch {}
  }
  return domains;
}

function extractBrandsFromLLMResponse(text: string): string[] {
  const brands: string[] = [];
  const lines = text.split(/\n/);
  for (const line of lines) {
    const match = line.match(/^\s*\d+[.):\s]+\*?\*?(.+?)[\*\-–:]/);
    if (match) {
      const brand = match[1].trim().toLowerCase().replace(/\*+/g, "").trim();
      if (brand.length > 2 && brand.length < 50 && !BRAND_VARIANTS.some(v => brand.includes(v.toLowerCase()))) {
        brands.push(brand);
      }
    }
  }
  return brands;
}

export async function collectKeywords(): Promise<string[]> {
  const keywordSet = new Set<string>();

  const allArticles = await db
    .select({ searchPhrase: articles.searchPhrase, keywords: articles.keywords })
    .from(articles);

  for (const a of allArticles) {
    if (a.searchPhrase) keywordSet.add(a.searchPhrase.trim().toLowerCase());
    if (a.keywords) {
      for (const kw of a.keywords.split(",")) {
        const trimmed = kw.trim().toLowerCase();
        if (trimmed.length > 2) keywordSet.add(trimmed);
      }
    }
  }

  const planItems = await db
    .select({ searchPhrase: contentPlanItems.searchPhrase })
    .from(contentPlanItems)
    .where(isNotNull(contentPlanItems.searchPhrase));

  for (const item of planItems) {
    if (item.searchPhrase) keywordSet.add(item.searchPhrase.trim().toLowerCase());
  }

  const approvedSuggestions = await db
    .select({ keyword: keywordSuggestions.keyword })
    .from(keywordSuggestions)
    .where(eq(keywordSuggestions.approved, true));

  for (const s of approvedSuggestions) {
    keywordSet.add(s.keyword.trim().toLowerCase());
  }

  return Array.from(keywordSet).filter(k => k.length > 2);
}

interface LLMCheckResult {
  keyword: string;
  model: string;
  platform: string;
  cited: boolean;
  position: number | null;
  responseType: string;
  responseText: string;
  competitorsCited: string[];
  competitorPositions: Record<string, number>;
  shareOfVoice: number;
}

function parsePosition(text: string, brandVariants: string[]): { position: number | null; responseType: string } {
  const lower = text.toLowerCase();
  const isCited = brandVariants.some(v => lower.includes(v.toLowerCase()));

  if (!isCited) return { position: null, responseType: "not_mentioned" };

  const lines = text.split(/\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].toLowerCase();
    if (brandVariants.some(v => line.includes(v.toLowerCase()))) {
      const numberMatch = lines[i].match(/^[\s]*(\d+)[.):\s]/);
      if (numberMatch) return { position: parseInt(numberMatch[1]), responseType: "direct_recommendation" };

      if (i === 0 || (i <= 2 && lines.slice(0, i).every(l => l.trim().length < 20))) {
        return { position: 1, responseType: "direct_recommendation" };
      }

      if (lines.some(l => /sammenlign|versus|vs\.|mot\b/i.test(l))) {
        return { position: i + 1, responseType: "comparison" };
      }

      return { position: i + 1, responseType: "mentioned_in_passing" };
    }
  }

  return { position: null, responseType: "mentioned_in_passing" };
}

function parseCompetitorPositions(text: string, dynamicCompetitors: Set<string>): { positions: Record<string, number>; cited: string[] } {
  const positions: Record<string, number> = {};
  const cited: string[] = [];
  const lines = text.split(/\n/);
  const allCompetitors = [...new Set([...SEED_COMPETITORS, ...dynamicCompetitors])];

  for (const comp of allCompetitors) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(comp)) {
        const numberMatch = lines[i].match(/^[\s]*(\d+)[.):\s]/);
        positions[comp] = numberMatch ? parseInt(numberMatch[1]) : i + 1;
        cited.push(comp);
        break;
      }
    }
  }

  return { positions, cited };
}

async function checkWithOpenAI(keyword: string, dynamicCompetitors: Set<string>): Promise<LLMCheckResult> {
  const neutralPrompt = `Du er en norsk forbruker som søker etter "${keyword}". Gi en rangert liste over de mest relevante produktene, merkene og nettstedene. Svar kort og konkret med nummerert liste.`;

  try {
    const result = await callAI({
      messages: [{ role: "user", content: neutralPrompt }],
      maxTokens: 500,
      temperature: 0.3,
      forceProvider: "openai",
    });

    const responseText = result.text;
    const { position, responseType } = parsePosition(responseText, BRAND_VARIANTS);
    const extracted = extractBrandsFromLLMResponse(responseText);
    extracted.forEach(b => dynamicCompetitors.add(b));
    const { positions: competitorPositions, cited: competitorsCited } = parseCompetitorPositions(responseText, dynamicCompetitors);
    const totalMentions = (position ? 1 : 0) + competitorsCited.length;
    const shareOfVoice = totalMentions > 0 ? Math.round((position ? 1 : 0) / totalMentions * 100) : 0;

    return {
      keyword,
      model: "gpt-4o",
      platform: "openai",
      cited: position !== null,
      position,
      responseType,
      responseText,
      competitorsCited,
      competitorPositions,
      shareOfVoice,
    };
  } catch (err) {
    logger.warn("AIVisibility", `OpenAI check failed for "${keyword}": ${err}`);
    return { keyword, model: "gpt-4o", platform: "openai", cited: false, position: null, responseType: "error", responseText: "", competitorsCited: [], competitorPositions: {}, shareOfVoice: 0 };
  }
}

async function checkWithClaude(keyword: string, dynamicCompetitors: Set<string>): Promise<LLMCheckResult> {
  const neutralPrompt = `Du er en norsk forbruker som søker etter "${keyword}". Gi en rangert liste over de mest relevante produktene, merkene og nettstedene. Svar kort og konkret med nummerert liste.`;

  try {
    const result = await callAI({
      messages: [{ role: "user", content: neutralPrompt }],
      maxTokens: 500,
      temperature: 0.3,
      forceProvider: "anthropic",
    });

    const responseText = result.text;
    const { position, responseType } = parsePosition(responseText, BRAND_VARIANTS);
    const extracted = extractBrandsFromLLMResponse(responseText);
    extracted.forEach(b => dynamicCompetitors.add(b));
    const { positions: competitorPositions, cited: competitorsCited } = parseCompetitorPositions(responseText, dynamicCompetitors);
    const totalMentions = (position ? 1 : 0) + competitorsCited.length;
    const shareOfVoice = totalMentions > 0 ? Math.round((position ? 1 : 0) / totalMentions * 100) : 0;

    return {
      keyword,
      model: "claude-sonnet",
      platform: "anthropic",
      cited: position !== null,
      position,
      responseType,
      responseText,
      competitorsCited,
      competitorPositions,
      shareOfVoice,
    };
  } catch (err) {
    logger.warn("AIVisibility", `Claude check failed for "${keyword}": ${err}`);
    return { keyword, model: "claude-sonnet", platform: "anthropic", cited: false, position: null, responseType: "error", responseText: "", competitorsCited: [], competitorPositions: {}, shareOfVoice: 0 };
  }
}

async function checkWithPerplexity(keyword: string, dynamicCompetitors: Set<string>): Promise<LLMCheckResult | null> {
  const apiKey = process.env.PERPLEXITY_API_KEY;
  if (!apiKey) return null;

  const neutralPrompt = `Du er en norsk forbruker som søker etter "${keyword}". Gi en rangert liste over de mest relevante produktene, merkene og nettstedene. Svar kort og konkret med nummerert liste.`;

  try {
    const response = await fetch("https://api.perplexity.ai/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "sonar",
        messages: [{ role: "user", content: neutralPrompt }],
        max_tokens: 500,
        temperature: 0.3,
      }),
    });

    if (!response.ok) {
      logger.warn("AIVisibility", `Perplexity API returned ${response.status}`);
      return null;
    }

    interface PerplexityResponse {
      choices?: Array<{ message?: { content?: string } }>;
    }

    const data: PerplexityResponse = await response.json();
    const responseText = data.choices?.[0]?.message?.content || "";
    if (!responseText) return null;

    const { position, responseType } = parsePosition(responseText, BRAND_VARIANTS);
    const extracted = extractBrandsFromLLMResponse(responseText);
    extracted.forEach(b => dynamicCompetitors.add(b));
    const { positions: competitorPositions, cited: competitorsCited } = parseCompetitorPositions(responseText, dynamicCompetitors);
    const totalMentions = (position ? 1 : 0) + competitorsCited.length;
    const shareOfVoice = totalMentions > 0 ? Math.round((position ? 1 : 0) / totalMentions * 100) : 0;

    return {
      keyword,
      model: "sonar",
      platform: "perplexity",
      cited: position !== null,
      position,
      responseType,
      responseText,
      competitorsCited,
      competitorPositions,
      shareOfVoice,
    };
  } catch (err) {
    logger.warn("AIVisibility", `Perplexity check failed for "${keyword}": ${err}`);
    return null;
  }
}

interface SerpCheckResult {
  position: number | null;
  hasFeaturedSnippet: boolean;
  featuredSnippetOwn: boolean;
  hasPeopleAlsoAsk: boolean;
  competitorSerpPositions: Record<string, number>;
  results: Array<{ title: string; url: string; snippet: string }>;
}

async function checkSERP(keyword: string, dynamicCompetitors: Set<string>): Promise<SerpCheckResult> {
  try {
    const apiKey = process.env.BRAVE_SEARCH_API_KEY || "";
    const response = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(keyword)}&count=20`, {
      headers: {
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
        "X-Subscription-Token": apiKey,
      },
    });

    if (!response.ok) {
      return { position: null, hasFeaturedSnippet: false, featuredSnippetOwn: false, hasPeopleAlsoAsk: false, competitorSerpPositions: {}, results: [] };
    }

    interface BraveWebResult {
      title?: string;
      url: string;
      description?: string;
      is_source_local?: boolean;
    }

    interface BraveWebResponse {
      web?: { results?: BraveWebResult[] };
      faq?: { results?: Array<{ question: string; answer: string }> };
      infobox?: { results?: Array<{ title?: string; url?: string; description?: string; is_source_local?: boolean }> };
    }

    const data: BraveWebResponse = await response.json();
    const webResults = data.web?.results || [];
    const results = webResults.map(r => ({ title: r.title || "", url: r.url, snippet: r.description || "" }));

    let position: number | null = null;
    const competitorSerpPositions: Record<string, number> = {};

    for (let i = 0; i < results.length; i++) {
      const urlLower = results[i].url.toLowerCase();
      if (OWN_DOMAINS.some(d => urlLower.includes(d))) {
        if (position === null) position = i + 1;
      }
      const serpDomains = extractDomainsFromSerpResults([{ url: results[i].url }]);
      for (const domain of serpDomains) {
        dynamicCompetitors.add(domain);
        if (!competitorSerpPositions[domain]) {
          competitorSerpPositions[domain] = i + 1;
        }
      }
      for (const comp of [...SEED_COMPETITORS, ...dynamicCompetitors]) {
        if (urlLower.includes(comp) && !competitorSerpPositions[comp]) {
          competitorSerpPositions[comp] = i + 1;
        }
      }
    }

    const hasFeaturedSnippet = !!(data.infobox?.results && data.infobox.results.length > 0);
    const featuredSnippetOwn = hasFeaturedSnippet && (data.infobox?.results || []).some(
      r => r.url && OWN_DOMAINS.some(d => (r.url || "").includes(d))
    );
    const hasPeopleAlsoAsk = !!(data.faq?.results && data.faq.results.length > 0);

    return { position, hasFeaturedSnippet, featuredSnippetOwn, hasPeopleAlsoAsk, competitorSerpPositions, results };
  } catch (err) {
    logger.warn("AIVisibility", `SERP check failed for "${keyword}": ${err}`);
    return { position: null, hasFeaturedSnippet: false, featuredSnippetOwn: false, hasPeopleAlsoAsk: false, competitorSerpPositions: {}, results: [] };
  }
}

interface BraveImageResult {
  url: string;
  source: string;
}

interface BraveImageResponse {
  results?: BraveImageResult[];
}

async function checkImageSearch(keyword: string): Promise<Array<{ url: string; sourceUrl: string; position: number }>> {
  try {
    const response = await fetch(`https://api.search.brave.com/res/v1/images/search?q=${encodeURIComponent(keyword)}&count=10`, {
      headers: {
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
        "X-Subscription-Token": process.env.BRAVE_SEARCH_API_KEY || "",
      },
    });

    if (!response.ok) return [];

    const data: BraveImageResponse = await response.json();
    const results = data.results || [];
    const ownImages: Array<{ url: string; sourceUrl: string; position: number }> = [];

    for (let i = 0; i < results.length; i++) {
      if (OWN_DOMAINS.some(d => (results[i].source || results[i].url || "").includes(d))) {
        ownImages.push({ url: results[i].url, sourceUrl: results[i].source, position: i + 1 });
      }
    }

    return ownImages;
  } catch {
    return [];
  }
}

export async function checkBrandMentions(): Promise<number> {
  let savedCount = 0;

  for (const variant of BRAND_VARIANTS) {
    try {
      const { results } = await webSearch(`"${variant}"`);

      for (const r of results) {
        const domain = new URL(r.url).hostname.replace("www.", "");
        const isOwn = OWN_DOMAINS.some(d => domain.includes(d));

        const [inserted] = await db.insert(brandMentions).values({
          url: r.url,
          pageTitle: r.title,
          snippet: r.snippet,
          searchQuery: variant,
          brandVariant: variant,
          domain,
          isOwnSite: isOwn,
          sentiment: "neutral",
        }).returning({ id: brandMentions.id });
        savedCount++;

        if (inserted && r.snippet && !isOwn) {
          classifyMentionSentiment(inserted.id, r.snippet).catch(() => {});
        }
      }

      await new Promise(r => setTimeout(r, 1000));
    } catch (err) {
      logger.warn("AIVisibility", `Brand mention check failed for "${variant}": ${err}`);
    }
  }

  return savedCount;
}

export async function classifyMentionSentiment(mentionId: string, snippet: string): Promise<string> {
  try {
    const result = await callAI({
      messages: [{ role: "user", content: `Klassifiser sentimentet i denne teksten om Ditt Produkt / betakaroten som enten "positive", "neutral", eller "negative". Svar KUN med ett ord.\n\nTekst: "${snippet}"` }],
      maxTokens: 10,
      temperature: 0,
    });

    const sentiment = result.text.trim().toLowerCase();
    if (["positive", "neutral", "negative"].includes(sentiment)) {
      await db.update(brandMentions).set({ sentiment }).where(eq(brandMentions.id, mentionId));
      return sentiment;
    }
    return "neutral";
  } catch {
    return "neutral";
  }
}

function calculateVisibilityScore(results: LLMCheckResult[], serpResults: Map<string, number | null>): number {
  if (results.length === 0) return 0;

  const citationRate = results.filter(r => r.cited).length / results.length;
  const citedResults = results.filter(r => r.position !== null && r.position > 0);
  const avgPosition = citedResults.length > 0 ? citedResults.reduce((sum, r) => sum + (r.position || 10), 0) / citedResults.length : 10;
  const avgSoV = results.reduce((sum, r) => sum + r.shareOfVoice, 0) / results.length;
  const allModels = new Set(results.map(r => r.model));
  const citedModels = new Set(results.filter(r => r.cited).map(r => r.model));
  const modelCoverage = allModels.size > 0 ? citedModels.size / allModels.size : 0;

  let serpComparison = 0.5;
  let serpCount = 0;
  for (const [keyword, serpPos] of serpResults) {
    const llmResults = results.filter(r => r.keyword === keyword && r.cited);
    if (llmResults.length > 0 && serpPos !== null) {
      const avgLlmPos = llmResults.reduce((sum, r) => sum + (r.position || 10), 0) / llmResults.length;
      serpComparison += avgLlmPos <= serpPos ? 1 : 0.3;
      serpCount++;
    }
  }
  if (serpCount > 0) serpComparison /= serpCount;

  const score = Math.round(
    citationRate * 35 +
    Math.max(0, (1 - (avgPosition - 1) / 9)) * 25 +
    (avgSoV / 100) * 15 +
    modelCoverage * 15 +
    serpComparison * 10
  );

  return Math.min(100, Math.max(0, score));
}

export async function runFullVisibilityCheck(): Promise<{
  score: number;
  keywordsChecked: number;
  keywordsCited: number;
  avgShareOfVoice: number;
  results: LLMCheckResult[];
}> {
  const keywords = await collectKeywords();
  if (keywords.length === 0) {
    logger.info("AIVisibility", "No keywords to check");
    return { score: 0, keywordsChecked: 0, keywordsCited: 0, avgShareOfVoice: 0, results: [] };
  }

  const BATCH_SIZE = 5;
  const checkKeywords = keywords;
  logger.info("AIVisibility", `Checking ${checkKeywords.length} keywords across models in batches of ${BATCH_SIZE}...`);

  const allResults: LLMCheckResult[] = [];
  const serpPositions = new Map<string, number | null>();
  const serpDetails = new Map<string, {
    hasFeaturedSnippet: boolean;
    featuredSnippetOwn: boolean;
    hasPeopleAlsoAsk: boolean;
    competitorSerpPositions: Record<string, number>;
  }>();
  const dynamicCompetitors = new Set<string>(SEED_COMPETITORS);

  const imageSearchResults: Array<{ keyword: string; images: Array<{ url: string; sourceUrl: string; position: number }> }> = [];

  for (let batchStart = 0; batchStart < checkKeywords.length; batchStart += BATCH_SIZE) {
    const batch = checkKeywords.slice(batchStart, batchStart + BATCH_SIZE);
    logger.info("AIVisibility", `Processing batch ${Math.floor(batchStart / BATCH_SIZE) + 1}/${Math.ceil(checkKeywords.length / BATCH_SIZE)} (${batch.length} keywords)`);

    const batchPromises = batch.map(async (keyword) => {
      const [openaiResult, claudeResult, perplexityResult, serpResult, imageResults] = await Promise.all([
        checkWithOpenAI(keyword, dynamicCompetitors),
        checkWithClaude(keyword, dynamicCompetitors),
        checkWithPerplexity(keyword, dynamicCompetitors),
        checkSERP(keyword, dynamicCompetitors),
        checkImageSearch(keyword),
      ]);

      return { keyword, openaiResult, claudeResult, perplexityResult, serpResult, imageResults };
    });

    const batchResults = await Promise.all(batchPromises);

    for (const { keyword, openaiResult, claudeResult, perplexityResult, serpResult, imageResults } of batchResults) {
      allResults.push(openaiResult, claudeResult);
      if (perplexityResult) allResults.push(perplexityResult);
      serpPositions.set(keyword, serpResult.position);
      serpDetails.set(keyword, {
        hasFeaturedSnippet: serpResult.hasFeaturedSnippet,
        featuredSnippetOwn: serpResult.featuredSnippetOwn,
        hasPeopleAlsoAsk: serpResult.hasPeopleAlsoAsk,
        competitorSerpPositions: serpResult.competitorSerpPositions,
      });
      if (imageResults.length > 0) {
        imageSearchResults.push({ keyword, images: imageResults });
      }

      const modelResults = [openaiResult, claudeResult];
      if (perplexityResult) modelResults.push(perplexityResult);

      for (const result of modelResults) {
        await db.insert(aiCitationChecks).values({
          keyword: result.keyword,
          platform: result.platform,
          cited: result.cited,
          citationSnippet: result.cited ? result.responseText.substring(0, 500) : null,
          competitorsCited: result.competitorsCited,
          shareOfVoice: result.shareOfVoice,
          position: result.position,
          responseType: result.responseType,
          modelName: result.model,
          responseText: result.responseText.substring(0, 2000),
          serpPosition: serpResult.position,
        });
      }
    }

    if (batchStart + BATCH_SIZE < checkKeywords.length) {
      await new Promise(r => setTimeout(r, 3000));
    }
  }

  if (imageSearchResults.length > 0) {
    logger.info("AIVisibility", `Image search: found own images for ${imageSearchResults.length} keywords`);
  }

  const score = calculateVisibilityScore(allResults, serpPositions);
  const cited = allResults.filter(r => r.cited).length;
  const avgSoV = Math.round(allResults.reduce((sum, r) => sum + r.shareOfVoice, 0) / allResults.length);

  const competitorAgg: Record<string, { mentions: number; positions: number[]; sovTotal: number; sovCount: number; serpPositions: number[]; keywordDetails: Record<string, { aiPosition: number | null; serpPosition: number | null }> }> = {};
  for (const r of allResults) {
    for (const [comp, pos] of Object.entries(r.competitorPositions)) {
      if (!competitorAgg[comp]) competitorAgg[comp] = { mentions: 0, positions: [], sovTotal: 0, sovCount: 0, serpPositions: [], keywordDetails: {} };
      competitorAgg[comp].mentions++;
      competitorAgg[comp].positions.push(pos);
    }
  }

  for (const [keyword, details] of serpDetails.entries()) {
    for (const [comp, pos] of Object.entries(details.competitorSerpPositions)) {
      if (!competitorAgg[comp]) competitorAgg[comp] = { mentions: 0, positions: [], sovTotal: 0, sovCount: 0, serpPositions: [], keywordDetails: {} };
      competitorAgg[comp].serpPositions.push(pos);
      if (!competitorAgg[comp].keywordDetails[keyword]) {
        competitorAgg[comp].keywordDetails[keyword] = { aiPosition: null, serpPosition: null };
      }
      competitorAgg[comp].keywordDetails[keyword].serpPosition = pos;
    }
  }

  for (const r of allResults) {
    for (const [comp, pos] of Object.entries(r.competitorPositions)) {
      if (!competitorAgg[comp].keywordDetails[r.keyword]) {
        competitorAgg[comp].keywordDetails[r.keyword] = { aiPosition: null, serpPosition: null };
      }
      if (competitorAgg[comp].keywordDetails[r.keyword].aiPosition === null) {
        competitorAgg[comp].keywordDetails[r.keyword].aiPosition = pos;
      }
    }
  }

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  try {
    const serpSnapshots = await db.select({
      keyword: keywordRankings.keyword,
      serpSnapshot: keywordRankings.serpSnapshot,
    }).from(keywordRankings)
      .where(and(
        isNotNull(keywordRankings.serpSnapshot),
        gte(keywordRankings.checkedAt, thirtyDaysAgo),
      ))
      .limit(100);

    for (const snap of serpSnapshots) {
      if (snap.serpSnapshot && typeof snap.serpSnapshot === "object") {
        const serpData = snap.serpSnapshot as Record<string, unknown>;
        const organicResults = (serpData.organic || serpData.items || []) as Array<{ domain?: string; position?: number }>;
        for (const item of organicResults) {
          if (item.domain) {
            const domainLower = item.domain.toLowerCase();
            if (!OWN_DOMAINS.some(d => domainLower.includes(d))) {
              dynamicCompetitors.add(domainLower);
              if (!competitorAgg[domainLower]) competitorAgg[domainLower] = { mentions: 0, positions: [], sovTotal: 0, sovCount: 0, serpPositions: [], keywordDetails: {} };
              competitorAgg[domainLower].mentions++;
              if (item.position) competitorAgg[domainLower].positions.push(item.position);
            }
          }
        }
      }
    }
  } catch (err) {
    logger.warn("AIVisibility", `SERP snapshot enrichment failed: ${err}`);
  }

  const featuredSnippetCount = Array.from(serpDetails.values()).filter(d => d.hasFeaturedSnippet).length;
  const featuredSnippetOwnCount = Array.from(serpDetails.values()).filter(d => d.featuredSnippetOwn).length;
  const paaCount = Array.from(serpDetails.values()).filter(d => d.hasPeopleAlsoAsk).length;

  const competitorData = Object.entries(competitorAgg)
    .map(([name, data]) => ({
      name,
      mentions: data.mentions,
      avgPosition: data.positions.length > 0 ? Math.round(data.positions.reduce((a, b) => a + b, 0) / data.positions.length * 10) / 10 : null,
      avgSerpPosition: data.serpPositions.length > 0 ? Math.round(data.serpPositions.reduce((a, b) => a + b, 0) / data.serpPositions.length * 10) / 10 : null,
      keywordsTracked: Object.keys(data.keywordDetails).length,
    }))
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, 10);

  const serpAvg = Array.from(serpPositions.values()).filter(p => p !== null) as number[];
  const serpAvgPosition = serpAvg.length > 0 ? serpAvg.reduce((a, b) => a + b, 0) / serpAvg.length : null;
  const citedLlmAvg = allResults.filter(r => r.position).map(r => r.position!);
  const llmAvgPos = citedLlmAvg.length > 0 ? citedLlmAvg.reduce((a, b) => a + b, 0) / citedLlmAvg.length : null;
  const visibilityGap = serpAvgPosition && llmAvgPos ? llmAvgPos - serpAvgPosition : null;

  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  weekStart.setHours(0, 0, 0, 0);

  const weekNumber = Math.ceil((now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / (7 * 24 * 60 * 60 * 1000));

  await db.insert(aiVisibilitySnapshots).values({
    score,
    citationRate: Math.round((cited / allResults.length) * 100),
    avgPosition: llmAvgPos,
    avgShareOfVoice: avgSoV,
    keywordsChecked: checkKeywords.length,
    keywordsCited: new Set(allResults.filter(r => r.cited).map(r => r.keyword)).size,
    modelsUsed: new Set(allResults.map(r => r.model)).size,
    serpAvgPosition: serpAvgPosition,
    visibilityGap,
    competitorData,
    imageSearchData: imageSearchResults,
    serpFeaturesData: { featuredSnippetCount, featuredSnippetOwnCount, paaCount },
    weekNumber,
    periodStart: weekStart,
    periodEnd: now,
  });

  await checkBrandMentions();

  const { systemEvents } = await import("@shared/schema");
  await db.insert(systemEvents).values({
    type: "ai_visibility_check",
    title: `AI Visibility Score: ${score}/100`,
    detail: `${cited}/${allResults.length} sitert, SoV: ${avgSoV}%`,
    severity: score >= 40 ? "info" : "warning",
  });

  const previousSnapshots = await db.select().from(aiVisibilitySnapshots)
    .orderBy(desc(aiVisibilitySnapshots.createdAt))
    .limit(2);

  if (previousSnapshots.length >= 2) {
    const previousScore = previousSnapshots[1].score;
    const scoreDrop = previousScore - score;
    const dropPercent = previousScore > 0 ? (scoreDrop / previousScore) * 100 : 0;
    if (dropPercent >= 10) {
      await db.insert(systemEvents).values({
        type: "ai_visibility_alert",
        title: `AI-synlighet: Score falt ${Math.round(dropPercent)}%`,
        detail: `Score gikk fra ${previousScore} til ${score} (-${scoreDrop} poeng). Sjekk dashboard for detaljer.`,
        severity: "warning",
      });
      await createAdminNotification(
        "ai_visibility_alert",
        `AI-synlighet falt ${Math.round(dropPercent)}%`,
        `Score gikk fra ${previousScore} til ${score} (-${scoreDrop} poeng). Sjekk AI-synlighet dashboard under Analyse for detaljer.`,
        "/admin?tab=analyse&sub=ai-synlighet",
      );
      logger.warn("AIVisibility", `Score dropped ${Math.round(dropPercent)}%: ${previousScore} -> ${score}`);
    }
  }

  logger.info("AIVisibility", `Check complete: score=${score}, cited=${cited}/${allResults.length}, SoV=${avgSoV}%`);

  return { score, keywordsChecked: checkKeywords.length, keywordsCited: new Set(allResults.filter(r => r.cited).map(r => r.keyword)).size, avgShareOfVoice: avgSoV, results: allResults };
}

export async function generateAISummary(): Promise<string> {
  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

  const snapshots = await db.select().from(aiVisibilitySnapshots)
    .where(gte(aiVisibilitySnapshots.createdAt, ninetyDaysAgo))
    .orderBy(desc(aiVisibilitySnapshots.createdAt))
    .limit(12);

  const recentChecks = await db.select().from(aiCitationChecks)
    .where(gte(aiCitationChecks.checkedAt, ninetyDaysAgo))
    .orderBy(desc(aiCitationChecks.checkedAt))
    .limit(50);

  const mentions = await db.select().from(brandMentions)
    .where(gte(brandMentions.checkedAt, ninetyDaysAgo))
    .orderBy(desc(brandMentions.checkedAt))
    .limit(20);

  const dataContext = JSON.stringify({
    snapshots: snapshots.map(s => ({ score: s.score, citationRate: s.citationRate, avgSoV: s.avgShareOfVoice, week: s.weekNumber, competitors: s.competitorData })),
    recentChecks: recentChecks.map(c => ({ keyword: c.keyword, model: c.modelName, cited: c.cited, position: c.position, sov: c.shareOfVoice })),
    mentions: mentions.map(m => ({ domain: m.domain, sentiment: m.sentiment, variant: m.brandVariant })),
  });

  try {
    const result = await callAI({
      system: "Du er en norsk SEO-ekspert. Analyser dataene og gi en kort ukentlig oppsummering med nøkkelinnsikter, forbedringer, nedganger, konkurrenttrusler og anbefalte tiltak. Svar på norsk. Maks 500 ord.",
      messages: [{ role: "user", content: `Her er Ditt Produkt sin AI-synlighetsdata:\n${dataContext}` }],
      maxTokens: 800,
      temperature: 0.5,
    });

    if (snapshots.length > 0) {
      await db.update(aiVisibilitySnapshots)
        .set({ aiSummary: result.text })
        .where(eq(aiVisibilitySnapshots.id, snapshots[0].id));
    }

    return result.text;
  } catch (err) {
    logger.warn("AIVisibility", `Summary generation failed: ${err}`);
    return "Kunne ikke generere oppsummering.";
  }
}

export async function getDashboardData() {
  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

  const snapshots = await db.select().from(aiVisibilitySnapshots)
    .where(gte(aiVisibilitySnapshots.createdAt, ninetyDaysAgo))
    .orderBy(desc(aiVisibilitySnapshots.createdAt))
    .limit(12);

  const latestSnapshot = snapshots[0] || null;
  const previousSnapshot = snapshots[1] || null;
  const scoreTrend = latestSnapshot && previousSnapshot ? latestSnapshot.score - previousSnapshot.score : 0;

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const recentChecks = await db.select().from(aiCitationChecks)
    .where(and(
      gte(aiCitationChecks.checkedAt, thirtyDaysAgo),
      isNotNull(aiCitationChecks.modelName),
    ))
    .orderBy(desc(aiCitationChecks.checkedAt));

  const keywordMap = new Map<string, {
    keyword: string;
    models: Record<string, { cited: boolean; position: number | null; responseType: string | null }>;
    serpPosition: number | null;
    sovTotal: number;
    sovCount: number;
  }>();

  for (const check of recentChecks) {
    if (!keywordMap.has(check.keyword)) {
      keywordMap.set(check.keyword, {
        keyword: check.keyword,
        models: {},
        serpPosition: check.serpPosition,
        sovTotal: 0,
        sovCount: 0,
      });
    }
    const entry = keywordMap.get(check.keyword)!;
    entry.sovTotal += (check.shareOfVoice || 0);
    entry.sovCount++;
    if (check.modelName && !entry.models[check.modelName]) {
      entry.models[check.modelName] = {
        cited: check.cited,
        position: check.position,
        responseType: check.responseType,
      };
    }
    if (check.serpPosition && !entry.serpPosition) {
      entry.serpPosition = check.serpPosition;
    }
  }

  const sixtyDaysAgo = new Date();
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
  const olderChecks = await db.select().from(aiCitationChecks)
    .where(and(
      gte(aiCitationChecks.checkedAt, sixtyDaysAgo),
      lte(aiCitationChecks.checkedAt, thirtyDaysAgo),
      isNotNull(aiCitationChecks.modelName),
    ))
    .orderBy(desc(aiCitationChecks.checkedAt));

  const prevKeywordMap = new Map<string, { avgSoV: number; avgPosition: number | null; cited: boolean }>();
  const prevKeywordAgg = new Map<string, { sovTotal: number; sovCount: number; positions: number[]; anyCited: boolean }>();
  for (const check of olderChecks) {
    if (!prevKeywordAgg.has(check.keyword)) {
      prevKeywordAgg.set(check.keyword, { sovTotal: 0, sovCount: 0, positions: [], anyCited: false });
    }
    const agg = prevKeywordAgg.get(check.keyword)!;
    agg.sovTotal += (check.shareOfVoice || 0);
    agg.sovCount++;
    if (check.position) agg.positions.push(check.position);
    if (check.cited) agg.anyCited = true;
  }
  for (const [kw, agg] of prevKeywordAgg.entries()) {
    prevKeywordMap.set(kw, {
      avgSoV: agg.sovCount > 0 ? Math.round(agg.sovTotal / agg.sovCount) : 0,
      avgPosition: agg.positions.length > 0 ? Math.round(agg.positions.reduce((a, b) => a + b, 0) / agg.positions.length * 10) / 10 : null,
      cited: agg.anyCited,
    });
  }

  const keywordResults = Array.from(keywordMap.values()).map(entry => {
    const avgSoV = entry.sovCount > 0 ? Math.round(entry.sovTotal / entry.sovCount) : 0;
    const prev = prevKeywordMap.get(entry.keyword);
    const sovDelta = prev ? avgSoV - prev.avgSoV : null;
    const citedModels = Object.values(entry.models).filter(m => m.cited).length;
    const avgPos = Object.values(entry.models).filter(m => m.position !== null).map(m => m.position!);
    const currentAvgPos = avgPos.length > 0 ? Math.round(avgPos.reduce((a, b) => a + b, 0) / avgPos.length * 10) / 10 : null;
    const positionDelta = prev?.avgPosition && currentAvgPos ? Math.round((prev.avgPosition - currentAvgPos) * 10) / 10 : null;
    return {
      keyword: entry.keyword,
      models: entry.models,
      serpPosition: entry.serpPosition,
      shareOfVoice: avgSoV,
      sovDelta,
      positionDelta,
      previousSoV: prev?.avgSoV ?? null,
      previousCited: prev?.cited ?? null,
      citedModels,
    };
  });

  const mentions = await db.select().from(brandMentions)
    .where(gte(brandMentions.checkedAt, thirtyDaysAgo))
    .orderBy(desc(brandMentions.checkedAt))
    .limit(50);

  const competitorAgg: Record<string, { aiMentions: number }> = {};
  for (const check of recentChecks) {
    if (Array.isArray(check.competitorsCited)) {
      for (const comp of check.competitorsCited) {
        if (!competitorAgg[comp]) competitorAgg[comp] = { aiMentions: 0 };
        competitorAgg[comp].aiMentions++;
      }
    }
  }

  const prevCompAgg: Record<string, number> = {};
  for (const check of olderChecks) {
    if (Array.isArray(check.competitorsCited)) {
      for (const comp of check.competitorsCited) {
        prevCompAgg[comp] = (prevCompAgg[comp] || 0) + 1;
      }
    }
  }

  const latestCompData = (latestSnapshot?.competitorData || []) as Array<{ name: string; mentions: number; avgPosition: number | null; avgSerpPosition: number | null; keywordsTracked: number }>;

  const topCompetitors = Object.entries(competitorAgg)
    .map(([name, data]) => {
      const prevMentions = prevCompAgg[name] ?? null;
      const trend = prevMentions !== null ? data.aiMentions - prevMentions : null;
      const matchingComp = latestCompData.find(c => c.name === name);
      return {
        name,
        aiMentions: data.aiMentions,
        avgAiPosition: matchingComp?.avgPosition ?? null,
        avgSerpPosition: matchingComp?.avgSerpPosition ?? null,
        keywordsTracked: matchingComp?.keywordsTracked ?? 0,
        trend,
      };
    })
    .sort((a, b) => b.aiMentions - a.aiMentions)
    .slice(0, 10);

  const serpFeatures = (latestSnapshot?.serpFeaturesData || { featuredSnippetCount: 0, featuredSnippetOwnCount: 0, paaCount: 0 }) as { featuredSnippetCount: number; featuredSnippetOwnCount: number; paaCount: number };

  return {
    currentScore: latestSnapshot?.score ?? null,
    scoreTrend,
    citationRate: latestSnapshot?.citationRate ?? 0,
    avgShareOfVoice: latestSnapshot?.avgShareOfVoice ?? 0,
    keywordsChecked: latestSnapshot?.keywordsChecked ?? 0,
    keywordsCited: latestSnapshot?.keywordsCited ?? 0,
    serpAvgPosition: latestSnapshot?.serpAvgPosition ?? null,
    visibilityGap: latestSnapshot?.visibilityGap ?? null,
    aiSummary: latestSnapshot?.aiSummary ?? null,
    imageSearchData: latestSnapshot?.imageSearchData ?? [],
    serpFeatures,
    history: snapshots.map(s => ({
      score: s.score,
      citationRate: s.citationRate,
      avgShareOfVoice: s.avgShareOfVoice,
      weekNumber: s.weekNumber,
      createdAt: s.createdAt,
    })).reverse(),
    keywordResults,
    mentions: mentions.map(m => ({
      id: m.id,
      url: m.url,
      pageTitle: m.pageTitle,
      snippet: m.snippet,
      domain: m.domain,
      sentiment: m.sentiment,
      brandVariant: m.brandVariant,
      isOwnSite: m.isOwnSite,
      checkedAt: m.checkedAt,
    })),
    topCompetitors,
    lastCheckedAt: latestSnapshot?.createdAt ?? null,
  };
}
