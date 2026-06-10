import crypto from "crypto";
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

  const OAUTH_RETRY_DELAYS = [500, 2000, 5000];
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= OAUTH_RETRY_DELAYS.length; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[Google OAuth] Token refresh attempt ${attempt + 1}/${OAUTH_RETRY_DELAYS.length + 1} after delay`);
        await new Promise(r => setTimeout(r, OAUTH_RETRY_DELAYS[attempt - 1]));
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
        const err = new Error(`OAuth2 token refresh failed (${response.status}): ${errorText}`);
        if (response.status === 400 || response.status === 401) {
          cachedAccessToken = null;
          console.error("[Google OAuth] Token refresh rejected by Google — refresh token may be invalid or revoked:", errorText);
          throw err;
        }
        lastError = err;
        continue;
      }

      const data = (await response.json()) as TokenResponse;
      cachedAccessToken = {
        token: data.access_token,
        expiresAt: Date.now() + data.expires_in * 1000,
      };
      console.log(`[Google OAuth] Access token refreshed, expires in ${data.expires_in}s`);

      try {
        await db
          .update(adPlatformConnections)
          .set({
            tokenExpiresAt: new Date(cachedAccessToken.expiresAt),
            updatedAt: new Date(),
          })
          .where(eq(adPlatformConnections.platform, "google"));
      } catch (dbErr) {
        console.warn("[Google OAuth] Could not persist token expiry to DB (non-critical):", dbErr);
      }

      return data.access_token;
    } catch (err) {
      if (err instanceof Error && (err.message.includes("(400)") || err.message.includes("(401)"))) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  console.error("[Google OAuth] All token refresh attempts failed:", lastError?.message);
  throw lastError || new Error("OAuth2 token refresh failed after retries");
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

    if (response.status === 401 && retryCount === 0) {
      console.warn("[Google Ads] API returned 401 — clearing token cache and retrying once");
      cachedAccessToken = null;
      return executeGaqlQuery(credentials, query, retryCount + 1);
    }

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

export interface GoogleAdsAccount {
  customerId: string;
  descriptiveName: string;
  currencyCode: string;
  timeZone: string;
  isManager: boolean;
}

export async function listAccessibleCustomers(refreshToken: string): Promise<GoogleAdsAccount[]> {
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;

  if (!clientId || !clientSecret || !developerToken) {
    throw new Error("Missing Google Ads app credentials");
  }

  const tokenResponse = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!tokenResponse.ok) {
    const errorText = await tokenResponse.text();
    throw new Error(`Token refresh failed: ${errorText}`);
  }

  const tokenData = (await tokenResponse.json()) as TokenResponse;
  const accessToken = tokenData.access_token;

  const listUrl = `${GOOGLE_ADS_BASE_URL}/customers:listAccessibleCustomers`;
  const listResponse = await fetch(listUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": developerToken,
    },
  });

  if (!listResponse.ok) {
    const errorText = await listResponse.text();
    throw new Error(`listAccessibleCustomers failed (${listResponse.status}): ${errorText}`);
  }

  const listData = (await listResponse.json()) as { resourceNames: string[] };
  const resourceNames = listData.resourceNames || [];

  const accounts: GoogleAdsAccount[] = [];

  for (const resourceName of resourceNames) {
    const customerId = resourceName.replace("customers/", "");
    try {
      const customerUrl = `${GOOGLE_ADS_BASE_URL}/${resourceName}`;
      const customerResponse = await fetch(customerUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "developer-token": developerToken,
          "login-customer-id": customerId,
        },
      });

      if (customerResponse.ok) {
        const customerData = (await customerResponse.json()) as {
          descriptiveName?: string;
          currencyCode?: string;
          timeZone?: string;
          manager?: boolean;
        };
        accounts.push({
          customerId,
          descriptiveName: customerData.descriptiveName || `Konto ${customerId}`,
          currencyCode: customerData.currencyCode || "NOK",
          timeZone: customerData.timeZone || "Europe/Oslo",
          isManager: customerData.manager || false,
        });
      } else {
        accounts.push({
          customerId,
          descriptiveName: `Konto ${customerId}`,
          currencyCode: "NOK",
          timeZone: "Europe/Oslo",
          isManager: false,
        });
      }
    } catch {
      accounts.push({
        customerId,
        descriptiveName: `Konto ${customerId}`,
        currencyCode: "NOK",
        timeZone: "Europe/Oslo",
        isManager: false,
      });
    }
  }

  return accounts;
}

export function getGoogleAdsConfigStatus(): {
  hasClientId: boolean;
  hasClientSecret: boolean;
  hasDeveloperToken: boolean;
  allSet: boolean;
} {
  const hasClientId = !!process.env.GOOGLE_ADS_CLIENT_ID;
  const hasClientSecret = !!process.env.GOOGLE_ADS_CLIENT_SECRET;
  const hasDeveloperToken = !!process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  return {
    hasClientId,
    hasClientSecret,
    hasDeveloperToken,
    allSet: hasClientId && hasClientSecret && hasDeveloperToken,
  };
}

export interface EnhancedConversionData {
  orderId: string;
  orderValue: number;
  currency?: string;
  conversionAction?: string;
  conversionDateTime?: string;
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  gclid?: string;
}

function normalizeEmailForGoogle(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const [localPart, domain] = trimmed.split("@");
  if (!domain) return trimmed;
  if (domain === "gmail.com" || domain === "googlemail.com") {
    const withoutAlias = localPart.split("+")[0];
    const withoutDots = withoutAlias.replace(/\./g, "");
    return `${withoutDots}@${domain}`;
  }
  return trimmed;
}

function normalizePhoneE164(phone: string): string {
  let cleaned = phone.replace(/[\s\-()\.]/g, "");
  if (cleaned.startsWith("00")) {
    cleaned = "+" + cleaned.slice(2);
  }
  if (!cleaned.startsWith("+")) {
    if (/^\d{8}$/.test(cleaned)) {
      cleaned = "+47" + cleaned;
    } else if (cleaned.startsWith("47") && cleaned.length === 10) {
      cleaned = "+" + cleaned;
    }
  }
  return cleaned;
}

function sha256Hash(value: string): string {
  return crypto.createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export async function uploadEnhancedConversion(orderData: EnhancedConversionData): Promise<{ success: boolean; error?: string }> {
  try {
    const credentials = getCredentials();
    const accessToken = await refreshAccessToken(credentials);

    const conversionAction = orderData.conversionAction || process.env.GOOGLE_ADS_CONVERSION_ACTION || "conversions/purchase";
    const conversionActionResource = conversionAction.startsWith("customers/")
      ? conversionAction
      : `customers/${credentials.customerId}/conversionActions/${conversionAction}`;

    const conversionDateTime = orderData.conversionDateTime || new Date().toISOString().replace("T", " ").replace("Z", "+00:00");

    const userIdentifiers: any[] = [];

    if (orderData.email) {
      const normalizedEmail = normalizeEmailForGoogle(orderData.email);
      userIdentifiers.push({ hashedEmail: sha256Hash(normalizedEmail) });
    }

    if (orderData.phone) {
      const normalizedPhone = normalizePhoneE164(orderData.phone);
      userIdentifiers.push({ hashedPhoneNumber: sha256Hash(normalizedPhone) });
    }

    if (orderData.firstName && orderData.lastName) {
      userIdentifiers.push({
        addressInfo: {
          hashedFirstName: sha256Hash(orderData.firstName),
          hashedLastName: sha256Hash(orderData.lastName),
          countryCode: "NO",
        },
      });
    }

    if (userIdentifiers.length === 0 && !orderData.gclid) {
      return { success: false, error: "No user identifiers or GCLID provided for enhanced conversion" };
    }

    const conversion: any = {
      conversionAction: conversionActionResource,
      conversionDateTime,
      orderId: orderData.orderId,
      conversionValue: orderData.orderValue,
      currencyCode: orderData.currency || "NOK",
    };

    if (orderData.gclid) {
      conversion.gclid = orderData.gclid;
    }

    if (userIdentifiers.length > 0) {
      conversion.userIdentifiers = userIdentifiers;
    }

    const url = `${GOOGLE_ADS_BASE_URL}/customers/${credentials.customerId}:uploadConversionAdjustments`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "developer-token": credentials.developerToken,
        "Content-Type": "application/json",
        "login-customer-id": credentials.customerId,
      },
      body: JSON.stringify({
        conversionAdjustments: [
          {
            adjustmentType: "ENHANCEMENT",
            conversionAction: conversionActionResource,
            orderId: orderData.orderId,
            adjustmentDateTime: conversionDateTime,
            userIdentifiers,
            userAgent: "Ditt Produkt Server/1.0",
          },
        ],
        partialFailure: true,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();

      if (errorText.includes("CONVERSION_NOT_FOUND") || errorText.includes("TOO_RECENT")) {
        const uploadUrl = `${GOOGLE_ADS_BASE_URL}/customers/${credentials.customerId}:uploadClickConversions`;
        const uploadResponse = await fetch(uploadUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "developer-token": credentials.developerToken,
            "Content-Type": "application/json",
            "login-customer-id": credentials.customerId,
          },
          body: JSON.stringify({
            conversions: [conversion],
            partialFailure: true,
          }),
        });

        if (!uploadResponse.ok) {
          const uploadError = await uploadResponse.text();
          console.error(`[GoogleAds] Enhanced conversion upload failed: ${uploadError}`);
          return { success: false, error: `Upload failed (${uploadResponse.status}): ${uploadError}` };
        }

        console.log(`[GoogleAds] Enhanced conversion uploaded via clickConversions for order ${orderData.orderId}`);
        return { success: true };
      }

      console.error(`[GoogleAds] Conversion adjustment failed (${response.status}): ${errorText}`);
      return { success: false, error: `API error (${response.status}): ${errorText}` };
    }

    const result = await response.json();

    if (result.partialFailureError) {
      console.warn(`[GoogleAds] Partial failure for order ${orderData.orderId}:`, JSON.stringify(result.partialFailureError));
    }

    console.log(`[GoogleAds] Enhanced conversion uploaded for order ${orderData.orderId}, value: ${orderData.orderValue} ${orderData.currency || "NOK"}`);
    return { success: true };
  } catch (error: any) {
    console.error(`[GoogleAds] Enhanced conversion error:`, error.message);
    return { success: false, error: error.message };
  }
}

export interface HashedUserData {
  hashedEmail?: string;
  hashedPhone?: string;
  hashedFirstName?: string;
  hashedLastName?: string;
  zipCode?: string;
  countryCode?: string;
}

export function hashUserDataForCustomerMatch(user: {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  zipCode?: string;
  countryCode?: string;
}): HashedUserData {
  const result: HashedUserData = {};
  if (user.email) result.hashedEmail = sha256Hash(normalizeEmailForGoogle(user.email));
  if (user.phone) {
    const normalized = normalizePhoneE164(user.phone);
    result.hashedPhone = sha256Hash(normalized);
  }
  if (user.firstName) result.hashedFirstName = sha256Hash(user.firstName);
  if (user.lastName) result.hashedLastName = sha256Hash(user.lastName);
  if (user.zipCode) result.zipCode = user.zipCode.trim();
  if (user.countryCode) result.countryCode = user.countryCode.trim().toUpperCase();
  return result;
}

export async function createCustomerMatchAudience(
  name: string,
  description?: string
): Promise<{ userListResourceName: string; userListId: string }> {
  const credentials = getCredentials();
  const accessToken = await refreshAccessToken(credentials);

  const url = `${GOOGLE_ADS_BASE_URL}/customers/${credentials.customerId}/userLists:mutate`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": credentials.developerToken,
      "Content-Type": "application/json",
      "login-customer-id": credentials.customerId,
    },
    body: JSON.stringify({
      operations: [
        {
          create: {
            name,
            description: description || `Customer Match audience: ${name}`,
            membershipLifeSpan: 540,
            membershipStatus: "OPEN",
            crmBasedUserList: {
              uploadKeyType: "CONTACT_INFO",
              dataSourceType: "FIRST_PARTY",
            },
          },
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Google Ads create user list failed (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const resourceName = data.results?.[0]?.resourceName;
  if (!resourceName) {
    throw new Error("Google Ads create user list: no resourceName in response");
  }

  const idMatch = resourceName.match(/userLists\/(\d+)/);
  const userListId = idMatch ? idMatch[1] : resourceName;

  console.log(`[GoogleAds] Created Customer Match audience "${name}" → ${resourceName}`);
  return { userListResourceName: resourceName, userListId };
}

export async function uploadCustomerMatchList(
  userListResourceName: string,
  hashedUsers: HashedUserData[],
  clvValues?: number[]
): Promise<{ jobResourceName: string; uploadedCount: number }> {
  if (hashedUsers.length === 0) {
    return { jobResourceName: "", uploadedCount: 0 };
  }

  const credentials = getCredentials();
  const accessToken = await refreshAccessToken(credentials);

  const createJobUrl = `${GOOGLE_ADS_BASE_URL}/customers/${credentials.customerId}/offlineUserDataJobs:create`;

  const createJobResponse = await fetch(createJobUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": credentials.developerToken,
      "Content-Type": "application/json",
      "login-customer-id": credentials.customerId,
    },
    body: JSON.stringify({
      job: {
        type: "CUSTOMER_MATCH_USER_LIST",
        customerMatchUserListMetadata: {
          userList: userListResourceName,
        },
      },
    }),
  });

  if (!createJobResponse.ok) {
    const errorText = await createJobResponse.text();
    throw new Error(`Google Ads create offline data job failed (${createJobResponse.status}): ${errorText}`);
  }

  const createJobData = await createJobResponse.json();
  const jobResourceName = createJobData.resourceName;
  if (!jobResourceName) {
    throw new Error("Google Ads create offline data job: no resourceName in response");
  }

  const includeClv = clvValues && clvValues.length === hashedUsers.length;

  const BATCH_SIZE = 10000;
  for (let i = 0; i < hashedUsers.length; i += BATCH_SIZE) {
    const batch = hashedUsers.slice(i, i + BATCH_SIZE);

    const operations = batch.map((user, batchIdx) => {
      const identifiers: any[] = [];

      if (user.hashedEmail) {
        identifiers.push({ hashedEmail: user.hashedEmail });
      }
      if (user.hashedPhone) {
        identifiers.push({ hashedPhoneNumber: user.hashedPhone });
      }
      if (user.hashedFirstName || user.hashedLastName || user.zipCode || user.countryCode) {
        const addressInfo: any = {};
        if (user.hashedFirstName) addressInfo.hashedFirstName = user.hashedFirstName;
        if (user.hashedLastName) addressInfo.hashedLastName = user.hashedLastName;
        if (user.zipCode) addressInfo.zipCode = user.zipCode;
        if (user.countryCode) addressInfo.countryCode = user.countryCode;
        identifiers.push({ addressInfo });
      }

      const createData: any = {
        userIdentifiers: identifiers,
      };

      if (includeClv) {
        const globalIdx = i + batchIdx;
        createData.transactionAttribute = {
          transactionAmount: clvValues[globalIdx] || 0,
          currencyCode: "NOK",
        };
      }

      return {
        create: createData,
      };
    });

    const addUrl = `${GOOGLE_ADS_BASE_URL}/${jobResourceName}:addOperations`;

    const addResponse = await fetch(addUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "developer-token": credentials.developerToken,
        "Content-Type": "application/json",
        "login-customer-id": credentials.customerId,
      },
      body: JSON.stringify({
        operations,
        enablePartialFailure: true,
      }),
    });

    if (!addResponse.ok) {
      const errorText = await addResponse.text();
      throw new Error(`Google Ads add operations failed (${addResponse.status}): ${errorText}`);
    }
  }

  const runUrl = `${GOOGLE_ADS_BASE_URL}/${jobResourceName}:run`;

  const runResponse = await fetch(runUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": credentials.developerToken,
      "Content-Type": "application/json",
      "login-customer-id": credentials.customerId,
    },
  });

  if (!runResponse.ok) {
    const errorText = await runResponse.text();
    throw new Error(`Google Ads run offline data job failed (${runResponse.status}): ${errorText}`);
  }

  console.log(`[GoogleAds] Uploaded ${hashedUsers.length} users to ${userListResourceName} (job: ${jobResourceName})`);
  return { jobResourceName, uploadedCount: hashedUsers.length };
}

export async function checkCustomerMatchJobStatus(jobResourceName: string): Promise<{ status: string; failureReason?: string }> {
  try {
    const credentials = getCredentials();
    const accessToken = await refreshAccessToken(credentials);

    const query = `SELECT offline_user_data_job.resource_name, offline_user_data_job.status, offline_user_data_job.failure_reason, offline_user_data_job.type FROM offline_user_data_job WHERE offline_user_data_job.resource_name = '${jobResourceName}'`;

    const searchUrl = `${GOOGLE_ADS_BASE_URL}/customers/${credentials.customerId}/googleAds:searchStream`;
    const response = await fetch(searchUrl, {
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
      console.error(`[GoogleAds] Job status check failed: ${errorText}`);
      return { status: "UNKNOWN", failureReason: `API error (${response.status})` };
    }

    const data = await response.json();
    const results = Array.isArray(data) ? data : [data];
    const job = results[0]?.results?.[0]?.offlineUserDataJob;

    if (!job) {
      return { status: "UNKNOWN", failureReason: "Job not found" };
    }

    return {
      status: job.status || "UNKNOWN",
      failureReason: job.failureReason !== "UNSPECIFIED" ? job.failureReason : undefined,
    };
  } catch (error: any) {
    console.error(`[GoogleAds] Job status check error:`, error.message);
    return { status: "UNKNOWN", failureReason: error.message };
  }
}

import { adSpend, adLevelPerformance, adSearchTerms } from "@shared/schema";
import type { InsertAdSpend, InsertAdLevelPerformance, InsertAdSearchTerm } from "@shared/schema";

// Task #2129 — Hent alle aktive/paused Google-kampanjer (uavhengig av om
// de har metrikk-rader i perioden). Brukes til å skrive zero-spend
// placeholder-rader for nye kampanjer slik at budsjett-pacing slipper
// fallback.
export async function fetchGoogleCampaignList(customerId?: string): Promise<Array<{ campaignId: string; campaignName: string }>> {
  const credentials = getCredentials();
  if (customerId) {
    credentials.customerId = customerId.replace(/-/g, "");
  }
  const query = `
    SELECT campaign.id, campaign.name, campaign.status
    FROM campaign
    WHERE campaign.status IN ('ENABLED', 'PAUSED')
  `;
  const results = await executeGaqlQuery(credentials, query);
  return results.map((row: any) => ({
    campaignId: String(row.campaign?.id ?? ""),
    campaignName: String(row.campaign?.name ?? "Unknown Campaign"),
  })).filter(r => r.campaignId);
}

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
  const writtenSpendKeys = new Set<string>();
  for (const c of campaigns) {
    const rowDate = c.date ? new Date(c.date) : startDate;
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
      date: rowDate,
    };
    await db.insert(adSpend).values(row).onConflictDoUpdate({
      target: [adSpend.platform, adSpend.campaignId, adSpend.date],
      set: { spend: row.spend, clicks: row.clicks, impressions: row.impressions, conversions: row.conversions, ctr: row.ctr, cpc: row.cpc, campaignName: row.campaignName },
    });
    writtenSpendKeys.add(`${c.campaignId}|${rowDate.toISOString().slice(0, 10)}`);
  }

  // Task #2129 — Sørg for ad_spend-rad per dag for *alle* aktive/paused
  // Google-kampanjer i perioden, også de uten metrikk-rader (typisk
  // helt nye kampanjer). Pacing-tjenesten regner dagrate uten fallback.
  try {
    const allCampaigns = await fetchGoogleCampaignList(customerId);
    const start = new Date(startDate);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setUTCHours(0, 0, 0, 0);
    let placeholders = 0;
    for (const c of allCampaigns) {
      for (let t = start.getTime(); t <= end.getTime(); t += 86400000) {
        const d = new Date(t);
        const key = `${c.campaignId}|${d.toISOString().slice(0, 10)}`;
        if (writtenSpendKeys.has(key)) continue;
        await db.insert(adSpend).values({
          platform: "google",
          campaignId: c.campaignId,
          campaignName: c.campaignName,
          spend: 0,
          clicks: 0,
          impressions: 0,
          conversions: 0,
          ctr: 0,
          cpc: 0,
          date: d,
        }).onConflictDoNothing({ target: [adSpend.platform, adSpend.campaignId, adSpend.date] });
        placeholders++;
      }
    }
    if (placeholders > 0) console.log(`[GoogleAds] Wrote ${placeholders} zero-spend placeholder row(s) for new campaigns`);
  } catch (err: any) {
    console.warn(`[GoogleAds] Placeholder zero-spend write failed: ${err?.message || err}`);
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

export interface GoogleDemographicRow {
  campaignId: string;
  campaignName: string;
  adId: string;
  adName: string;
  date: string;
  ageRange: string | null;
  gender: string | null;
  region: string | null;
  device: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  revenue: number;
  ctr: string;
}

export async function fetchGoogleDemographicBreakdown(
  customerId?: string,
  dateRange?: DateRange
): Promise<GoogleDemographicRow[]> {
  const credentials = getCredentials();
  if (customerId) {
    credentials.customerId = customerId.replace(/-/g, "");
  }

  const { startDate, endDate } = dateRange || getDefaultDateRange();
  const results: GoogleDemographicRow[] = [];

  const ageGenderQuery = `
    SELECT
      campaign.id,
      campaign.name,
      ad_group_ad.ad.id,
      ad_group_ad.ad.name,
      ad_group_criterion.age_range_type,
      ad_group_criterion.gender_type,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.conversions_value,
      metrics.ctr,
      segments.date,
      segments.device
    FROM age_range_view
    WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
    ORDER BY metrics.cost_micros DESC
    LIMIT 500
  `;

  try {
    const ageRows = await executeGaqlQuery(credentials, ageGenderQuery);
    for (const row of ageRows) {
      results.push({
        campaignId: row.campaign?.id || "",
        campaignName: row.campaign?.name || "",
        adId: row.adGroupAd?.ad?.id || row.campaign?.id || "",
        adName: row.adGroupAd?.ad?.name || "",
        date: row.segments?.date || startDate,
        ageRange: row.adGroupCriterion?.ageRangeType || null,
        gender: null,
        region: null,
        device: row.segments?.device || null,
        impressions: safeNumber(row.metrics?.impressions),
        clicks: safeNumber(row.metrics?.clicks),
        conversions: Math.round(safeNumber(row.metrics?.conversions)),
        spend: microsToKroner(row.metrics?.costMicros || "0"),
        revenue: Math.round(safeNumber(row.metrics?.conversionsValue)),
        ctr: String(safePercent(row.metrics?.ctr)),
      });
    }
  } catch (err) {
    console.warn("[GoogleAds] Age range query failed:", err);
  }

  const genderQuery = `
    SELECT
      campaign.id,
      campaign.name,
      ad_group_criterion.gender_type,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.conversions_value,
      metrics.ctr,
      segments.date,
      segments.device
    FROM gender_view
    WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
    ORDER BY metrics.cost_micros DESC
    LIMIT 500
  `;

  try {
    const genderRows = await executeGaqlQuery(credentials, genderQuery);
    for (const row of genderRows) {
      results.push({
        campaignId: row.campaign?.id || "",
        campaignName: row.campaign?.name || "",
        adId: row.campaign?.id || "",
        adName: "",
        date: row.segments?.date || startDate,
        ageRange: null,
        gender: row.adGroupCriterion?.genderType || null,
        region: null,
        device: row.segments?.device || null,
        impressions: safeNumber(row.metrics?.impressions),
        clicks: safeNumber(row.metrics?.clicks),
        conversions: Math.round(safeNumber(row.metrics?.conversions)),
        spend: microsToKroner(row.metrics?.costMicros || "0"),
        revenue: Math.round(safeNumber(row.metrics?.conversionsValue)),
        ctr: String(safePercent(row.metrics?.ctr)),
      });
    }
  } catch (err) {
    console.warn("[GoogleAds] Gender query failed:", err);
  }

  const locationQuery = `
    SELECT
      campaign.id,
      campaign.name,
      campaign_criterion.location.geo_target_constant,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.conversions_value,
      metrics.ctr,
      segments.date
    FROM location_view
    WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
    ORDER BY metrics.cost_micros DESC
    LIMIT 200
  `;

  try {
    const locationRows = await executeGaqlQuery(credentials, locationQuery);
    for (const row of locationRows) {
      results.push({
        campaignId: row.campaign?.id || "",
        campaignName: row.campaign?.name || "",
        adId: row.campaign?.id || "",
        adName: "",
        date: row.segments?.date || startDate,
        ageRange: null,
        gender: null,
        region: row.campaignCriterion?.location?.geoTargetConstant || "Ukjent",
        device: null,
        impressions: safeNumber(row.metrics?.impressions),
        clicks: safeNumber(row.metrics?.clicks),
        conversions: Math.round(safeNumber(row.metrics?.conversions)),
        spend: microsToKroner(row.metrics?.costMicros || "0"),
        revenue: Math.round(safeNumber(row.metrics?.conversionsValue)),
        ctr: String(safePercent(row.metrics?.ctr)),
      });
    }
  } catch (err) {
    console.warn("[GoogleAds] Location query failed:", err);
  }

  return results;
}
