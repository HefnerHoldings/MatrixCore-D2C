import { db } from "./db";
import { adPlatformConnections } from "@shared/schema";
import { eq } from "drizzle-orm";

const GOOGLE_ADS_API_VERSION = "v23";
const GOOGLE_ADS_BASE_URL = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`;
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 3000, 8000];
const RETRYABLE_STATUS_CODES = [429, 500, 503];

interface DateRange {
  startDate: string;
  endDate: string;
}

interface GoogleAdsCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  developerToken: string;
  customerId: string;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

interface CampaignRow {
  campaign: { id: string; name: string; status: string };
  metrics: {
    impressions: string;
    clicks: string;
    costMicros: string;
    conversions: string;
    ctr: string;
    averageCpc: string;
  };
  segments?: { date: string };
}

interface AdGroupRow {
  adGroup: { id: string; name: string; status: string; campaign: string };
  campaign: { id: string; name: string };
  metrics: {
    impressions: string;
    clicks: string;
    costMicros: string;
    conversions: string;
    ctr: string;
    averageCpc: string;
  };
  segments?: { date: string };
}

interface AdRow {
  adGroupAd: {
    ad: {
      id: string;
      name: string;
      responsiveSearchAd?: {
        headlines: Array<{ text: string }>;
        descriptions: Array<{ text: string }>;
      };
      expandedTextAd?: {
        headlinePart1: string;
        headlinePart2: string;
        description: string;
      };
      finalUrls: string[];
    };
    status: string;
  };
  adGroup: { id: string; name: string };
  campaign: { id: string; name: string };
  metrics: {
    impressions: string;
    clicks: string;
    costMicros: string;
    conversions: string;
    ctr: string;
    averageCpc: string;
    costPerConversion: string;
    conversionsValue: string;
  };
  segments?: { date: string };
}

interface SearchTermRow {
  searchTermView: { searchTerm: string };
  adGroup: { id: string; name: string };
  campaign: { id: string; name: string };
  segments: { date: string; searchTermMatchType: string };
  metrics: {
    impressions: string;
    clicks: string;
    costMicros: string;
    conversions: string;
    ctr: string;
    conversionsFromInteractionsRate: string;
  };
}

interface KeywordRow {
  adGroupCriterion: {
    criterionId: string;
    keyword: { text: string; matchType: string };
    qualityInfo?: { qualityScore: number };
    status: string;
  };
  adGroup: { id: string; name: string };
  campaign: { id: string; name: string };
  metrics: {
    impressions: string;
    clicks: string;
    costMicros: string;
    conversions: string;
    ctr: string;
    averageCpc: string;
  };
  segments?: { date: string };
}

export interface CampaignData {
  campaignId: string;
  campaignName: string;
  status: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  cpc: number;
  date?: string;
}

export interface AdGroupData {
  adGroupId: string;
  adGroupName: string;
  campaignId: string;
  campaignName: string;
  status: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  cpc: number;
  date?: string;
}

export interface AdData {
  adId: string;
  adName: string;
  adGroupId: string;
  adGroupName: string;
  campaignId: string;
  campaignName: string;
  headline: string;
  description: string;
  status: string;
  finalUrl: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  cpc: number;
  cpa: number;
  roas: number;
  date?: string;
}

export interface SearchTermData {
  searchTerm: string;
  campaignId: string;
  campaignName: string;
  adGroupId: string;
  adGroupName: string;
  matchType: string;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  ctr: number;
  conversionRate: number;
  date: string;
}

export interface KeywordData {
  keywordId: string;
  keyword: string;
  matchType: string;
  qualityScore: number | null;
  campaignId: string;
  campaignName: string;
  adGroupId: string;
  adGroupName: string;
  status: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  cpc: number;
  date?: string;
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

let dbStoredCredentials: { refreshToken: string; customerId: string } | null = null;

function setDbStoredCredentials(refreshToken: string, customerId: string) {
  dbStoredCredentials = { refreshToken, customerId };
}

function getCredentials(): GoogleAdsCredentials {
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;

  if (!clientId || !clientSecret || !developerToken) {
    throw new Error("Missing Google Ads app credentials: GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET, GOOGLE_ADS_DEVELOPER_TOKEN");
  }

  const refreshToken = dbStoredCredentials?.refreshToken || process.env.GOOGLE_ADS_REFRESH_TOKEN;
  const customerId = dbStoredCredentials?.customerId || process.env.GOOGLE_ADS_CUSTOMER_ID;

  if (!refreshToken || !customerId) {
    throw new Error("Missing Google Ads refresh token or customer ID. Complete OAuth flow or set GOOGLE_ADS_REFRESH_TOKEN + GOOGLE_ADS_CUSTOMER_ID.");
  }

  return {
    clientId,
    clientSecret,
    refreshToken,
    developerToken,
    customerId: customerId.replace(/-/g, ""),
  };
}

function getCredentialsFromConnection(connection: {
  accessToken: string | null;
  refreshToken: string | null;
  accountId: string | null;
}): GoogleAdsCredentials {
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;

  if (!clientId || !clientSecret || !developerToken) {
    throw new Error(
      "Missing Google Ads app credentials. Required: GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET, GOOGLE_ADS_DEVELOPER_TOKEN"
    );
  }

  const refreshToken = connection.refreshToken || process.env.GOOGLE_ADS_REFRESH_TOKEN;
  const customerId = connection.accountId || process.env.GOOGLE_ADS_CUSTOMER_ID;

  if (!refreshToken || !customerId) {
    throw new Error("Missing refresh token or customer ID for Google Ads connection");
  }

  return {
    clientId,
    clientSecret,
    refreshToken,
    developerToken,
    customerId: customerId.replace(/-/g, ""),
  };
}

async function refreshAccessToken(credentials: GoogleAdsCredentials): Promise<string> {
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAt - 60000) {
    return cachedAccessToken.token;
  }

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
    throw new Error(`OAuth2 token refresh failed (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as TokenResponse;

  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };

  try {
    await db
      .update(adPlatformConnections)
      .set({
        tokenExpiresAt: new Date(cachedAccessToken.expiresAt),
        updatedAt: new Date(),
      })
      .where(eq(adPlatformConnections.platform, "google"));
  } catch {}

  return data.access_token;
}

