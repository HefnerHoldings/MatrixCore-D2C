import { db } from "./db";
import { adPlatformConnections, keywordRankings, articles } from "@shared/schema";
import { eq, and, gte, desc, sql } from "drizzle-orm";

const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GSC_API_BASE = "https://www.googleapis.com/webmasters/v3";
const GSC_SEARCHANALYTICS_URL = "https://searchconsole.googleapis.com/webmasters/v3";
const PLATFORM_KEY = "google_search_console";

interface GSCCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  siteUrl: string;
}

interface GSCTokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

export interface GSCPerformanceRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GSCPerformanceResult {
  rows: GSCPerformanceRow[];
  responseAggregationType: string;
}

export interface GSCIndexStatus {
  inspectionResult?: {
    indexStatusResult?: {
      verdict: string;
      coverageState: string;
      lastCrawlTime: string;
      pageFetchState: string;
      robotsTxtState: string;
      indexingState: string;
    };
  };
}

export interface GSCSyncResult {
  keywordsChecked: number;
  keywordsSaved: number;
  topKeywords: { keyword: string; clicks: number; impressions: number; position: number }[];
  errors: string[];
}

function getBaseUrl(): string {
  return process.env.PUBLIC_BASE_URL || process.env.BASE_URL || "https://betakaroten.plus";
}

export function getSiteUrl(): string {
  return process.env.GSC_SITE_URL || getBaseUrl();
}

export function isGSCConfigured(): boolean {
  return !!(process.env.GOOGLE_ADS_CLIENT_ID && process.env.GOOGLE_ADS_CLIENT_SECRET);
}

async function getGSCConnection(): Promise<{ refreshToken: string; accountId: string | null } | null> {
  const conn = await db.select().from(adPlatformConnections)
    .where(eq(adPlatformConnections.platform, PLATFORM_KEY))
    .limit(1);

  if (conn.length === 0 || !conn[0].refreshToken) return null;
  return { refreshToken: conn[0].refreshToken, accountId: conn[0].accountId };
}

export class GSCAuthError extends Error {
  public statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "GSCAuthError";
    this.statusCode = statusCode;
  }
}

async function getAccessToken(credentials: GSCCredentials): Promise<string> {
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: credentials.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    const isAuthError = response.status === 401 || response.status === 400;
    await db.update(adPlatformConnections)
      .set({
        syncError: isAuthError
          ? `INVALID_REFRESH_TOKEN: ${errorText}`
          : `Token refresh failed (${response.status}): ${errorText}`,
        consecutiveErrors: sql`COALESCE(${adPlatformConnections.consecutiveErrors}, 0) + 1`,
        updatedAt: new Date(),
      })
      .where(eq(adPlatformConnections.platform, PLATFORM_KEY));
    if (isAuthError) {
      throw new GSCAuthError(`GSC refresh token is invalid or expired. Please re-connect.`, response.status);
    }
    throw new Error(`GSC OAuth2 token refresh failed (${response.status}): ${errorText}`);
  }

  const tokenData = await response.json() as GSCTokenResponse;
  return tokenData.access_token;
}

async function getCredentials(): Promise<GSCCredentials> {
  const conn = await getGSCConnection();
  if (!conn) throw new Error("Google Search Console not connected");

  return {
    clientId: process.env.GOOGLE_ADS_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET!,
    refreshToken: conn.refreshToken,
    siteUrl: getSiteUrl(),
  };
}

export async function gscApiFetch(path: string, options: RequestInit = {}): Promise<any> {
  const credentials = await getCredentials();
  const accessToken = await getAccessToken(credentials);

  const url = path.startsWith("http") ? path : `${GSC_SEARCHANALYTICS_URL}${path}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`GSC API error (${response.status}): ${errorText}`);
  }

  return response.json();
}

export async function fetchSearchPerformance(
  startDate: string,
  endDate: string,
  dimensions: string[] = ["query"],
  rowLimit: number = 1000,
  startRow: number = 0,
): Promise<GSCPerformanceResult> {
  const siteUrl = getSiteUrl();
  const encodedSite = encodeURIComponent(siteUrl);

  const body: any = {
    startDate,
    endDate,
    dimensions,
    rowLimit,
    startRow,
    aggregationType: "auto",
  };

  return await gscApiFetch(
    `/sites/${encodedSite}/searchAnalytics/query`,
    { method: "POST", body: JSON.stringify(body) },
  );
}

export async function fetchSearchPerformanceByPage(
  startDate: string,
  endDate: string,
  rowLimit: number = 500,
): Promise<GSCPerformanceResult> {
  return fetchSearchPerformance(startDate, endDate, ["page"], rowLimit);
}

export async function fetchSearchPerformanceByQueryAndPage(
  startDate: string,
  endDate: string,
  rowLimit: number = 2000,
): Promise<GSCPerformanceResult> {
  return fetchSearchPerformance(startDate, endDate, ["query", "page"], rowLimit);
}

export async function inspectUrl(url: string): Promise<GSCIndexStatus> {
  const siteUrl = getSiteUrl();
  const accessToken = await getAccessToken(await getCredentials());

  const response = await fetch("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      inspectionUrl: url,
      siteUrl: siteUrl,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`URL Inspection API error (${response.status}): ${errorText}`);
  }

  return response.json();
}

export async function listSitemaps(): Promise<any> {
  const siteUrl = getSiteUrl();
  const encodedSite = encodeURIComponent(siteUrl);
  return gscApiFetch(`/sites/${encodedSite}/sitemaps`);
}

export async function submitSitemap(sitemapUrl: string): Promise<void> {
  const siteUrl = getSiteUrl();
  const encodedSite = encodeURIComponent(siteUrl);
  const encodedSitemap = encodeURIComponent(sitemapUrl);

  const credentials = await getCredentials();
  const accessToken = await getAccessToken(credentials);

  const response = await fetch(
    `${GSC_SEARCHANALYTICS_URL}/sites/${encodedSite}/sitemaps/${encodedSitemap}`,
    {
      method: "PUT",
      headers: { "Authorization": `Bearer ${accessToken}` },
    },
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Sitemap submit error (${response.status}): ${errorText}`);
  }
}

