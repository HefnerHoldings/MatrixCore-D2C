const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
const GOOGLE_PING_URL = "https://www.google.com/ping";
const BING_PING_URL = "https://www.bing.com/webmaster/ping.aspx";

interface IndexNowResult {
  success: boolean;
  statusCode?: number;
  error?: string;
  urlCount: number;
  timestamp: string;
}

const pushHistory: IndexNowResult[] = [];
const MAX_HISTORY = 100;

export function getIndexNowKey(): string {
  return process.env.INDEXNOW_API_KEY || '';
}

export function getPushHistory(): IndexNowResult[] {
  return [...pushHistory];
}

export async function pushUrlsToIndexNow(urls: string[]): Promise<IndexNowResult> {
  const key = getIndexNowKey();
  const baseUrl = process.env.PUBLIC_BASE_URL || 'https://betakaroten.plus';
  const host = new URL(baseUrl).hostname;

  if (!key) {
    const result: IndexNowResult = {
      success: false,
      error: 'INDEXNOW_API_KEY not configured',
      urlCount: urls.length,
      timestamp: new Date().toISOString(),
    };
    pushHistory.unshift(result);
    return result;
  }

  if (urls.length === 0) {
    return { success: true, urlCount: 0, timestamp: new Date().toISOString() };
  }

  const fullUrls = urls.map(u => u.startsWith('http') ? u : `${baseUrl}${u.startsWith('/') ? '' : '/'}${u}`);

  try {
    const payload = {
      host,
      key,
      keyLocation: `${baseUrl}/${key}.txt`,
      urlList: fullUrls.slice(0, 10000),
    };

    const response = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    });

    const result: IndexNowResult = {
      success: response.status === 200 || response.status === 202,
      statusCode: response.status,
      urlCount: fullUrls.length,
      timestamp: new Date().toISOString(),
    };

    if (!result.success) {
      result.error = `IndexNow returned ${response.status}: ${await response.text().catch(() => '')}`;
    }

    console.log(`[IndexNow] Pushed ${fullUrls.length} URLs — status ${response.status}`);
    pushHistory.unshift(result);
    if (pushHistory.length > MAX_HISTORY) pushHistory.pop();

    return result;
  } catch (error: any) {
    const result: IndexNowResult = {
      success: false,
      error: error.message || 'Network error',
      urlCount: fullUrls.length,
      timestamp: new Date().toISOString(),
    };
    console.error('[IndexNow] Push failed:', error.message);
    pushHistory.unshift(result);
    if (pushHistory.length > MAX_HISTORY) pushHistory.pop();
    return result;
  }
}

export async function pingSitemapToSearchEngines(): Promise<{ google: boolean; bing: boolean }> {
  const baseUrl = process.env.PUBLIC_BASE_URL || 'https://betakaroten.plus';
  const sitemapUrl = `${baseUrl}/sitemap.xml`;
  const results = { google: false, bing: false };

  try {
    const googleRes = await fetch(`${GOOGLE_PING_URL}?sitemap=${encodeURIComponent(sitemapUrl)}`);
    results.google = googleRes.ok;
    console.log(`[SitemapPing] Google — ${googleRes.status}`);
  } catch (e: any) {
    console.error('[SitemapPing] Google failed:', e.message);
  }

  try {
    const bingRes = await fetch(`${BING_PING_URL}?siteMap=${encodeURIComponent(sitemapUrl)}`);
    results.bing = bingRes.ok;
    console.log(`[SitemapPing] Bing — ${bingRes.status}`);
  } catch (e: any) {
    console.error('[SitemapPing] Bing failed:', e.message);
  }

  return results;
}

export async function notifyContentChange(
  slugs: string[],
  action: 'publish' | 'update' | 'unpublish' | 'delete'
): Promise<void> {
  if (slugs.length === 0) return;

  const baseUrl = process.env.PUBLIC_BASE_URL || 'https://betakaroten.plus';
  const urls = slugs.map(s => s.startsWith('http') ? s : `${baseUrl}${s.startsWith('/') ? '' : '/'}${s}`);

  console.log(`[IndexNow] notifyContentChange: action=${action}, urls=${urls.length}`);

  const { invalidateSitemapCache } = await import('./sitemap');
  invalidateSitemapCache();

  await pushUrlsToIndexNow(urls);
  await pingSitemapToSearchEngines();

  try {
    const { pushUrlsToGoogleIndexing } = await import('./google-indexing-api');
    const googleType = (action === 'unpublish' || action === 'delete') ? 'URL_DELETED' : 'URL_UPDATED';
    pushUrlsToGoogleIndexing(urls, googleType).catch(e =>
      console.error('[GoogleIndexing] Background push error:', e)
    );
  } catch (e) {
    console.error('[GoogleIndexing] Import/init error:', e);
  }
}

export async function pushArticleUrl(slug: string): Promise<void> {
  await notifyContentChange([slug], 'publish');
}

export async function pushAllSitemapUrls(): Promise<IndexNowResult> {
  const { storage } = await import('./storage');
  const baseUrl = process.env.PUBLIC_BASE_URL || 'https://betakaroten.plus';
  const urls: string[] = [
    `${baseUrl}/`,
    `${baseUrl}/bestill`,
    `${baseUrl}/blogg`,
    `${baseUrl}/slik-fungerer-det`,
    `${baseUrl}/virkestoffer`,
    `${baseUrl}/teknologi`,
    `${baseUrl}/maksimal-opptak`,
    `${baseUrl}/historier`,
    `${baseUrl}/support`,
  ];

  try {
    const articles = await storage.getArticles({ status: 'published' });
    for (const article of articles) {
      urls.push(`${baseUrl}/${article.slug}`);
    }
  } catch (e) {
    console.error('[IndexNow] Error fetching articles:', e);
  }

  try {
    const categories = await storage.getCategories();
    for (const cat of categories) {
      urls.push(`${baseUrl}/kategori/${cat.slug}`);
    }
  } catch (e) {
    console.error('[IndexNow] Error fetching categories:', e);
  }

  const result = await pushUrlsToIndexNow(urls);
  await pingSitemapToSearchEngines();
  return result;
}