async function executeGaqlQuery(
  credentials: GoogleAdsCredentials,
  query: string,
  retryCount = 0
): Promise<any[]> {
  const accessToken = await refreshAccessToken(credentials);

  const url = `${GOOGLE_ADS_BASE_URL}/customers/${credentials.customerId}/googleAds:searchStream`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": credentials.developerToken,
      "Content-Type": "application/json",
      "login-customer-id": credentials.customerId,
    },
    body: JSON.stringify({ query }),
  });

  if (!response.ok) {
    const errorText = await response.text();

    if (RETRYABLE_STATUS_CODES.includes(response.status) && retryCount < MAX_RETRIES) {
      const delay = RETRY_DELAYS[retryCount] || 8000;
      console.log(
        `[google-ads] Retryable error ${response.status}, retrying in ${delay}ms (attempt ${retryCount + 1}/${MAX_RETRIES})`
      );
      await sleep(delay);
      return executeGaqlQuery(credentials, query, retryCount + 1);
    }

    throw new Error(`Google Ads API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();

  const results: any[] = [];
  if (Array.isArray(data)) {
    for (const batch of data) {
      if (batch.results && Array.isArray(batch.results)) {
        results.push(...batch.results);
      }
    }
  }

  return results;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function microsToKroner(micros: string | number): number {
  const value = typeof micros === "string" ? parseFloat(micros) : micros;
  return Math.round(value / 1_000_000);
}

function microsToKronerDecimal(micros: string | number): number {
  const value = typeof micros === "string" ? parseFloat(micros) : micros;
  return Math.round((value / 1_000_000) * 100) / 100;
}

function safeNumber(val: string | number | undefined, defaultVal = 0): number {
  if (val === undefined || val === null) return defaultVal;
  const n = typeof val === "string" ? parseFloat(val) : val;
  return isNaN(n) ? defaultVal : n;
}

function safePercent(val: string | number | undefined): number {
  const n = safeNumber(val, 0);
  return Math.round(n * 10000) / 100;
}

export async function fetchGoogleCampaigns(
  customerId?: string,
  dateRange?: DateRange
): Promise<CampaignData[]> {
  const credentials = getCredentials();
  if (customerId) {
    credentials.customerId = customerId.replace(/-/g, "");
  }

  const { startDate, endDate } = dateRange || getDefaultDateRange();

  const query = `
    SELECT
      campaign.id,
      campaign.name,
      campaign.status,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.ctr,
      metrics.average_cpc,
      segments.date
    FROM campaign
    WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
      AND campaign.status != 'REMOVED'
    ORDER BY metrics.cost_micros DESC
  `;

  const results = await executeGaqlQuery(credentials, query);

  return results.map((row: CampaignRow) => ({
    campaignId: row.campaign.id,
    campaignName: row.campaign.name,
    status: row.campaign.status,
    spend: microsToKroner(row.metrics.costMicros),
    impressions: safeNumber(row.metrics.impressions),
    clicks: safeNumber(row.metrics.clicks),
    conversions: Math.round(safeNumber(row.metrics.conversions)),
    ctr: safePercent(row.metrics.ctr),
    cpc: microsToKronerDecimal(row.metrics.averageCpc),
    date: row.segments?.date,
  }));
}

export async function fetchGoogleAdGroups(
  customerId?: string,
  dateRange?: DateRange
): Promise<AdGroupData[]> {
  const credentials = getCredentials();
  if (customerId) {
    credentials.customerId = customerId.replace(/-/g, "");
  }

  const { startDate, endDate } = dateRange || getDefaultDateRange();

  const query = `
    SELECT
      ad_group.id,
      ad_group.name,
      ad_group.status,
      campaign.id,
      campaign.name,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.ctr,
      metrics.average_cpc,
      segments.date
    FROM ad_group
    WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
      AND ad_group.status != 'REMOVED'
    ORDER BY metrics.cost_micros DESC
  `;

  const results = await executeGaqlQuery(credentials, query);

  return results.map((row: AdGroupRow) => ({
    adGroupId: row.adGroup.id,
    adGroupName: row.adGroup.name,
    campaignId: row.campaign.id,
    campaignName: row.campaign.name,
    status: row.adGroup.status,
    spend: microsToKroner(row.metrics.costMicros),
    impressions: safeNumber(row.metrics.impressions),
    clicks: safeNumber(row.metrics.clicks),
    conversions: Math.round(safeNumber(row.metrics.conversions)),
    ctr: safePercent(row.metrics.ctr),
    cpc: microsToKronerDecimal(row.metrics.averageCpc),
    date: row.segments?.date,
  }));
}

export async function fetchGoogleAds(
  customerId?: string,
  dateRange?: DateRange
): Promise<AdData[]> {
  const credentials = getCredentials();
  if (customerId) {
    credentials.customerId = customerId.replace(/-/g, "");
  }

  const { startDate, endDate } = dateRange || getDefaultDateRange();

  const query = `
    SELECT
      ad_group_ad.ad.id,
      ad_group_ad.ad.name,
      ad_group_ad.ad.responsive_search_ad.headlines,
      ad_group_ad.ad.responsive_search_ad.descriptions,
      ad_group_ad.ad.expanded_text_ad.headline_part1,
      ad_group_ad.ad.expanded_text_ad.headline_part2,
      ad_group_ad.ad.expanded_text_ad.description,
      ad_group_ad.ad.final_urls,
      ad_group_ad.status,
      ad_group.id,
      ad_group.name,
      campaign.id,
      campaign.name,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.ctr,
      metrics.average_cpc,
      metrics.cost_per_conversion,
      metrics.conversions_value,
      segments.date
    FROM ad_group_ad
    WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
      AND ad_group_ad.status != 'REMOVED'
    ORDER BY metrics.cost_micros DESC
  `;

  const results = await executeGaqlQuery(credentials, query);

  return results.map((row: AdRow) => {
    const ad = row.adGroupAd.ad;
    let headline = ad.name || "";
    let description = "";

    if (ad.responsiveSearchAd) {
      headline = ad.responsiveSearchAd.headlines?.map((h) => h.text).join(" | ") || "";
      description = ad.responsiveSearchAd.descriptions?.map((d) => d.text).join(" | ") || "";
    } else if (ad.expandedTextAd) {
      headline = [ad.expandedTextAd.headlinePart1, ad.expandedTextAd.headlinePart2]
        .filter(Boolean)
        .join(" | ");
      description = ad.expandedTextAd.description || "";
    }

    const spend = microsToKroner(row.metrics.costMicros);
    const conversions = Math.round(safeNumber(row.metrics.conversions));
    const conversionsValue = safeNumber(row.metrics.conversionsValue);

    return {
      adId: ad.id,
      adName: ad.name || headline.substring(0, 50),
      adGroupId: row.adGroup.id,
      adGroupName: row.adGroup.name,
      campaignId: row.campaign.id,
      campaignName: row.campaign.name,
      headline,
      description,
      status: row.adGroupAd.status,
      finalUrl: ad.finalUrls?.[0] || "",
      spend,
      impressions: safeNumber(row.metrics.impressions),
      clicks: safeNumber(row.metrics.clicks),
      conversions,
      ctr: safePercent(row.metrics.ctr),
      cpc: microsToKronerDecimal(row.metrics.averageCpc),
      cpa: conversions > 0 ? Math.round(spend / conversions) : 0,
      roas: spend > 0 ? Math.round((conversionsValue / spend) * 100) / 100 : 0,
      date: row.segments?.date,
    };
  });
}

export async function fetchGoogleSearchTerms(
  customerId?: string,
  dateRange?: DateRange
): Promise<SearchTermData[]> {
  const credentials = getCredentials();
  if (customerId) {
    credentials.customerId = customerId.replace(/-/g, "");
  }

  const { startDate, endDate } = dateRange || getDefaultDateRange();

  const query = `
    SELECT
      search_term_view.search_term,
      ad_group.id,
      ad_group.name,
      campaign.id,
      campaign.name,
      segments.date,
      segments.search_term_match_type,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.ctr,
      metrics.conversions_from_interactions_rate
    FROM search_term_view
    WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
    ORDER BY metrics.cost_micros DESC
    LIMIT 10000
  `;

  const results = await executeGaqlQuery(credentials, query);

  return results.map((row: SearchTermRow) => ({
    searchTerm: row.searchTermView.searchTerm,
    campaignId: row.campaign.id,
    campaignName: row.campaign.name,
    adGroupId: row.adGroup.id,
    adGroupName: row.adGroup.name,
    matchType: row.segments.searchTermMatchType || "UNKNOWN",
    impressions: safeNumber(row.metrics.impressions),
    clicks: safeNumber(row.metrics.clicks),
    conversions: Math.round(safeNumber(row.metrics.conversions)),
    spend: microsToKroner(row.metrics.costMicros),
    ctr: safePercent(row.metrics.ctr),
    conversionRate: safePercent(row.metrics.conversionsFromInteractionsRate),
    date: row.segments.date,
  }));
}

export async function fetchGoogleKeywords(
  customerId?: string,
  dateRange?: DateRange
): Promise<KeywordData[]> {
  const credentials = getCredentials();
  if (customerId) {
    credentials.customerId = customerId.replace(/-/g, "");
  }

  const { startDate, endDate } = dateRange || getDefaultDateRange();

  const query = `
    SELECT
      ad_group_criterion.criterion_id,
      ad_group_criterion.keyword.text,
      ad_group_criterion.keyword.match_type,
      ad_group_criterion.quality_info.quality_score,
      ad_group_criterion.status,
      ad_group.id,
      ad_group.name,
      campaign.id,
      campaign.name,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.ctr,
      metrics.average_cpc,
      segments.date
    FROM keyword_view
    WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
      AND ad_group_criterion.status != 'REMOVED'
    ORDER BY metrics.cost_micros DESC
  `;

  const results = await executeGaqlQuery(credentials, query);

  return results.map((row: KeywordRow) => ({
    keywordId: row.adGroupCriterion.criterionId,
    keyword: row.adGroupCriterion.keyword.text,
    matchType: row.adGroupCriterion.keyword.matchType,
    qualityScore: row.adGroupCriterion.qualityInfo?.qualityScore ?? null,
    campaignId: row.campaign.id,
    campaignName: row.campaign.name,
    adGroupId: row.adGroup.id,
    adGroupName: row.adGroup.name,
    status: row.adGroupCriterion.status,
    spend: microsToKroner(row.metrics.costMicros),
    impressions: safeNumber(row.metrics.impressions),
    clicks: safeNumber(row.metrics.clicks),
    conversions: Math.round(safeNumber(row.metrics.conversions)),
    ctr: safePercent(row.metrics.ctr),
    cpc: microsToKronerDecimal(row.metrics.averageCpc),
    date: row.segments?.date,
  }));
}

export async function testGoogleAdsConnection(
  credentials?: GoogleAdsCredentials
): Promise<{ success: boolean; accountName?: string; error?: string }> {
  try {
    const creds = credentials || getCredentials();
    const accessToken = await refreshAccessToken(creds);

    const url = `${GOOGLE_ADS_BASE_URL}/customers/${creds.customerId}`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "developer-token": creds.developerToken,
        "login-customer-id": creds.customerId,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, error: `API error (${response.status}): ${errorText}` };
    }

    const data = await response.json();
    return {
      success: true,
      accountName: data.descriptiveName || `Customer ${creds.customerId}`,
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function testGoogleAdsConnectionFromDb(): Promise<{
  success: boolean;
  accountName?: string;
  error?: string;
}> {
  try {
    const connections = await db
      .select()
      .from(adPlatformConnections)
      .where(eq(adPlatformConnections.platform, "google"))
      .limit(1);

    if (connections.length === 0) {
      return { success: false, error: "No Google Ads connection configured" };
    }

    const conn = connections[0];
    const credentials = getCredentialsFromConnection(conn);
    return await testGoogleAdsConnection(credentials);
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

function getDefaultDateRange(): DateRange {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 30);

  return {
    startDate: formatDate(startDate),
    endDate: formatDate(endDate),
  };
}

function formatDate(date: Date): string {
  return date.toISOString().split("T")[0];
}

export function getGoogleAdsDateRange(days: number): DateRange {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  return {
    startDate: formatDate(startDate),
    endDate: formatDate(endDate),
  };
}

export function isGoogleAdsConfigured(): boolean {
  return !!(
    process.env.GOOGLE_ADS_CLIENT_ID &&
    process.env.GOOGLE_ADS_CLIENT_SECRET &&
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN
  );
}

import { adSpend, adLevelPerformance, adSearchTerms } from "@shared/schema";
import type { InsertAdSpend, InsertAdLevelPerformance, InsertAdSearchTerm } from "@shared/schema";

export async function syncGoogleAdsData(startDate: Date, endDate: Date): Promise<{ campaigns: number; ads: number; searchTerms: number }> {
  const dateRange: DateRange = {
    startDate: formatDate(startDate),
    endDate: formatDate(endDate),
  };

  const conn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google")).limit(1);
  if (conn.length > 0 && conn[0].refreshToken) {
    setDbStoredCredentials(conn[0].refreshToken, conn[0].accountId || process.env.GOOGLE_ADS_CUSTOMER_ID || "");
    cachedAccessToken = null;
  }

  const customerId = (conn.length > 0 && conn[0].accountId) || process.env.GOOGLE_ADS_CUSTOMER_ID;
  if (!customerId) throw new Error("GOOGLE_ADS_CUSTOMER_ID not set");

  const campaigns = await fetchGoogleCampaigns(customerId, dateRange);
  for (const c of campaigns) {
    const row: InsertAdSpend = {
      platform: "google",
      campaignId: c.campaignId,
      campaignName: c.campaignName,
      spend: c.spend,
      clicks: c.clicks,
      impressions: c.impressions,
      conversions: c.conversions,
      ctr: c.ctr,
      cpc: c.cpc,
      date: c.date ? new Date(c.date) : startDate,
    };
    await db.insert(adSpend).values(row).onConflictDoUpdate({
      target: [adSpend.platform, adSpend.campaignId, adSpend.date],
      set: { spend: row.spend, clicks: row.clicks, impressions: row.impressions, conversions: row.conversions, ctr: row.ctr, cpc: row.cpc, campaignName: row.campaignName },
    });
  }

  const ads = await fetchGoogleAds(customerId, dateRange);
  for (const a of ads) {
    const row: InsertAdLevelPerformance = {
      platform: "google",
      campaignId: a.campaignId,
      campaignName: a.campaignName,
      adId: a.adId,
      adName: a.adName,
      headline: a.headline,
      description: a.description,
      impressions: a.impressions,
      clicks: a.clicks,
      conversions: a.conversions,
      spend: a.spend,
      ctr: String(a.ctr || 0),
      cpc: a.cpc,
      cpa: a.cpa,
      roas: String(a.roas || 0),
      date: a.date ? new Date(a.date) : startDate,
    };
    await db.insert(adLevelPerformance).values(row).onConflictDoUpdate({
      target: [adLevelPerformance.platform, adLevelPerformance.adId, adLevelPerformance.date],
      set: { spend: row.spend, clicks: row.clicks, impressions: row.impressions, conversions: row.conversions, ctr: row.ctr, cpc: row.cpc, cpa: row.cpa, roas: row.roas, headline: row.headline, description: row.description, campaignName: row.campaignName },
    });
  }

  const terms = await fetchGoogleSearchTerms(customerId, dateRange);
  for (const t of terms) {
    const row: InsertAdSearchTerm = {
      searchTerm: t.searchTerm,
      campaignId: t.campaignId,
      adGroupId: t.adGroupId,
      matchType: t.matchType,
      impressions: t.impressions,
      clicks: t.clicks,
      conversions: t.conversions,
      spend: t.spend,
      ctr: String(t.ctr || 0),
      conversionRate: String(t.conversionRate || 0),
      date: new Date(t.date),
    };
    await db.insert(adSearchTerms).values(row).onConflictDoUpdate({
      target: [adSearchTerms.searchTerm, adSearchTerms.campaignId, adSearchTerms.date],
      set: { clicks: row.clicks, impressions: row.impressions, conversions: row.conversions, spend: row.spend, ctr: row.ctr, conversionRate: row.conversionRate, matchType: row.matchType },
    });
  }

  console.log(`[GoogleAds] Synced ${campaigns.length} campaigns, ${ads.length} ads, ${terms.length} search terms`);
  return { campaigns: campaigns.length, ads: ads.length, searchTerms: terms.length };
}
