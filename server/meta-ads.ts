import crypto from "crypto";
import type { InsertAdSpend, InsertAdLevelPerformance } from "@shared/schema";
import { db } from "./db";

const META_API_VERSION = "v21.0";
const META_BASE_URL = `https://graph.facebook.com/${META_API_VERSION}`;
const MAX_CALLS_PER_HOUR = 200;
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2000;

interface DateRange {
  since: string;
  until: string;
}

interface MetaCampaign {
  id: string;
  name: string;
  status: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  reach: number;
  frequency: number;
  cpc: number;
  cpm: number;
  ctr: number;
  date: string;
}

interface MetaAdset {
  id: string;
  name: string;
  campaignId: string;
  campaignName: string;
  status: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  reach: number;
  frequency: number;
  targeting: Record<string, any>;
  date: string;
}

interface MetaAd {
  id: string;
  name: string;
  adsetId: string;
  adsetName: string;
  campaignId: string;
  campaignName: string;
  status: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  reach: number;
  frequency: number;
  ctr: number;
  cpc: number;
  cpa: number;
  creativeId?: string;
  headline?: string;
  primaryText?: string;
  description?: string;
  imageUrl?: string;
  date: string;
}

interface MetaCreative {
  id: string;
  name?: string;
  title?: string;
  body?: string;
  description?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  linkUrl?: string;
  callToAction?: string;
}

let callCount = 0;
let callWindowStart = Date.now();

function resetRateLimitIfNeeded() {
  const now = Date.now();
  if (now - callWindowStart > 3600000) {
    callCount = 0;
    callWindowStart = now;
  }
}

async function rateLimitedFetch(url: string, options?: RequestInit): Promise<Response> {
  resetRateLimitIfNeeded();

  if (callCount >= MAX_CALLS_PER_HOUR) {
    const waitTime = 3600000 - (Date.now() - callWindowStart) + 1000;
    console.warn(`[meta-ads] Rate limit reached (${MAX_CALLS_PER_HOUR}/hr). Waiting ${Math.round(waitTime / 1000)}s`);
    await new Promise(resolve => setTimeout(resolve, waitTime));
    callCount = 0;
    callWindowStart = Date.now();
  }

  callCount++;
  return fetch(url, options);
}

async function metaApiRequest<T>(endpoint: string, accessToken: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${META_BASE_URL}${endpoint}`);
  url.searchParams.set("access_token", accessToken);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const response = await rateLimitedFetch(url.toString());

      if (response.status === 429) {
        const retryAfter = parseInt(response.headers.get("retry-after") || "60", 10);
        console.warn(`[meta-ads] Rate limited (429). Waiting ${retryAfter}s before retry ${attempt + 1}/${MAX_RETRIES}`);
        await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
        continue;
      }

      if (response.status >= 500 && response.status < 600) {
        console.warn(`[meta-ads] Server error (${response.status}). Retry ${attempt + 1}/${MAX_RETRIES}`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * Math.pow(2, attempt)));
        continue;
      }

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Meta API error ${response.status}: ${errorBody}`);
      }

      return await response.json() as T;
    } catch (error: any) {
      lastError = error;
      if (attempt < MAX_RETRIES - 1 && (error.code === "ECONNRESET" || error.code === "ETIMEDOUT")) {
        console.warn(`[meta-ads] Connection error. Retry ${attempt + 1}/${MAX_RETRIES}: ${error.message}`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * Math.pow(2, attempt)));
        continue;
      }
      throw error;
    }
  }

  throw lastError || new Error("Meta API request failed after retries");
}

async function fetchAllPages<T>(endpoint: string, accessToken: string, params: Record<string, string> = {}): Promise<T[]> {
  const results: T[] = [];
  let url: string | null = null;

  const firstPage = await metaApiRequest<{ data: T[]; paging?: { next?: string } }>(endpoint, accessToken, params);
  results.push(...firstPage.data);
  url = firstPage.paging?.next || null;

  while (url) {
    const response = await rateLimitedFetch(url);
    if (!response.ok) break;
    const page = await response.json() as { data: T[]; paging?: { next?: string } };
    results.push(...page.data);
    url = page.paging?.next || null;
  }

  return results;
}

let dbOverrideToken: string | null = null;
let dbOverrideAccountId: string | null = null;

export function setMetaDbCredentials(accessToken: string, accountId: string) {
  dbOverrideToken = accessToken;
  dbOverrideAccountId = accountId;
}

