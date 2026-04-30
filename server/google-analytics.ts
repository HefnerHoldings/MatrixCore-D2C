import { db } from "./db";
import { adPlatformConnections, ga4DailyCache, dashboardSettings } from "@shared/schema";
import { eq, and, gte, sql, desc } from "drizzle-orm";

const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GA4_DATA_API_BASE = "https://analyticsdata.googleapis.com/v1beta";
const GA4_ADMIN_API_BASE = "https://analyticsadmin.googleapis.com/v1beta";
const PLATFORM_KEY = "google_search_console";

interface GA4Credentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  propertyId: string;
}

interface GA4TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

export interface GA4MetricsResult {
  sessions: number;
  activeUsers: number;
  pageViews: number;
  bounceRate: number;
  avgSessionDuration: number;
  screenPageViewsPerSession: number;
  newUsers: number;
}

export interface GA4Property {
  name: string;
  displayName: string;
  propertyId: string;
}

export function isGA4Configured(): boolean {
  return !!(process.env.GOOGLE_ADS_CLIENT_ID && process.env.GOOGLE_ADS_CLIENT_SECRET);
}

async function getGA4Connection(): Promise<{ refreshToken: string; accountId: string | null } | null> {
  const conn = await db.select().from(adPlatformConnections)
    .where(eq(adPlatformConnections.platform, PLATFORM_KEY))
    .limit(1);

  if (conn.length === 0 || !conn[0].refreshToken) return null;
  return { refreshToken: conn[0].refreshToken, accountId: conn[0].accountId };
}

async function getAccessToken(credentials: { clientId: string; clientSecret: string; refreshToken: string }): Promise<string> {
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
    throw new Error(`GA4 OAuth2 token refresh failed (${response.status}): ${errorText}`);
  }

  const tokenData = await response.json() as GA4TokenResponse;
  return tokenData.access_token;
}

async function getCredentials(): Promise<GA4Credentials> {
  const conn = await getGA4Connection();
  if (!conn) throw new Error("Google Analytics not connected (no GSC connection with refresh token)");

  if (!process.env.GOOGLE_ADS_CLIENT_ID || !process.env.GOOGLE_ADS_CLIENT_SECRET) {
    throw new Error("Google OAuth credentials not configured (GOOGLE_ADS_CLIENT_ID/SECRET)");
  }

  const propertyId = await getSelectedPropertyId();
  if (!propertyId) throw new Error("No GA4 property selected. Please select a property in admin settings.");

  return {
    clientId: process.env.GOOGLE_ADS_CLIENT_ID,
    clientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET,
    refreshToken: conn.refreshToken,
    propertyId,
  };
}

export async function getSelectedPropertyId(): Promise<string | null> {
  const rows = await db.select().from(dashboardSettings)
    .where(eq(dashboardSettings.key, "ga4_property_id"))
    .limit(1);
  if (rows.length === 0 || !rows[0].value) return null;
  return String(rows[0].value);
}

export async function setSelectedPropertyId(propertyId: string): Promise<void> {
  const existing = await db.select().from(dashboardSettings)
    .where(eq(dashboardSettings.key, "ga4_property_id"))
    .limit(1);
  if (existing.length > 0) {
    await db.update(dashboardSettings)
      .set({ value: propertyId, updatedAt: new Date() })
      .where(eq(dashboardSettings.key, "ga4_property_id"));
  } else {
    await db.insert(dashboardSettings).values({ key: "ga4_property_id", value: propertyId });
  }
  // Velging av property indikerer aktiv GA4-bruk → fjern eventuell
  // disconnect-flagg så `getGA4Status` kan returnere connected=true igjen.
  const flag = await db.select().from(dashboardSettings)
    .where(eq(dashboardSettings.key, "ga4_disconnected"))
    .limit(1);
  if (flag.length > 0) {
    await db.update(dashboardSettings)
      .set({ value: false, updatedAt: new Date() })
      .where(eq(dashboardSettings.key, "ga4_disconnected"));
  }
}

