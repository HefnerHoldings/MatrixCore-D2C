import { storage } from "./storage";

interface SitemapUrl {
  loc: string;
  lastmod?: string;
  changefreq?: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';
  priority?: number;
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

export async function generateSitemap(baseUrl: string): Promise<string> {
  const urls: SitemapUrl[] = [];
  
  // Static pages with high priority
  const staticPages = [
    { path: '/', priority: 1.0, changefreq: 'daily' as const },
    { path: '/blogg', priority: 0.9, changefreq: 'daily' as const },
    { path: '/slik-fungerer-det', priority: 0.8, changefreq: 'weekly' as const },
    { path: '/virkestoffer', priority: 0.8, changefreq: 'weekly' as const },
    { path: '/teknologi', priority: 0.7, changefreq: 'monthly' as const },
    { path: '/historier', priority: 0.7, changefreq: 'weekly' as const },
    { path: '/historier/marianne', priority: 0.6, changefreq: 'monthly' as const },
    { path: '/historier/lene', priority: 0.6, changefreq: 'monthly' as const },
    { path: '/support', priority: 0.5, changefreq: 'monthly' as const },
    { path: '/maksimal-opptak', priority: 0.7, changefreq: 'monthly' as const },
    { path: '/bestill', priority: 0.9, changefreq: 'daily' as const },
    { path: '/vilkar', priority: 0.3, changefreq: 'yearly' as const },
    { path: '/integritetspolicy', priority: 0.3, changefreq: 'yearly' as const },
    { path: '/angrerett-retur', priority: 0.3, changefreq: 'yearly' as const },
  ];

  for (const page of staticPages) {
    urls.push({
      loc: `${baseUrl}${page.path}`,
      lastmod: formatDate(new Date()),
      changefreq: page.changefreq,
      priority: page.priority,
    });
  }

  // Published articles
  try {
    const articles = await storage.getArticles({ status: 'published' });
    for (const article of articles) {
      urls.push({
        loc: `${baseUrl}/${escapeXml(article.slug)}`,
        lastmod: formatDate(article.publishedAt ? new Date(article.publishedAt) : new Date(article.updatedAt)),
        changefreq: 'weekly',
        priority: 0.7,
      });
    }
  } catch (error) {
    console.error('Sitemap: Error fetching articles', error);
  }

  // Categories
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
    console.error('Sitemap: Error fetching categories', error);
  }

  // Generate XML
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => `  <url>
    <loc>${escapeXml(url.loc)}</loc>
    ${url.lastmod ? `<lastmod>${url.lastmod}</lastmod>` : ''}
    ${url.changefreq ? `<changefreq>${url.changefreq}</changefreq>` : ''}
    ${url.priority !== undefined ? `<priority>${url.priority.toFixed(1)}</priority>` : ''}
  </url>`).join('\n')}
</urlset>`;

  return xml;
}

export async function generateRobotsTxt(baseUrl: string): Promise<string> {
  return `User-agent: *
Allow: /

# Disallow admin and API routes
Disallow: /admin
Disallow: /api/

# Allow AI crawlers to index content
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

# Sitemap location
Sitemap: ${baseUrl}/sitemap.xml

# Crawl-delay for politeness
Crawl-delay: 1
`;
}