function getAccessToken(): string {
  const token = dbOverrideToken || process.env.META_ADS_ACCESS_TOKEN;
  if (!token) throw new Error("META_ADS_ACCESS_TOKEN not configured. Connect Meta Ads in admin or set environment variable.");
  return token;
}

function getAccountId(): string {
  const id = dbOverrideAccountId || process.env.META_ADS_ACCOUNT_ID;
  if (!id) throw new Error("META_ADS_ACCOUNT_ID not configured. Connect Meta Ads in admin or set environment variable.");
  return id.startsWith("act_") ? id : `act_${id}`;
}

function parseMetaFloat(value: string | number | undefined): number {
  if (value === undefined || value === null) return 0;
  return typeof value === "number" ? value : parseFloat(value) || 0;
}

function parseMetaInt(value: string | number | undefined): number {
  if (value === undefined || value === null) return 0;
  return typeof value === "number" ? Math.round(value) : parseInt(value, 10) || 0;
}

function spendToKroner(spendStr: string | number): number {
  const raw = parseMetaFloat(spendStr);
  return Math.round(raw);
}

function getConversions(actions: Array<{ action_type: string; value: string }> | undefined): number {
  if (!actions || !Array.isArray(actions)) return 0;
  const conversionTypes = ["offsite_conversion.fb_pixel_purchase", "purchase", "omni_purchase", "onsite_conversion.purchase"];
  let total = 0;
  for (const action of actions) {
    if (conversionTypes.includes(action.action_type)) {
      total += parseInt(action.value, 10) || 0;
    }
  }
  return total;
}

export async function fetchMetaCampaigns(accountId?: string, dateRange?: DateRange): Promise<MetaCampaign[]> {
  const token = getAccessToken();
  const actId = accountId || getAccountId();
  const range = dateRange || getDefaultDateRange();

  const fields = "campaign_id,campaign_name,spend,impressions,clicks,reach,frequency,cpc,cpm,ctr,actions";
  const timeRange = JSON.stringify({ since: range.since, until: range.until });

  const rawData = await fetchAllPages<any>(
    `/${actId}/insights`,
    token,
    {
      fields,
      time_range: timeRange,
      level: "campaign",
      time_increment: "1",
      limit: "500",
    }
  );

  return rawData.map((row: any) => ({
    id: row.campaign_id,
    name: row.campaign_name || "Unknown Campaign",
    status: "active",
    spend: spendToKroner(row.spend),
    impressions: parseMetaInt(row.impressions),
    clicks: parseMetaInt(row.clicks),
    conversions: getConversions(row.actions),
    reach: parseMetaInt(row.reach),
    frequency: parseMetaFloat(row.frequency),
    cpc: spendToKroner(row.cpc),
    cpm: spendToKroner(row.cpm),
    ctr: parseMetaFloat(row.ctr),
    date: row.date_start || range.since,
  }));
}

export async function fetchMetaAdsets(accountId?: string, dateRange?: DateRange): Promise<MetaAdset[]> {
  const token = getAccessToken();
  const actId = accountId || getAccountId();
  const range = dateRange || getDefaultDateRange();

  const fields = "campaign_id,campaign_name,adset_id,adset_name,spend,impressions,clicks,reach,frequency,actions";
  const timeRange = JSON.stringify({ since: range.since, until: range.until });

  const rawData = await fetchAllPages<any>(
    `/${actId}/insights`,
    token,
    {
      fields,
      time_range: timeRange,
      level: "adset",
      time_increment: "1",
      limit: "500",
    }
  );

  const adsets: MetaAdset[] = [];

  for (const row of rawData) {
    let targeting: Record<string, any> = {};
    try {
      const adsetDetail = await metaApiRequest<any>(
        `/${row.adset_id}`,
        token,
        { fields: "targeting" }
      );
      targeting = adsetDetail.targeting || {};
    } catch {
    }

    adsets.push({
      id: row.adset_id,
      name: row.adset_name || "Unknown Adset",
      campaignId: row.campaign_id,
      campaignName: row.campaign_name || "Unknown Campaign",
      status: "active",
      spend: spendToKroner(row.spend),
      impressions: parseMetaInt(row.impressions),
      clicks: parseMetaInt(row.clicks),
      conversions: getConversions(row.actions),
      reach: parseMetaInt(row.reach),
      frequency: parseMetaFloat(row.frequency),
      targeting,
      date: row.date_start || range.since,
    });
  }

  return adsets;
}

