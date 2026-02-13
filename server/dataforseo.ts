interface KeywordMetrics {
  keyword: string;
  searchVolume: number | null;
  keywordDifficulty: number | null;
  cpc: number | null;
  competition: number | null;
  competitionLevel: string | null;
  monthlySearches: { year: number; month: number; search_volume: number }[];
  searchIntent: string | null;
}

const DATAFORSEO_LOGIN = process.env.DATAFORSEO_LOGIN;
const DATAFORSEO_PASSWORD = process.env.DATAFORSEO_PASSWORD;

function getAuthHeader(): string {
  if (!DATAFORSEO_LOGIN || !DATAFORSEO_PASSWORD) {
    throw new Error("DataForSEO credentials not configured");
  }
  return "Basic " + Buffer.from(`${DATAFORSEO_LOGIN}:${DATAFORSEO_PASSWORD}`).toString("base64");
}

export function isDataForSEOConfigured(): boolean {
  return !!(DATAFORSEO_LOGIN && DATAFORSEO_PASSWORD);
}

export async function getKeywordMetrics(keywords: string[], location: number = 2578, language: string = "no"): Promise<KeywordMetrics[]> {
  if (!isDataForSEOConfigured()) {
    return keywords.map(k => ({
      keyword: k,
      searchVolume: null,
      keywordDifficulty: null,
      cpc: null,
      competition: null,
      competitionLevel: null,
      monthlySearches: [],
      searchIntent: null,
    }));
  }

  try {
    const response = await fetch("https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live", {
      method: "POST",
      headers: {
        "Authorization": getAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify([{
        keywords: keywords.slice(0, 700),
        location_code: location,
        language_code: language,
        sort_by: "search_volume",
      }]),
    });

    if (!response.ok) {
      console.error("DataForSEO error:", response.status, await response.text());
      return keywords.map(k => ({
        keyword: k,
        searchVolume: null,
        keywordDifficulty: null,
        cpc: null,
        competition: null,
        competitionLevel: null,
        monthlySearches: [],
        searchIntent: null,
      }));
    }

    const data = await response.json();
    const results: KeywordMetrics[] = [];

    if (data.tasks?.[0]?.result) {
      for (const item of data.tasks[0].result) {
        results.push({
          keyword: item.keyword,
          searchVolume: item.search_volume ?? null,
          keywordDifficulty: null,
          cpc: item.cpc ?? null,
          competition: item.competition ?? null,
          competitionLevel: item.competition_level ?? null,
          monthlySearches: item.monthly_searches || [],
          searchIntent: null,
        });
      }
    }

    for (const kw of keywords) {
      if (!results.find(r => r.keyword.toLowerCase() === kw.toLowerCase())) {
        results.push({
          keyword: kw,
          searchVolume: null,
          keywordDifficulty: null,
          cpc: null,
          competition: null,
          competitionLevel: null,
          monthlySearches: [],
          searchIntent: null,
        });
      }
    }

    return results;
  } catch (error) {
    console.error("DataForSEO request failed:", error);
    return keywords.map(k => ({
      keyword: k,
      searchVolume: null,
      keywordDifficulty: null,
      cpc: null,
      competition: null,
      competitionLevel: null,
      monthlySearches: [],
      searchIntent: null,
    }));
  }
}

export async function getKeywordDifficulty(keywords: string[], location: number = 2578, language: string = "no"): Promise<Map<string, number>> {
  if (!isDataForSEOConfigured()) {
    return new Map();
  }

  try {
    const response = await fetch("https://api.dataforseo.com/v3/dataforseo_labs/google/bulk_keyword_difficulty/live", {
      method: "POST",
      headers: {
        "Authorization": getAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify([{
        keywords: keywords.slice(0, 1000),
        location_code: location,
        language_code: language,
      }]),
    });

    if (!response.ok) {
      console.error("DataForSEO difficulty error:", response.status);
      return new Map();
    }

    const data = await response.json();
    const difficultyMap = new Map<string, number>();

    if (data.tasks?.[0]?.result) {
      for (const item of data.tasks[0].result) {
        if (item.keyword && item.keyword_difficulty !== undefined) {
          difficultyMap.set(item.keyword.toLowerCase(), item.keyword_difficulty);
        }
      }
    }

    return difficultyMap;
  } catch (error) {
    console.error("DataForSEO difficulty request failed:", error);
    return new Map();
  }
}

export async function enrichKeywords(keywords: string[]): Promise<KeywordMetrics[]> {
  const keywordSet = new Set(keywords.map(k => k.trim().toLowerCase()).filter(k => k.length > 0));
  const uniqueKeywords = Array.from(keywordSet);
  if (uniqueKeywords.length === 0) return [];

  const [volumeResults, difficultyMap] = await Promise.all([
    getKeywordMetrics(uniqueKeywords),
    getKeywordDifficulty(uniqueKeywords),
  ]);

  return volumeResults.map(r => ({
    ...r,
    keywordDifficulty: difficultyMap.get(r.keyword.toLowerCase()) ?? null,
  }));
}