export async function listGA4Properties(): Promise<GA4Property[]> {
  const conn = await getGA4Connection();
  if (!conn) throw new Error("Google Analytics not connected");

  if (!process.env.GOOGLE_ADS_CLIENT_ID || !process.env.GOOGLE_ADS_CLIENT_SECRET) {
    throw new Error("Google OAuth credentials not configured (GOOGLE_ADS_CLIENT_ID/SECRET)");
  }

  const accessToken = await getAccessToken({
    clientId: process.env.GOOGLE_ADS_CLIENT_ID,
    clientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET,
    refreshToken: conn.refreshToken,
  });

  const response = await fetch(`${GA4_ADMIN_API_BASE}/accountSummaries`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`GA4 Admin API error (${response.status}): ${errorText}`);
  }

  const data = await response.json() as any;
  const properties: GA4Property[] = [];

  if (data.accountSummaries) {
    for (const account of data.accountSummaries) {
      if (account.propertySummaries) {
        for (const prop of account.propertySummaries) {
          const propertyId = prop.property?.replace("properties/", "") || "";
          properties.push({
            name: prop.property || "",
            displayName: prop.displayName || propertyId,
            propertyId,
          });
        }
      }
    }
  }

  return properties;
}

export async function fetchGA4Metrics(startDate: string, endDate: string): Promise<GA4MetricsResult> {
  const credentials = await getCredentials();
  const accessToken = await getAccessToken(credentials);

  const response = await fetch(`${GA4_DATA_API_BASE}/properties/${credentials.propertyId}:runReport`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      dateRanges: [{ startDate, endDate }],
      metrics: [
        { name: "sessions" },
        { name: "activeUsers" },
        { name: "screenPageViews" },
        { name: "bounceRate" },
        { name: "averageSessionDuration" },
        { name: "screenPageViewsPerSession" },
        { name: "newUsers" },
      ],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`GA4 Data API error (${response.status}): ${errorText}`);
  }

  const data = await response.json() as any;
  const row = data.rows?.[0]?.metricValues || [];

  return {
    sessions: parseInt(row[0]?.value || "0"),
    activeUsers: parseInt(row[1]?.value || "0"),
    pageViews: parseInt(row[2]?.value || "0"),
    bounceRate: parseFloat(row[3]?.value || "0"),
    avgSessionDuration: parseFloat(row[4]?.value || "0"),
    screenPageViewsPerSession: parseFloat(row[5]?.value || "0"),
    newUsers: parseInt(row[6]?.value || "0"),
  };
}

export async function fetchGA4DailyBreakdown(startDate: string, endDate: string): Promise<Array<{ date: string } & GA4MetricsResult>> {
  const credentials = await getCredentials();
  const accessToken = await getAccessToken(credentials);

  const response = await fetch(`${GA4_DATA_API_BASE}/properties/${credentials.propertyId}:runReport`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "date" }],
      metrics: [
        { name: "sessions" },
        { name: "activeUsers" },
        { name: "screenPageViews" },
        { name: "bounceRate" },
        { name: "averageSessionDuration" },
        { name: "screenPageViewsPerSession" },
        { name: "newUsers" },
      ],
      orderBys: [{ dimension: { dimensionName: "date" } }],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`GA4 Data API error (${response.status}): ${errorText}`);
  }

  const data = await response.json() as any;
  const results: Array<{ date: string } & GA4MetricsResult> = [];

  for (const row of data.rows || []) {
    const dateStr = row.dimensionValues?.[0]?.value || "";
    const formatted = `${dateStr.slice(0, 4)}-${dateStr.slice(4, 6)}-${dateStr.slice(6, 8)}`;
    const mv = row.metricValues || [];
    results.push({
      date: formatted,
      sessions: parseInt(mv[0]?.value || "0"),
      activeUsers: parseInt(mv[1]?.value || "0"),
      pageViews: parseInt(mv[2]?.value || "0"),
      bounceRate: parseFloat(mv[3]?.value || "0"),
      avgSessionDuration: parseFloat(mv[4]?.value || "0"),
      screenPageViewsPerSession: parseFloat(mv[5]?.value || "0"),
      newUsers: parseInt(mv[6]?.value || "0"),
    });
  }

  return results;
}

export async function syncGA4DailyData(): Promise<{ synced: number; errors: string[] }> {
  const errors: string[] = [];
  let synced = 0;

  try {
    const propertyId = await getSelectedPropertyId();
    if (!propertyId) {
      return { synced: 0, errors: ["No GA4 property selected"] };
    }

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const dateStr = yesterday.toISOString().split("T")[0];

    const existing = await db.select().from(ga4DailyCache)
      .where(and(
        eq(ga4DailyCache.propertyId, propertyId),
        sql`DATE(${ga4DailyCache.date}) = ${dateStr}`
      ))
      .limit(1);

    if (existing.length > 0) {
      return { synced: 0, errors: [] };
    }

    const metrics = await fetchGA4Metrics(dateStr, dateStr);

    await db.insert(ga4DailyCache).values({
      propertyId,
      date: yesterday,
      sessions: metrics.sessions,
      activeUsers: metrics.activeUsers,
      pageViews: metrics.pageViews,
      bounceRate: metrics.bounceRate,
      avgSessionDuration: metrics.avgSessionDuration,
      screenPageViewsPerSession: metrics.screenPageViewsPerSession,
      newUsers: metrics.newUsers,
    });

    synced = 1;
    console.log(`[GA4Sync] Synced data for ${dateStr}: ${metrics.sessions} sessions, ${metrics.pageViews} pageViews`);
  } catch (err: any) {
    errors.push(err.message || "Unknown error");
    console.error("[GA4Sync] Error:", err.message);
  }

  return { synced, errors };
}