export async function fetchMetaAds(accountId?: string, dateRange?: DateRange): Promise<MetaAd[]> {
  const token = getAccessToken();
  const actId = accountId || getAccountId();
  const range = dateRange || getDefaultDateRange();

  const fields = "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,reach,frequency,cpc,ctr,actions";
  const timeRange = JSON.stringify({ since: range.since, until: range.until });

  const rawData = await fetchAllPages<any>(
    `/${actId}/insights`,
    token,
    {
      fields,
      time_range: timeRange,
      level: "ad",
      time_increment: "1",
      limit: "500",
    }
  );

  const adCreativeMap = new Map<string, MetaCreative>();

  const uniqueAdIds = Array.from(new Set(rawData.map((r: any) => r.ad_id)));
  const batchSize = 50;
  for (let i = 0; i < uniqueAdIds.length; i += batchSize) {
    const batch = uniqueAdIds.slice(i, i + batchSize);
    try {
      const creatives = await fetchMetaAdCreatives(actId, batch, token);
      for (const c of creatives) {
        adCreativeMap.set(c.id, c);
      }
    } catch (err: any) {
      console.warn(`[meta-ads] Failed to fetch creatives for batch: ${err.message}`);
    }
  }

  return rawData.map((row: any) => {
    const creative = adCreativeMap.get(row.ad_id);
    const clicks = parseMetaInt(row.clicks);
    const conversions = getConversions(row.actions);
    const spend = spendToKroner(row.spend);

    return {
      id: row.ad_id,
      name: row.ad_name || "Unknown Ad",
      adsetId: row.adset_id,
      adsetName: row.adset_name || "",
      campaignId: row.campaign_id,
      campaignName: row.campaign_name || "",
      status: "active",
      spend,
      impressions: parseMetaInt(row.impressions),
      clicks,
      conversions,
      reach: parseMetaInt(row.reach),
      frequency: parseMetaFloat(row.frequency),
      ctr: parseMetaFloat(row.ctr),
      cpc: spendToKroner(row.cpc),
      cpa: conversions > 0 ? Math.round(spend / conversions) : 0,
      creativeId: creative?.id,
      headline: creative?.title,
      primaryText: creative?.body,
      description: creative?.description,
      imageUrl: creative?.imageUrl || creative?.thumbnailUrl,
      date: row.date_start || range.since,
    };
  });
}

export async function fetchMetaAdCreatives(accountId: string, adIds: string[], tokenOverride?: string): Promise<MetaCreative[]> {
  const token = tokenOverride || getAccessToken();
  const creatives: MetaCreative[] = [];

  for (const adId of adIds) {
    try {
      const adData = await metaApiRequest<any>(
        `/${adId}`,
        token,
        { fields: "creative{id,name,title,body,image_url,thumbnail_url,link_url,object_story_spec,asset_feed_spec}" }
      );

      const c = adData.creative;
      if (!c) continue;

      let title = c.title || "";
      let body = c.body || "";
      let description = "";
      let imageUrl = c.image_url || c.thumbnail_url || "";
      let callToAction = "";

      if (c.object_story_spec?.link_data) {
        const linkData = c.object_story_spec.link_data;
        title = title || linkData.name || "";
        body = body || linkData.message || "";
        description = linkData.description || "";
        imageUrl = imageUrl || linkData.image_hash || linkData.picture || "";
        callToAction = linkData.call_to_action?.type || "";
      }

      if (c.asset_feed_spec) {
        const afs = c.asset_feed_spec;
        if (!title && afs.titles?.length > 0) title = afs.titles[0].text || "";
        if (!body && afs.bodies?.length > 0) body = afs.bodies[0].text || "";
        if (!description && afs.descriptions?.length > 0) description = afs.descriptions[0].text || "";
        if (!imageUrl && afs.images?.length > 0) imageUrl = afs.images[0].url || "";
      }

      creatives.push({
        id: adId,
        name: c.name,
        title,
        body,
        description,
        imageUrl,
        thumbnailUrl: c.thumbnail_url,
        linkUrl: c.link_url,
        callToAction,
      });
    } catch (err: any) {
      console.warn(`[meta-ads] Failed to fetch creative for ad ${adId}: ${err.message}`);
    }
  }

  return creatives;
}

