import { storage } from "./storage";

let sitemapCacheTimestamp = 0;

export function invalidateSitemapCache(): void {
  sitemapCacheTimestamp = 0;
  console.log('[Sitemap] Cache invalidated — will regenerate on next request');
}

export function getSitemapCacheTimestamp(): number {
  return sitemapCacheTimestamp;
}

export function setSitemapCacheTimestamp(ts: number): void {
  sitemapCacheTimestamp = ts;
}

interface SitemapUrl {
  loc: string;
  lastmod?: string;
  changefreq?: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';
  priority?: number;
  images?: { loc: string; title?: string; caption?: string }[];
}

function formatDate(date: Date | null): string {
  if (!date) return new Date().toISOString().split('T')[0];
  return date.toISOString().split('T')[0];
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const STATIC_PAGES = [
  { path: '/', priority: 1.0, changefreq: 'daily' as const },
  { path: '/bestill', priority: 0.95, changefreq: 'daily' as const },
  { path: '/blogg', priority: 0.9, changefreq: 'daily' as const },
  { path: '/slik-fungerer-det', priority: 0.85, changefreq: 'weekly' as const },
  { path: '/virkestoffer', priority: 0.85, changefreq: 'weekly' as const },
  { path: '/teknologi', priority: 0.8, changefreq: 'monthly' as const },
  { path: '/maksimal-opptak', priority: 0.8, changefreq: 'monthly' as const },
  { path: '/historier', priority: 0.75, changefreq: 'weekly' as const },
  { path: '/historier/marianne', priority: 0.65, changefreq: 'monthly' as const },
  { path: '/historier/lene', priority: 0.65, changefreq: 'monthly' as const },
  { path: '/support', priority: 0.5, changefreq: 'monthly' as const },
  { path: '/vilkar', priority: 0.3, changefreq: 'yearly' as const },
  { path: '/integritetspolicy', priority: 0.3, changefreq: 'yearly' as const },
  { path: '/angrerett-retur', priority: 0.3, changefreq: 'yearly' as const },
  { path: '/lp/solklar', priority: 0.7, changefreq: 'weekly' as const },
  { path: '/lp/naturlig-glod', priority: 0.7, changefreq: 'weekly' as const },
  { path: '/lp/tilbud', priority: 0.7, changefreq: 'weekly' as const },
  { path: '/lp/vitenskap', priority: 0.7, changefreq: 'weekly' as const },
];

export async function generateSitemap(baseUrl: string): Promise<string> {
  const urls: SitemapUrl[] = [];

  for (const page of STATIC_PAGES) {
    urls.push({
      loc: `${baseUrl}${page.path}`,
      lastmod: formatDate(new Date()),
      changefreq: page.changefreq,
      priority: page.priority,
    });
  }

  try {
    const allArticles = await storage.getArticles({ status: 'published' });
    for (const article of allArticles) {
      const images: SitemapUrl['images'] = [];
      if (article.featuredImageUrl) {
        images.push({
          loc: article.featuredImageUrl.startsWith('http') ? article.featuredImageUrl : `${baseUrl}${article.featuredImageUrl}`,
          title: escapeXml(article.title),
          caption: article.excerpt ? escapeXml(article.excerpt.substring(0, 200)) : undefined,
        });
      }

      urls.push({
        loc: `${baseUrl}/${escapeXml(article.slug)}`,
        lastmod: formatDate(article.publishedAt ? new Date(article.publishedAt) : new Date(article.updatedAt)),
        changefreq: 'weekly',
        priority: 0.7,
        images,
      });
    }
  } catch (error) {
    console.error('[Sitemap] Error fetching articles:', error);
  }

  try {
    const categories = await storage.getCategories();
    for (const category of categories) {
      urls.push({
        loc: `${baseUrl}/${escapeXml(category.slug)}`,
        lastmod: formatDate(new Date(category.createdAt)),
        changefreq: 'weekly',
        priority: 0.6,
      });
    }
  } catch (error) {
    console.error('[Sitemap] Error fetching categories:', error);
  }

  const hasImages = urls.some(u => u.images && u.images.length > 0);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${hasImages ? '\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ''}>
${urls.map(url => {
    let entry = `  <url>
    <loc>${escapeXml(url.loc)}</loc>`;
    if (url.lastmod) entry += `\n    <lastmod>${url.lastmod}</lastmod>`;
    if (url.changefreq) entry += `\n    <changefreq>${url.changefreq}</changefreq>`;
    if (url.priority !== undefined) entry += `\n    <priority>${url.priority.toFixed(1)}</priority>`;
    if (url.images) {
      for (const img of url.images) {
        entry += `\n    <image:image>`;
        entry += `\n      <image:loc>${escapeXml(img.loc)}</image:loc>`;
        if (img.title) entry += `\n      <image:title>${img.title}</image:title>`;
        if (img.caption) entry += `\n      <image:caption>${img.caption}</image:caption>`;
        entry += `\n    </image:image>`;
      }
    }
    entry += `\n  </url>`;
    return entry;
  }).join('\n')}
</urlset>`;

  return xml;
}

export async function generateRobotsTxt(baseUrl: string): Promise<string> {
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/
Disallow: /retarget

User-agent: Googlebot
Allow: /
Disallow: /admin
Disallow: /api/
Disallow: /retarget

User-agent: GPTBot
Allow: /
Allow: /blogg/
Disallow: /admin
Disallow: /api/

User-agent: ChatGPT-User
Allow: /
Allow: /blogg/
Disallow: /admin
Disallow: /api/

User-agent: PerplexityBot
Allow: /
Allow: /blogg/
Disallow: /admin
Disallow: /api/

User-agent: Google-Extended
Allow: /
Allow: /blogg/
Disallow: /admin
Disallow: /api/

User-agent: Anthropic-ai
Allow: /
Allow: /blogg/
Disallow: /admin
Disallow: /api/

User-agent: ClaudeBot
Allow: /
Allow: /blogg/
Disallow: /admin
Disallow: /api/

User-agent: Bingbot
Allow: /
Disallow: /admin
Disallow: /api/

Sitemap: ${baseUrl}/sitemap.xml

Crawl-delay: 1
`;
}