export async function getCachedGA4Data(days: number): Promise<Array<{ date: string; sessions: number; activeUsers: number; pageViews: number; bounceRate: number; avgSessionDuration: number; screenPageViewsPerSession: number; newUsers: number }>> {
  const propertyId = await getSelectedPropertyId();
  if (!propertyId) return [];

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const rows = await db.select().from(ga4DailyCache)
    .where(and(
      eq(ga4DailyCache.propertyId, propertyId),
      gte(ga4DailyCache.date, startDate)
    ))
    .orderBy(ga4DailyCache.date);

  return rows.map(r => ({
    date: r.date.toISOString().split("T")[0],
    sessions: r.sessions ?? 0,
    activeUsers: r.activeUsers ?? 0,
    pageViews: r.pageViews ?? 0,
    bounceRate: r.bounceRate ?? 0,
    avgSessionDuration: r.avgSessionDuration ?? 0,
    screenPageViewsPerSession: r.screenPageViewsPerSession ?? 0,
    newUsers: r.newUsers ?? 0,
  }));
}

async function isGa4Disconnected(): Promise<boolean> {
  const rows = await db.select().from(dashboardSettings)
    .where(eq(dashboardSettings.key, "ga4_disconnected"))
    .limit(1);
  if (rows.length === 0) return false;
  const v = rows[0].value as unknown;
  return v === true || v === "true";
}

async function setGa4Disconnected(value: boolean): Promise<void> {
  const existing = await db.select().from(dashboardSettings)
    .where(eq(dashboardSettings.key, "ga4_disconnected"))
    .limit(1);
  if (existing.length > 0) {
    await db.update(dashboardSettings)
      .set({ value, updatedAt: new Date() })
      .where(eq(dashboardSettings.key, "ga4_disconnected"));
  } else {
    await db.insert(dashboardSettings).values({ key: "ga4_disconnected", value });
  }
}

export async function clearGa4PropertySettings(): Promise<void> {
  await db.delete(dashboardSettings).where(eq(dashboardSettings.key, "ga4_property_id"));
  await db.delete(dashboardSettings).where(eq(dashboardSettings.key, "ga4_property_name"));
}

export async function disconnectGA4(): Promise<void> {
  await clearGa4PropertySettings();
  await setGa4Disconnected(true);
}

export async function markGa4Connected(): Promise<void> {
  await setGa4Disconnected(false);
}

export async function getGA4Status(): Promise<{
  connected: boolean;
  propertyId: string | null;
  propertyName: string | null;
  hasAnalyticsScope: boolean;
  lastSyncAt: string | null;
  rowsLast24h: number;
}> {
  const conn = await getGA4Connection();
  const disconnected = await isGa4Disconnected();
  const propertyId = disconnected ? null : await getSelectedPropertyId();

  let propertyName: string | null = null;
  if (propertyId) {
    const nameRow = await db.select().from(dashboardSettings)
      .where(eq(dashboardSettings.key, "ga4_property_name"))
      .limit(1);
    propertyName = nameRow.length > 0 ? String(nameRow[0].value) : null;
  }

  let lastSyncAt: string | null = null;
  let rowsLast24h = 0;
  if (propertyId && !disconnected) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recent = await db.select().from(ga4DailyCache)
      .where(and(eq(ga4DailyCache.propertyId, propertyId), gte(ga4DailyCache.createdAt, since)))
      .orderBy(desc(ga4DailyCache.createdAt));
    rowsLast24h = recent.length;
    if (recent.length > 0 && recent[0].createdAt) {
      lastSyncAt = recent[0].createdAt.toISOString();
    } else {
      const latest = await db.select().from(ga4DailyCache)
        .where(eq(ga4DailyCache.propertyId, propertyId))
        .orderBy(desc(ga4DailyCache.createdAt))
        .limit(1);
      lastSyncAt = latest.length > 0 && latest[0].createdAt ? latest[0].createdAt.toISOString() : null;
    }
  }

  const connected = !!conn && !disconnected;

  return {
    connected,
    propertyId,
    propertyName,
    hasAnalyticsScope: !!conn,
    lastSyncAt,
    rowsLast24h,
  };
}