export async function refreshLongLivedToken(currentToken: string): Promise<{ accessToken: string; expiresIn: number } | null> {
  try {
    const appId = process.env.META_ADS_APP_ID;
    const appSecret = process.env.META_ADS_APP_SECRET;

    if (!appId || !appSecret) {
      console.warn("[meta-ads] META_ADS_APP_ID and META_ADS_APP_SECRET required for token refresh");
      return null;
    }

    const response = await metaApiRequest<any>(
      "/oauth/access_token",
      "",
      {
        grant_type: "fb_exchange_token",
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: currentToken,
      }
    );

    if (response.access_token) {
      return {
        accessToken: response.access_token,
        expiresIn: response.expires_in || 5184000,
      };
    }

    return null;
  } catch (error: any) {
    console.error(`[meta-ads] Token refresh failed: ${error.message}`);
    return null;
  }
}

export function mapCampaignsToAdSpend(campaigns: MetaCampaign[]): InsertAdSpend[] {
  return campaigns.map(c => ({
    platform: "meta" as const,
    campaignId: c.id,
    campaignName: c.name,
    adsetName: "",
    date: new Date(c.date),
    spend: c.spend,
    impressions: c.impressions,
    clicks: c.clicks,
    conversions: c.conversions,
    reach: c.reach,
    cpm: c.cpm || 0,
    cpc: c.cpc || 0,
    ctr: Math.round(c.ctr * 100),
    currency: "NOK",
  }));
}

export function mapAdsToPerformance(ads: MetaAd[]): InsertAdLevelPerformance[] {
  return ads.map(a => ({
    platform: "meta" as const,
    campaignId: a.campaignId,
    campaignName: a.campaignName,
    adsetId: a.adsetId,
    adsetName: a.adsetName,
    adId: a.id,
    adName: a.name,
    headline: a.headline || null,
    primaryText: a.primaryText || null,
    description: a.description || null,
    imageUrl: a.imageUrl || null,
    impressions: a.impressions,
    clicks: a.clicks,
    conversions: a.conversions,
    spend: a.spend,
    ctr: String(a.ctr),
    cpc: a.cpc,
    cpa: a.cpa,
    roas: "0",
    reach: a.reach,
    frequency: String(a.frequency),
    date: new Date(a.date),
  }));
}

function getDefaultDateRange(): DateRange {
  const now = new Date();
  const until = now.toISOString().split("T")[0];
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  return { since, until };
}

