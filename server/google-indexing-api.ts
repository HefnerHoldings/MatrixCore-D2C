import { isGSCConfigured } from "./google-search-console";
import { createAdminNotification } from "./notifications";
import { pool } from "./db";

const INDEXING_API_URL = "https://indexing.googleapis.com/v3/urlNotifications:publish";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface GoogleIndexingResult {
  url: string;
  type: "URL_UPDATED" | "URL_DELETED";
  success: boolean;
  statusCode?: number;
  error?: string;
  timestamp: string;
}

async function persistResult(result: GoogleIndexingResult): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO "google_indexing_log" ("url", "type", "success", "status_code", "error", "created_at")
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [result.url, result.type, result.success, result.statusCode ?? null, result.error ?? null, result.timestamp]
    );
  } catch (e) {
    console.error('[GoogleIndexing] Failed to persist result:', e);
  }
}

export async function getGoogleIndexingHistory(limit: number = 10): Promise<GoogleIndexingResult[]> {
  try {
    const { rows } = await pool.query(
      `SELECT "url", "type", "success", "status_code" as "statusCode", "error", "created_at" as "timestamp"
       FROM "google_indexing_log"
       ORDER BY "created_at" DESC
       LIMIT $1`,
      [limit]
    );
    return rows.map((r: any) => ({
      url: r.url,
      type: r.type as "URL_UPDATED" | "URL_DELETED",
      success: r.success,
      statusCode: r.statusCode ?? undefined,
      error: r.error ?? undefined,
      timestamp: r.timestamp instanceof Date ? r.timestamp.toISOString() : r.timestamp,
    }));
  } catch (e) {
    console.error('[GoogleIndexing] Failed to read history:', e);
    return [];
  }
}

async function getAccessToken(): Promise<string> {
  const { db } = await import("./db");
  const { adPlatformConnections } = await import("@shared/schema");
  const { eq } = await import("drizzle-orm");

  const conn = await db.select().from(adPlatformConnections)
    .where(eq(adPlatformConnections.platform, "google_search_console"))
    .limit(1);

  if (conn.length === 0 || !conn[0].refreshToken) {
    throw new Error("Google Search Console not connected — no refresh token");
  }

  const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_ADS_CLIENT_ID or GOOGLE_ADS_CLIENT_SECRET not configured");
  }

  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: conn[0].refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OAuth2 token refresh failed (${response.status}): ${errorText}`);
  }

  const tokenData = await response.json() as { access_token: string };
  return tokenData.access_token;
}

export async function pushUrlToGoogleIndexing(
  url: string,
  type: "URL_UPDATED" | "URL_DELETED" = "URL_UPDATED"
): Promise<GoogleIndexingResult> {
  const timestamp = new Date().toISOString();

  if (!isGSCConfigured()) {
    const result: GoogleIndexingResult = {
      url, type, success: false,
      error: "Google API credentials not configured",
      timestamp,
    };
    await persistResult(result);

    createAdminNotification(
      "pipeline_stop",
      "Google Indexing API feilet",
      `Google API-legitimasjon (GOOGLE_ADS_CLIENT_ID/SECRET) er ikke konfigurert. Kan ikke indeksere ${url}.`,
      "/admin?tab=seo"
    ).catch(e => console.error("[GoogleIndexing] Notification error:", e));

    return result;
  }

  try {
    const accessToken = await getAccessToken();

    const response = await fetch(INDEXING_API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url, type }),
    });

    const success = response.ok;
    const result: GoogleIndexingResult = {
      url, type, success,
      statusCode: response.status,
      timestamp,
    };

    if (!success) {
      const errorText = await response.text().catch(() => "");
      result.error = `Google Indexing API returned ${response.status}: ${errorText}`;
      console.error(`[GoogleIndexing] Failed for ${url}:`, result.error);

      createAdminNotification(
        "pipeline_stop",
        "Google Indexing API feilet",
        `Kunne ikke indeksere ${url}: ${result.error}`,
        "/admin?tab=seo"
      ).catch(e => console.error("[GoogleIndexing] Notification error:", e));
    } else {
      console.log(`[GoogleIndexing] ${type} success for ${url} — HTTP ${response.status}`);
    }

    await persistResult(result);
    return result;
  } catch (error: any) {
    const result: GoogleIndexingResult = {
      url, type, success: false,
      error: error.message || "Network error",
      timestamp,
    };
    console.error(`[GoogleIndexing] Error for ${url}:`, error.message);

    createAdminNotification(
      "pipeline_stop",
      "Google Indexing API feilet",
      `Feil ved indeksering av ${url}: ${error.message}`,
      "/admin?tab=seo"
    ).catch(e => console.error("[GoogleIndexing] Notification error:", e));

    await persistResult(result);
    return result;
  }
}

export async function pushUrlsToGoogleIndexing(
  urls: string[],
  type: "URL_UPDATED" | "URL_DELETED" = "URL_UPDATED"
): Promise<GoogleIndexingResult[]> {
  const results: GoogleIndexingResult[] = [];

  for (const url of urls) {
    const result = await pushUrlToGoogleIndexing(url, type);
    results.push(result);
    if (urls.length > 1) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }

  return results;
}

export async function pushAllArticlesToGoogleIndexing(): Promise<GoogleIndexingResult[]> {
  const { storage } = await import("./storage");
  const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";

  const articles = await storage.getArticles({ status: "published" });
  const urls = articles.map(a => `${baseUrl}/${a.slug}`);

  if (urls.length === 0) {
    return [];
  }

  console.log(`[GoogleIndexing] Bulk push: ${urls.length} articles`);
  return pushUrlsToGoogleIndexing(urls, "URL_UPDATED");
}