export interface GA4SyncHistoryEntry {
  date: string;
  syncedAt: string | null;
  rowsImported: number;
  sessions: number;
  pageViews: number;
  durationMs: number | null;
  error: string | null;
}

export async function getGa4SyncHistory(days = 30): Promise<GA4SyncHistoryEntry[]> {
  const propertyId = await getSelectedPropertyId();
  if (!propertyId) return [];
  const since = new Date();
  since.setDate(since.getDate() - days);
  const rows = await db.select().from(ga4DailyCache)
    .where(and(eq(ga4DailyCache.propertyId, propertyId), gte(ga4DailyCache.date, since)))
    .orderBy(desc(ga4DailyCache.date));
  return rows.map((r) => ({
    date: r.date.toISOString().split("T")[0],
    syncedAt: r.createdAt ? r.createdAt.toISOString() : null,
    rowsImported: 1,
    sessions: r.sessions ?? 0,
    pageViews: r.pageViews ?? 0,
    durationMs: null,
    error: null,
  }));
}

// =====================================================================
// Task #448 — daglig kanal-/dimensjonsbasert pull til ga4_metrics. Brukes
// av RapportBygger til å bygge sesjonsfordeling per kanal/source over tid.
// Idempotent pga. unique-index (property_id, date, dimension, dimension_value).
// =====================================================================

export async function syncGa4ChannelMetrics(args: {
  daysBack?: number;
  dimensions?: ("sessionDefaultChannelGroup" | "sessionSource" | "sessionMedium" | "deviceCategory" | "country")[];
} = {}): Promise<{ synced: number; errors: string[] }> {
  const errors: string[] = [];
  let synced = 0;

  const propertyId = await getSelectedPropertyId();
  if (!propertyId) {
    return { synced: 0, errors: ["Ingen GA4-property valgt"] };
  }

  const daysBack = Math.max(1, args.daysBack ?? 1);
  const target = new Date();
  target.setUTCDate(target.getUTCDate() - daysBack);
  const dateStr = target.toISOString().slice(0, 10);
  const dateGa = dateStr.replace(/-/g, "");

  const dims = args.dimensions ?? ["sessionDefaultChannelGroup", "deviceCategory"];

  try {
    const credentials = await getCredentials();
    const accessToken = await getAccessToken(credentials);
    const { db } = await import("./db");
    const { ga4Metrics } = await import("@shared/schema");

    for (const dimension of dims) {
      const response = await fetch(`${GA4_DATA_API_BASE}/properties/${propertyId}:runReport`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dateRanges: [{ startDate: dateStr, endDate: dateStr }],
          dimensions: [{ name: "date" }, { name: dimension }],
          metrics: [
            { name: "sessions" },
            { name: "totalUsers" },
            { name: "screenPageViews" },
            { name: "conversions" },
            { name: "totalRevenue" },
          ],
        }),
      });
      if (!response.ok) {
        errors.push(`${dimension}: ${response.status} ${await response.text()}`);
        continue;
      }
      const data = await response.json() as any;
      for (const row of data.rows ?? []) {
        const rowDate = row.dimensionValues?.[0]?.value ?? dateGa;
        const dimValue = row.dimensionValues?.[1]?.value ?? "(other)";
        const mv = row.metricValues ?? [];
        const formattedDate = new Date(`${rowDate.slice(0, 4)}-${rowDate.slice(4, 6)}-${rowDate.slice(6, 8)}`);
        try {
          await db
            .insert(ga4Metrics)
            .values({
              propertyId,
              date: formattedDate,
              dimension,
              dimensionValue: dimValue,
              sessions: parseInt(mv[0]?.value ?? "0"),
              users: parseInt(mv[1]?.value ?? "0"),
              pageViews: parseInt(mv[2]?.value ?? "0"),
              conversions: parseInt(mv[3]?.value ?? "0"),
              revenue: parseFloat(mv[4]?.value ?? "0"),
            })
            .onConflictDoNothing();
          synced += 1;
        } catch (err) {
          errors.push(`${dimension} insert ${dimValue}: ${String(err)}`);
        }
      }
    }
  } catch (err) {
    errors.push(`ga4 channel fetch: ${String(err)}`);
  }

  return { synced, errors };
}