export async function testMetaConnection(accessToken?: string, accountId?: string): Promise<{ success: boolean; accountName?: string; error?: string }> {
  try {
    const token = accessToken || getAccessToken();
    const actId = accountId || getAccountId();

    const result = await metaApiRequest<any>(
      `/${actId}`,
      token,
      { fields: "name,account_status,currency,timezone_name" }
    );

    if (result.name) {
      return {
        success: true,
        accountName: result.name,
      };
    }

    return { success: false, error: "Could not retrieve account information" };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

import { adSpend, adLevelPerformance } from "@shared/schema";

function hashSha256(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  return crypto.createHash("sha256").update(value.toLowerCase().trim()).digest("hex");
}

function normalizePhoneForMeta(phone: string | undefined | null): string | undefined {
  if (!phone) return undefined;
  let p = phone.replace(/[\s\-().]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (!p.startsWith("+")) {
    if (/^\d{8}$/.test(p)) p = "+47" + p;
    else if (p.startsWith("47") && p.length === 10) p = "+" + p;
  }
  return p;
}

export interface HashedUser {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  zipCode?: string;
  country?: string;
  city?: string;
}

async function metaApiPost<T>(endpoint: string, accessToken: string, body: Record<string, unknown>): Promise<T> {
  const url = `${META_BASE_URL}${endpoint}`;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const response = await rateLimitedFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, access_token: accessToken }),
      });

      if (response.status === 429) {
        const retryAfter = parseInt(response.headers.get("retry-after") || "60", 10);
        console.warn(`[meta-ads] Rate limited (429). Waiting ${retryAfter}s before retry ${attempt + 1}/${MAX_RETRIES}`);
        await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
        continue;
      }

      if (response.status >= 500 && response.status < 600) {
        console.warn(`[meta-ads] Server error (${response.status}). Retry ${attempt + 1}/${MAX_RETRIES}`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * Math.pow(2, attempt)));
        continue;
      }

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Meta API error ${response.status}: ${errorBody}`);
      }

      return await response.json() as T;
    } catch (error: any) {
      lastError = error;
      if (attempt < MAX_RETRIES - 1 && (error.code === "ECONNRESET" || error.code === "ETIMEDOUT")) {
        console.warn(`[meta-ads] Connection error. Retry ${attempt + 1}/${MAX_RETRIES}: ${error.message}`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * Math.pow(2, attempt)));
        continue;
      }
      throw error;
    }
  }

  throw lastError || new Error("Meta API POST request failed after retries");
}

export async function createCustomAudience(
  name: string,
  description?: string
): Promise<{ id: string; name: string }> {
  const token = getAccessToken();
  const actId = getAccountId();

  const body: Record<string, unknown> = {
    name,
    subtype: "CUSTOM",
    description: description || name,
    customer_file_source: "USER_PROVIDED_ONLY",
  };

  const result = await metaApiPost<{ id: string }>(
    `/${actId}/customaudiences`,
    token,
    body
  );

  console.log(`[meta-ads] Created Custom Audience "${name}" with ID: ${result.id}`);
  return { id: result.id, name };
}

export async function uploadCustomAudienceUsers(
  audienceId: string,
  users: (HashedUser & { value?: number })[],
  includeValue = false
): Promise<{ audienceId: string; numReceived: number; numInvalidEntries: number }> {
  const token = getAccessToken();

  const schema = includeValue
    ? ["EMAIL", "PHONE", "FN", "LN", "ZIP", "COUNTRY", "CT", "VALUE"]
    : ["EMAIL", "PHONE", "FN", "LN", "ZIP", "COUNTRY", "CT"];

  const data: (string | number | undefined)[][] = users.map(u => {
    const row: (string | number | undefined)[] = [
      hashSha256(u.email),
      hashSha256(normalizePhoneForMeta(u.phone)),
      hashSha256(u.firstName),
      hashSha256(u.lastName),
      hashSha256(u.zipCode),
      hashSha256(u.country || "no"),
      hashSha256(u.city),
    ];
    if (includeValue) {
      row.push(u.value || 0);
    }
    return row;
  });

  const batchSize = 10000;
  let totalReceived = 0;
  let totalInvalid = 0;

  for (let i = 0; i < data.length; i += batchSize) {
    const batch = data.slice(i, i + batchSize);

    const payload: Record<string, unknown> = {
      payload: {
        schema,
        data: batch,
      },
    };

    const result = await metaApiPost<{
      audience_id: string;
      num_received: number;
      num_invalid_entries: number;
      invalid_entry_samples?: Record<string, unknown>;
    }>(
      `/${audienceId}/users`,
      token,
      payload
    );

    totalReceived += result.num_received || 0;
    totalInvalid += result.num_invalid_entries || 0;

    console.log(`[meta-ads] Uploaded batch ${Math.floor(i / batchSize) + 1}: ${result.num_received} received, ${result.num_invalid_entries} invalid`);
  }

  console.log(`[meta-ads] Upload complete for audience ${audienceId}: ${totalReceived} received, ${totalInvalid} invalid`);
  return { audienceId, numReceived: totalReceived, numInvalidEntries: totalInvalid };
}

export async function createLookalikeAudience(
  sourceAudienceId: string,
  name: string,
  ratio: number,
  country: string
): Promise<{ id: string; name: string }> {
  const token = getAccessToken();
  const actId = getAccountId();

  const body: Record<string, unknown> = {
    name,
    subtype: "LOOKALIKE",
    origin_audience_id: sourceAudienceId,
    lookalike_spec: JSON.stringify({
      type: "similarity",
      ratio: Math.max(0.01, Math.min(0.1, ratio)),
      country: country.toUpperCase(),
    }),
  };

  const result = await metaApiPost<{ id: string }>(
    `/${actId}/customaudiences`,
    token,
    body
  );

  console.log(`[meta-ads] Created Lookalike Audience "${name}" (source: ${sourceAudienceId}, ratio: ${ratio}) with ID: ${result.id}`);
  return { id: result.id, name };
}

// Task #2129 — Hent alle aktive/paused-kampanjer på kontoen, uavhengig av om
// de har insights-data i perioden. Brukes til å skrive zero-spend
// placeholder-rader for nye kampanjer slik at budsjett-pacing slipper
// fallback-grenen.
export async function fetchMetaCampaignList(accountId?: string, accessToken?: string): Promise<Array<{ id: string; name: string }>> {
  const token = accessToken || getAccessToken();
  const actId = accountId || getAccountId();
  const rows = await fetchAllPages<{ id: string; name?: string }>(
    `/${actId}/campaigns`,
    token,
    {
      fields: "id,name",
      effective_status: JSON.stringify(["ACTIVE", "PAUSED"]),
      limit: "200",
    },
  );
  return rows.map(r => ({ id: r.id, name: r.name || "Unknown Campaign" }));
}

function eachDateInRange(startDate: Date, endDate: Date): Date[] {
  const dates: Date[] = [];
  const start = new Date(startDate);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setUTCHours(0, 0, 0, 0);
  for (let t = start.getTime(); t <= end.getTime(); t += 86400000) {
    dates.push(new Date(t));
  }
  return dates;
}

export async function syncMetaAdsData(accountId: string, accessToken: string, startDate: Date, endDate: Date): Promise<{ campaigns: number; ads: number }> {
  if (accessToken) {
    setMetaDbCredentials(accessToken, accountId);
  }

  const dateRange: DateRange = {
    since: `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, "0")}-${String(startDate.getDate()).padStart(2, "0")}`,
    until: `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, "0")}-${String(endDate.getDate()).padStart(2, "0")}`,
  };

  const campaigns = await fetchMetaCampaigns(accountId, dateRange);
  const spendRows = mapCampaignsToAdSpend(campaigns);
  for (const row of spendRows) {
    await db.insert(adSpend).values(row).onConflictDoUpdate({
      target: [adSpend.platform, adSpend.campaignId, adSpend.date],
      set: { spend: row.spend, clicks: row.clicks, impressions: row.impressions, conversions: row.conversions, ctr: row.ctr, cpc: row.cpc, campaignName: row.campaignName },
    });
  }

  // Task #2129 — Sørg for at *alle* aktive/paused Meta-kampanjer har en
  // ad_spend-rad per dag i perioden, også de som ikke returnerte insights
  // (typisk helt nye kampanjer uten metrikk). Pacing-tjenesten regner
  // dagrate over 7-dagers-vinduet uten fallback.
  try {
    const allCampaigns = await fetchMetaCampaignList(accountId, accessToken);
    const datesInRange = eachDateInRange(startDate, endDate);
    const seen = new Set(spendRows.map(r => `${r.campaignId}|${(r.date as Date).toISOString().slice(0, 10)}`));
    let placeholders = 0;
    for (const c of allCampaigns) {
      for (const d of datesInRange) {
        const key = `${c.id}|${d.toISOString().slice(0, 10)}`;
        if (seen.has(key)) continue;
        await db.insert(adSpend).values({
          platform: "meta",
          campaignId: c.id,
          campaignName: c.name,
          adsetName: "",
          date: d,
          spend: 0,
          impressions: 0,
          clicks: 0,
          conversions: 0,
          reach: 0,
          cpm: 0,
          cpc: 0,
          ctr: 0,
          currency: "NOK",
        }).onConflictDoNothing({ target: [adSpend.platform, adSpend.campaignId, adSpend.date] });
        placeholders++;
      }
    }
    if (placeholders > 0) console.log(`[MetaAds] Wrote ${placeholders} zero-spend placeholder row(s) for new campaigns`);
  } catch (err: any) {
    console.warn(`[MetaAds] Placeholder zero-spend write failed: ${err?.message || err}`);
  }

  const ads = await fetchMetaAds(accountId, dateRange);
  const perfRows = mapAdsToPerformance(ads);
  for (const row of perfRows) {
    await db.insert(adLevelPerformance).values(row).onConflictDoUpdate({
      target: [adLevelPerformance.platform, adLevelPerformance.adId, adLevelPerformance.date],
      set: { spend: row.spend, clicks: row.clicks, impressions: row.impressions, conversions: row.conversions, ctr: row.ctr, cpc: row.cpc, cpa: row.cpa, roas: row.roas, headline: row.headline, description: row.description, campaignName: row.campaignName },
    });
  }

  console.log(`[MetaAds] Synced ${campaigns.length} campaigns, ${ads.length} ads`);
  return { campaigns: campaigns.length, ads: ads.length };
}

export interface MetaDemographicRow {
  campaignId: string;
  campaignName: string;
  adId: string;
  adName: string;
  date: string;
  ageRange: string | null;
  gender: string | null;
  region: string | null;
  placement: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  revenue: number;
  ctr: string;
}

export async function fetchMetaDemographicBreakdown(
  accountId: string,
  accessToken: string,
  dateRange: { startDate: string; endDate: string }
): Promise<MetaDemographicRow[]> {
  if (accessToken) {
    setMetaDbCredentials(accessToken, accountId);
  }

  const actId = accountId.startsWith("act_") ? accountId : `act_${accountId}`;
  const results: MetaDemographicRow[] = [];

  try {
    const ageGenderData = await fetchAllPages<any>(
      `/${actId}/insights`,
      accessToken,
      {
        fields: "campaign_id,campaign_name,impressions,clicks,spend,actions,action_values",
        breakdowns: "age,gender",
        time_range: JSON.stringify({ since: dateRange.startDate, until: dateRange.endDate }),
        level: "campaign",
        limit: "500",
      }
    );

    for (const row of ageGenderData) {
      const conversions = getConversions(row.actions);
      const revenue = getConversions(row.action_values);
      const impressions = parseInt(row.impressions || "0");
      const clicks = parseInt(row.clicks || "0");
      const spend = spendToKroner(row.spend || "0");
      results.push({
        campaignId: row.campaign_id || "",
        campaignName: row.campaign_name || "",
        adId: row.campaign_id || "",
        adName: row.campaign_name || "",
        date: row.date_start || dateRange.startDate,
        ageRange: row.age || null,
        gender: row.gender || null,
        region: null,
        placement: null,
        impressions,
        clicks,
        conversions,
        spend,
        revenue,
        ctr: impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0",
      });
    }
  } catch (err) {
    console.warn("[MetaAds] Age/gender breakdown failed:", err);
  }

  try {
    const regionData = await fetchAllPages<any>(
      `/${actId}/insights`,
      accessToken,
      {
        fields: "campaign_id,campaign_name,impressions,clicks,spend,actions,action_values",
        breakdowns: "region",
        time_range: JSON.stringify({ since: dateRange.startDate, until: dateRange.endDate }),
        level: "campaign",
        limit: "200",
      }
    );

    for (const row of regionData) {
      const conversions = getConversions(row.actions);
      const revenue = getConversions(row.action_values);
      const impressions = parseInt(row.impressions || "0");
      const clicks = parseInt(row.clicks || "0");
      const spend = spendToKroner(row.spend || "0");
      results.push({
        campaignId: row.campaign_id || "",
        campaignName: row.campaign_name || "",
        adId: row.campaign_id || "",
        adName: row.campaign_name || "",
        date: row.date_start || dateRange.startDate,
        ageRange: null,
        gender: null,
        region: row.region || null,
        placement: null,
        impressions,
        clicks,
        conversions,
        spend,
        revenue,
        ctr: impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0",
      });
    }
  } catch (err) {
    console.warn("[MetaAds] Region breakdown failed:", err);
  }

  try {
    const placementData = await fetchAllPages<any>(
      `/${actId}/insights`,
      accessToken,
      {
        fields: "campaign_id,campaign_name,impressions,clicks,spend,actions,action_values",
        breakdowns: "publisher_platform,platform_position",
        time_range: JSON.stringify({ since: dateRange.startDate, until: dateRange.endDate }),
        level: "campaign",
        limit: "200",
      }
    );

    for (const row of placementData) {
      const conversions = getConversions(row.actions);
      const revenue = getConversions(row.action_values);
      const impressions = parseInt(row.impressions || "0");
      const clicks = parseInt(row.clicks || "0");
      const spend = spendToKroner(row.spend || "0");
      const placement = [row.publisher_platform, row.platform_position].filter(Boolean).join(" — ");
      results.push({
        campaignId: row.campaign_id || "",
        campaignName: row.campaign_name || "",
        adId: row.campaign_id || "",
        adName: row.campaign_name || "",
        date: row.date_start || dateRange.startDate,
        ageRange: null,
        gender: null,
        region: null,
        placement: placement || null,
        impressions,
        clicks,
        conversions,
        spend,
        revenue,
        ctr: impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0",
      });
    }
  } catch (err) {
    console.warn("[MetaAds] Placement breakdown failed:", err);
  }

  return results;
}