export async function testGSCConnection(): Promise<{ success: boolean; error?: string; siteUrl?: string }> {
  try {
    const conn = await getGSCConnection();
    if (!conn) return { success: false, error: "No Google Search Console connection configured" };

    const credentials = await getCredentials();
    const accessToken = await getAccessToken(credentials);

    const siteUrl = getSiteUrl();
    const encodedSite = encodeURIComponent(siteUrl);
    const response = await fetch(`${GSC_SEARCHANALYTICS_URL}/sites/${encodedSite}`, {
      headers: { "Authorization": `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, error: `API error (${response.status}): ${errorText}` };
    }

    await db.update(adPlatformConnections)
      .set({ syncError: null, consecutiveErrors: 0, updatedAt: new Date() })
      .where(eq(adPlatformConnections.platform, PLATFORM_KEY));

    return { success: true, siteUrl };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function syncGSCData(): Promise<GSCSyncResult> {
  const result: GSCSyncResult = {
    keywordsChecked: 0,
    keywordsSaved: 0,
    topKeywords: [],
    errors: [],
  };

  try {
    const now = new Date();
    const endDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    const startDate = new Date(endDate.getTime() - 28 * 24 * 60 * 60 * 1000);

    const formatDate = (d: Date) => d.toISOString().split("T")[0];

    const queryData = await fetchSearchPerformance(
      formatDate(startDate),
      formatDate(endDate),
      ["query"],
      1000,
    );

    if (!queryData.rows || queryData.rows.length === 0) {
      result.errors.push("No data returned from GSC");
      return result;
    }

    result.keywordsChecked = queryData.rows.length;

    const publishedArticles = await db.select({
      id: articles.id,
      slug: articles.slug,
      searchPhrase: articles.searchPhrase,
      keywords: articles.keywords,
    }).from(articles).where(eq(articles.status, "published"));

    const keywordToArticle = new Map<string, string>();
    for (const a of publishedArticles) {
      if (a.searchPhrase) {
        keywordToArticle.set(a.searchPhrase.trim().toLowerCase(), a.id);
      }
      if (a.keywords) {
        for (const kw of a.keywords.split(",")) {
          const trimmed = kw.trim().toLowerCase();
          if (trimmed && !keywordToArticle.has(trimmed)) {
            keywordToArticle.set(trimmed, a.id);
          }
        }
      }
    }

    const existingRankings = await db.select({
      keyword: keywordRankings.keyword,
      position: keywordRankings.position,
    }).from(keywordRankings)
      .orderBy(desc(keywordRankings.checkedAt))
      .limit(500);

    const previousPositions = new Map<string, number>();
    for (const r of existingRankings) {
      const kw = r.keyword.toLowerCase();
      if (!previousPositions.has(kw)) {
        previousPositions.set(kw, r.position ?? 0);
      }
    }

    const sorted = queryData.rows.sort((a, b) => b.clicks - a.clicks);

    for (const row of sorted) {
      const keyword = row.keys[0];
      if (!keyword) continue;

      const kwLower = keyword.toLowerCase();
      const articleId = keywordToArticle.get(kwLower) || null;
      const prevPos = previousPositions.get(kwLower) ?? null;

      try {
        await db.insert(keywordRankings).values({
          keyword: keyword,
          position: Math.round(row.position),
          previousPosition: prevPos,
          searchVolume: row.impressions,
          url: null,
          articleId: articleId,
        });
        result.keywordsSaved++;
      } catch (err: any) {
        if (!err.message?.includes("duplicate")) {
          result.errors.push(`Failed to save ranking for "${keyword}": ${err.message}`);
        }
      }
    }

    result.topKeywords = sorted.slice(0, 20).map(row => ({
      keyword: row.keys[0],
      clicks: row.clicks,
      impressions: row.impressions,
      position: Math.round(row.position * 10) / 10,
    }));

    await db.update(adPlatformConnections)
      .set({
        lastSyncAt: now,
        lastSuccessfulSync: now,
        syncError: null,
        consecutiveErrors: 0,
        updatedAt: now,
      })
      .where(eq(adPlatformConnections.platform, PLATFORM_KEY));

    const { systemEvents } = await import("@shared/schema");
    await db.insert(systemEvents).values({
      type: "gsc_sync",
      title: `GSC-synk fullført: ${result.keywordsSaved} søkeord`,
      detail: `Topp: ${result.topKeywords.slice(0, 5).map(k => `${k.keyword} (pos ${k.position})`).join(", ")}`,
      severity: "info",
    });

  } catch (error: any) {
    result.errors.push(error.message);
    console.error("[GSC] Sync error:", error);

    await db.update(adPlatformConnections)
      .set({
        syncError: error.message,
        consecutiveErrors: sql`COALESCE(${adPlatformConnections.consecutiveErrors}, 0) + 1`,
        lastSyncAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(adPlatformConnections.platform, PLATFORM_KEY));
  }

  return result;
}

export interface GSCComparisonResult {
  current: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    startDate: string;
    endDate: string;
  };
  previous: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    startDate: string;
    endDate: string;
  };
  changes: {
    clicks: { value: number; percent: number };
    impressions: { value: number; percent: number };
    ctr: { value: number; percent: number };
    position: { value: number; percent: number };
  };
}

export async function fetchPerformanceComparison(): Promise<GSCComparisonResult> {
  const now = new Date();
  const endDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  const currentStart = new Date(endDate.getTime() - 28 * 24 * 60 * 60 * 1000);
  const previousEnd = new Date(currentStart.getTime() - 1 * 24 * 60 * 60 * 1000);
  const previousStart = new Date(previousEnd.getTime() - 28 * 24 * 60 * 60 * 1000);

  const formatDate = (d: Date) => d.toISOString().split("T")[0];

  const [currentData, previousData] = await Promise.all([
    fetchSearchPerformance(formatDate(currentStart), formatDate(endDate), ["query"], 5000),
    fetchSearchPerformance(formatDate(previousStart), formatDate(previousEnd), ["query"], 5000),
  ]);

  const sumMetrics = (rows: GSCPerformanceRow[] | undefined) => {
    if (!rows || rows.length === 0) return { clicks: 0, impressions: 0, ctr: 0, position: 0 };
    const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
    const totalImpressions = rows.reduce((s, r) => s + r.impressions, 0);
    const avgPosition = rows.reduce((s, r) => s + r.position * r.impressions, 0) / (totalImpressions || 1);
    return {
      clicks: totalClicks,
      impressions: totalImpressions,
      ctr: totalImpressions > 0 ? totalClicks / totalImpressions : 0,
      position: Math.round(avgPosition * 10) / 10,
    };
  };

  const current = sumMetrics(currentData.rows);
  const previous = sumMetrics(previousData.rows);

  const pctChange = (curr: number, prev: number) =>
    prev === 0 ? (curr > 0 ? 100 : 0) : Math.round(((curr - prev) / prev) * 1000) / 10;

  return {
    current: { ...current, startDate: formatDate(currentStart), endDate: formatDate(endDate) },
    previous: { ...previous, startDate: formatDate(previousStart), endDate: formatDate(previousEnd) },
    changes: {
      clicks: { value: current.clicks - previous.clicks, percent: pctChange(current.clicks, previous.clicks) },
      impressions: { value: current.impressions - previous.impressions, percent: pctChange(current.impressions, previous.impressions) },
      ctr: { value: Math.round((current.ctr - previous.ctr) * 10000) / 100, percent: pctChange(current.ctr, previous.ctr) },
      position: { value: Math.round((current.position - previous.position) * 10) / 10, percent: pctChange(current.position, previous.position) },
    },
  };
}

export async function getQuickWinKeywords(): Promise<{
  keyword: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  opportunity: string;
}[]> {
  const now = new Date();
  const endDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  const startDate = new Date(endDate.getTime() - 28 * 24 * 60 * 60 * 1000);
  const formatDate = (d: Date) => d.toISOString().split("T")[0];

  const data = await fetchSearchPerformance(
    formatDate(startDate),
    formatDate(endDate),
    ["query"],
    2000,
  );

  if (!data.rows) return [];

  const quickWins = data.rows
    .filter(row => {
      const pos = row.position;
      const impressions = row.impressions;
      return pos >= 4 && pos <= 20 && impressions >= 10;
    })
    .map(row => {
      let opportunity = "";
      if (row.position <= 10 && row.ctr < 0.05) {
        opportunity = "low_ctr";
      } else if (row.position > 10 && row.position <= 20) {
        opportunity = "push_to_page_1";
      } else if (row.position <= 10 && row.impressions > 100) {
        opportunity = "high_volume_improvable";
      } else {
        opportunity = "general";
      }

      return {
        keyword: row.keys[0],
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: Math.round(row.ctr * 10000) / 100,
        position: Math.round(row.position * 10) / 10,
        opportunity,
      };
    })
    .sort((a, b) => {
      const scoreA = a.impressions * (1 / a.position);
      const scoreB = b.impressions * (1 / b.position);
      return scoreB - scoreA;
    })
    .slice(0, 50);

  return quickWins;
}

export async function getIndexingStatus(urls: string[]): Promise<{
  url: string;
  indexed: boolean;
  verdict: string;
  lastCrawled: string | null;
  error?: string;
}[]> {
  const results = [];

  for (const url of urls.slice(0, 10)) {
    try {
      const inspection = await inspectUrl(url);
      const indexResult = inspection.inspectionResult?.indexStatusResult;

      results.push({
        url,
        indexed: indexResult?.verdict === "PASS",
        verdict: indexResult?.verdict || "UNKNOWN",
        lastCrawled: indexResult?.lastCrawlTime || null,
      });

      await new Promise(resolve => setTimeout(resolve, 1200));
    } catch (error: any) {
      results.push({
        url,
        indexed: false,
        verdict: "ERROR",
        lastCrawled: null,
        error: error.message,
      });
    }
  }

  return results;
}

// =====================================================================
// Task #448 — daglig page-metric-pull til gsc_metrics. Knytter rader til
// articles ved å matche slug-en mot URL-en GSC returnerer. Idempotent
// pga. unique-index på (date, page_url, COALESCE(query, '')).
// =====================================================================

export async function syncGscPageMetrics(args: {
  daysBack?: number;
} = {}): Promise<{ synced: number; matchedArticles: number; errors: string[] }> {
  const errors: string[] = [];
  let synced = 0;
  let matchedArticles = 0;

  if (!isGSCConfigured()) {
    return { synced: 0, matchedArticles: 0, errors: ["GSC ikke konfigurert"] };
  }

  // GSC-data har 2-3 dagers etterslep. Standard er å hente i går's data.
  const daysBack = Math.max(1, args.daysBack ?? 1);
  const target = new Date();
  target.setUTCDate(target.getUTCDate() - daysBack);
  // Task #448 — normaliser til dag-grense (00:00 UTC) før insert. Unique-
  // nøkkelen er (date, pageUrl, query) — uten dag-normalisering kan re-kjøring
  // av jobben på en ny tid produsere "duplikater" for logisk samme dag.
  target.setUTCHours(0, 0, 0, 0);
  const dateStr = target.toISOString().slice(0, 10);

  try {
    const { db } = await import("./db");
    const { gscMetrics } = await import("@shared/schema");
    const { articles } = await import("@shared/schema");

    // Bygg slug→articleId-oppslag én gang.
    const allArticles = await db
      .select({ id: articles.id, slug: articles.slug })
      .from(articles);
    const slugToId = new Map<string, string>();
    for (const a of allArticles) slugToId.set(a.slug, a.id);

    const result = await fetchSearchPerformanceByQueryAndPage(dateStr, dateStr, 5000);
    for (const row of result.rows ?? []) {
      const query = row.keys?.[0] ?? "";
      const pageUrl = row.keys?.[1] ?? "";
      if (!pageUrl) continue;

      // Match artikkel via siste segment av URL-en (slug).
      let articleId: string | null = null;
      try {
        const u = new URL(pageUrl);
        const lastSeg = u.pathname.replace(/\/+$/, "").split("/").pop() ?? "";
        if (lastSeg && slugToId.has(lastSeg)) {
          articleId = slugToId.get(lastSeg) ?? null;
          matchedArticles += 1;
        }
      } catch {
        // ugyldig URL — ignorer
      }

      try {
        await db
          .insert(gscMetrics)
          .values({
            date: target,
            articleId,
            pageUrl,
            query,
            clicks: Number(row.clicks ?? 0),
            impressions: Number(row.impressions ?? 0),
            ctr: Number(row.ctr ?? 0),
            position: Number(row.position ?? 0),
          })
          .onConflictDoNothing();
        synced += 1;
      } catch (err) {
        errors.push(`row insert ${pageUrl}: ${String(err)}`);
      }
    }
  } catch (err) {
    errors.push(`gsc fetch: ${String(err)}`);
  }

  return { synced, matchedArticles, errors };
}
