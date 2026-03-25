import { logger } from "./logger";

export async function webSearch(query: string): Promise<{
  searchAnswer?: string;
  results: Array<{ title: string; url: string; snippet: string }>;
}> {
  try {
    const response = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=5`, {
      headers: {
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
        "X-Subscription-Token": process.env.BRAVE_SEARCH_API_KEY || "",
      },
    });

    if (!response.ok) {
      logger.warn("WebSearch", `Search failed with status ${response.status}`);
      return { results: [], searchAnswer: "Søket kunne ikke utføres — ingen søke-API tilgjengelig." };
    }

    const data = await response.json() as any;
    const results = (data.web?.results || []).slice(0, 5).map((r: any) => ({
      title: r.title || "",
      url: r.url || "",
      snippet: r.description || "",
    }));

    return {
      searchAnswer: data.query?.altered || undefined,
      results,
    };
  } catch (error: any) {
    logger.warn("WebSearch", `Search error: ${error.message}`);
    return {
      results: [],
      searchAnswer: `Søket feilet: ${error.message}. Du kan foreslå at brukeren søker manuelt.`,
    };
  }
}
