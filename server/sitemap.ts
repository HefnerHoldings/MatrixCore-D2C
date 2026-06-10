import { storage } from "./storage";
import { db } from "./db";
import { mediaAssets, mediaUsage, articles, videoReviews, pageSeo } from "@shared/schema";
import { eq, desc, sql, and, inArray } from "drizzle-orm";

const sitemapCacheStore = new Map<string, { xml: string; ts: number }>();
const SITEMAP_CACHE_TTL = 10 * 60 * 1000;

const sitemapLastModified = new Map<string, string>();

export function invalidateSitemapCache(): void {
  sitemapCacheStore.clear();
  console.log('[Sitemap] Cache invalidated — will regenerate on next request');
}

export function updateSitemapLastModified(key: string): void {
  sitemapLastModified.set(key, new Date().toISOString().split('T')[0]);
}

export function getCachedSitemap(key: string): string | null {
  const entry = sitemapCacheStore.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > SITEMAP_CACHE_TTL) {
    sitemapCacheStore.delete(key);
    return null;
  }
  return entry.xml;
}

export function setCachedSitemap(key: string, xml: string): void {
  sitemapCacheStore.set(key, { xml, ts: Date.now() });
}

function formatDate(date: Date | string | null): string {
  if (!date) return new Date().toISOString().split('T')[0];
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toISOString().split('T')[0];
}

function isValidImageUrl(url: string | null | undefined): boolean {
  if (!url || url.trim() === '') return false;
  if (url.startsWith('http://') || url.startsWith('https://')) return true;
  if (url.startsWith('/') && url.length > 1) return true;
  return false;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlHeader(extra?: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n        xmlns:xhtml="http://www.w3.org/1999/xhtml"${extra ? '\n        ' + extra : ''}>`;
}

interface UrlEntry {
  loc: string;
  lastmod?: string;
  changefreq?: string;
  priority?: string;
}

function renderUrl(u: UrlEntry): string {
  let xml = `  <url>\n    <loc>${escapeXml(u.loc)}</loc>`;
  if (u.lastmod) xml += `\n    <lastmod>${u.lastmod}</lastmod>`;
  if (u.changefreq) xml += `\n    <changefreq>${u.changefreq}</changefreq>`;
  if (u.priority) xml += `\n    <priority>${u.priority}</priority>`;
  xml += `\n    <xhtml:link rel="alternate" hreflang="nb" href="${escapeXml(u.loc)}" />`;
  xml += `\n  </url>`;
  return xml;
}

export async function generateSitemapIndex(baseUrl: string): Promise<string> {
  const sitemaps = [
    { loc: `${baseUrl}/sitemap-pages.xml`, lastmod: sitemapLastModified.get('pages') },
    { loc: `${baseUrl}/sitemap-blog.xml`, lastmod: sitemapLastModified.get('blog') },
    { loc: `${baseUrl}/sitemap-categories.xml`, lastmod: sitemapLastModified.get('categories') },
    { loc: `${baseUrl}/sitemap-images.xml`, lastmod: sitemapLastModified.get('images') },
    { loc: `${baseUrl}/sitemap-landing.xml`, lastmod: sitemapLastModified.get('landing') },
    { loc: `${baseUrl}/sitemap-video.xml`, lastmod: sitemapLastModified.get('video') },
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
             xmlns:xhtml="http://www.w3.org/1999/xhtml">
${sitemaps.map(s => `  <sitemap>
    <loc>${escapeXml(s.loc)}</loc>${s.lastmod ? `\n    <lastmod>${s.lastmod}</lastmod>` : ''}
  </sitemap>`).join('\n')}
</sitemapindex>`;
}

export async function generatePagesSitemap(baseUrl: string): Promise<string> {
  const pagePaths = [
    '/', '/bestill', '/slik-fungerer-det', '/virkestoffer', '/teknologi',
    '/maksimal-opptak', '/historier', '/historier/marianne', '/historier/lene',
    '/erfaringer', '/videoomtale', '/vilkar-produktomtaler', '/support',
    '/vilkar', '/integritetspolicy', '/angrerett-retur',
  ];

  const pageConfig: Record<string, { changefreq: string; priority: string }> = {
    '/': { changefreq: 'daily', priority: '1.0' },
    '/bestill': { changefreq: 'weekly', priority: '0.9' },
    '/historier': { changefreq: 'weekly', priority: '0.8' },
    '/erfaringer': { changefreq: 'weekly', priority: '0.7' },
    '/slik-fungerer-det': { changefreq: 'monthly', priority: '0.7' },
    '/virkestoffer': { changefreq: 'monthly', priority: '0.7' },
    '/teknologi': { changefreq: 'monthly', priority: '0.7' },
    '/maksimal-opptak': { changefreq: 'monthly', priority: '0.7' },
    '/historier/marianne': { changefreq: 'monthly', priority: '0.6' },
    '/historier/lene': { changefreq: 'monthly', priority: '0.6' },
    '/videoomtale': { changefreq: 'monthly', priority: '0.5' },
    '/support': { changefreq: 'monthly', priority: '0.5' },
    '/vilkar-produktomtaler': { changefreq: 'monthly', priority: '0.3' },
    '/vilkar': { changefreq: 'monthly', priority: '0.3' },
    '/integritetspolicy': { changefreq: 'monthly', priority: '0.3' },
    '/angrerett-retur': { changefreq: 'monthly', priority: '0.3' },
  };

  let seoLastMods: Record<string, string> = {};
  try {
    const seoRows = await db.select({ path: pageSeo.path, updatedAt: pageSeo.updatedAt })
      .from(pageSeo)
      .where(inArray(pageSeo.path, pagePaths));
    for (const row of seoRows) {
      seoLastMods[row.path] = formatDate(new Date(row.updatedAt));
    }
  } catch {}

  const pages: UrlEntry[] = pagePaths.map(path => {
    const cfg = pageConfig[path] || { changefreq: 'monthly', priority: '0.5' };
    return {
      loc: `${baseUrl}${path === '/' ? '/' : path}`,
      changefreq: cfg.changefreq,
      priority: cfg.priority,
      lastmod: seoLastMods[path],
    };
  });

  updateSitemapLastModified('pages');

  return `${xmlHeader()}
${pages.map(renderUrl).join('\n')}
</urlset>`;
}

export async function generateBlogSitemap(baseUrl: string): Promise<string> {
  const urls: string[] = [];

  try {
    const allArticles = await storage.getArticles({ status: 'published' });

    const sorted = [...allArticles].sort((a, b) => {
      const dateA = a.publishedAt ? new Date(a.publishedAt).getTime() : new Date(a.updatedAt).getTime();
      const dateB = b.publishedAt ? new Date(b.publishedAt).getTime() : new Date(b.updatedAt).getTime();
      return dateB - dateA;
    });

    const latestArticleDate = sorted.length > 0
      ? formatDate(sorted[0].publishedAt ? new Date(sorted[0].publishedAt) : new Date(sorted[0].updatedAt))
      : undefined;

    updateSitemapLastModified('blog');

    urls.push(renderUrl({
      loc: `${baseUrl}/blogg`,
      lastmod: latestArticleDate,
      changefreq: 'daily',
      priority: '0.9',
    }));

    for (const article of sorted) {
      const lastmod = formatDate(article.publishedAt ? new Date(article.publishedAt) : new Date(article.updatedAt));

      let entry = `  <url>\n    <loc>${escapeXml(`${baseUrl}/${article.slug}`)}</loc>`;
      entry += `\n    <lastmod>${lastmod}</lastmod>`;
      entry += `\n    <changefreq>weekly</changefreq>`;
      entry += `\n    <priority>0.8</priority>`;

      if (isValidImageUrl(article.featuredImageUrl)) {
        const imgUrl = article.featuredImageUrl!.startsWith('http')
          ? article.featuredImageUrl!
          : `${baseUrl}${article.featuredImageUrl}`;
        entry += `\n    <image:image>`;
        entry += `\n      <image:loc>${escapeXml(imgUrl)}</image:loc>`;
        if (article.featuredImageAlt) {
          entry += `\n      <image:caption>${escapeXml(article.featuredImageAlt)}</image:caption>`;
        }
        if (article.title) {
          entry += `\n      <image:title>${escapeXml(article.title)}</image:title>`;
        }
        entry += `\n    </image:image>`;
      }

      entry += `\n    <xhtml:link rel="alternate" hreflang="nb" href="${escapeXml(`${baseUrl}/${article.slug}`)}" />`;
      entry += `\n  </url>`;
      urls.push(entry);
    }
  } catch (error) {
    console.error('[Sitemap] Error fetching articles for blog sitemap:', error);
    urls.push(renderUrl({
      loc: `${baseUrl}/blogg`,
    }));
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
</urlset>`;
}

export async function generateCategoriesSitemap(baseUrl: string): Promise<string> {
  const urls: UrlEntry[] = [];

  try {
    const categories = await storage.getCategories();
    const allArticles = await storage.getArticles({ status: 'published' });

    for (const category of categories) {
      const categoryArticles = allArticles.filter(a => a.categoryId === category.id);
      let latestDate: Date | null = null;

      for (const article of categoryArticles) {
        const articleDate = article.publishedAt ? new Date(article.publishedAt) : new Date(article.updatedAt);
        if (!latestDate || articleDate > latestDate) {
          latestDate = articleDate;
        }
      }

      urls.push({
        loc: `${baseUrl}/kategori/${category.slug}`,
        lastmod: latestDate ? formatDate(latestDate) : formatDate(category.createdAt),
        changefreq: 'weekly',
        priority: '0.6',
      });
    }

    updateSitemapLastModified('categories');
  } catch (error) {
    console.error('[Sitemap] Error fetching categories:', error);
  }

  return `${xmlHeader()}
${urls.map(renderUrl).join('\n')}
</urlset>`;
}

export async function generateImagesSitemap(baseUrl: string): Promise<string> {
  const entries: string[] = [];

  try {
    const images = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.type, 'image'))
      .orderBy(desc(mediaAssets.createdAt))
      .limit(1000);

    const usageRows = await db
      .select({
        mediaAssetId: mediaUsage.mediaAssetId,
        entityId: mediaUsage.entityId,
        entityType: mediaUsage.entityType,
      })
      .from(mediaUsage);

    const articleRows = await db
      .select({ id: articles.id, slug: articles.slug })
      .from(articles)
      .where(eq(articles.status, 'published'));

    const articleSlugMap = new Map<string, string>();
    for (const a of articleRows) {
      articleSlugMap.set(a.id, a.slug);
    }

    const imageToArticleSlug = new Map<string, string>();
    for (const u of usageRows) {
      if (u.entityType === 'article' && articleSlugMap.has(u.entityId)) {
        imageToArticleSlug.set(u.mediaAssetId, articleSlugMap.get(u.entityId)!);
      }
    }

    const pageImageMap = new Map<string, { imgUrl: string; title?: string; caption?: string }[]>();

    for (const img of images) {
      if (!isValidImageUrl(img.url)) continue;

      const imgUrl = img.url!.startsWith('http') ? img.url! : `${baseUrl}${img.url}`;
      const slug = imageToArticleSlug.get(img.id);
      const pageUrl = slug ? `${baseUrl}/${slug}` : `${baseUrl}/blogg`;

      if (!pageImageMap.has(pageUrl)) {
        pageImageMap.set(pageUrl, []);
      }
      pageImageMap.get(pageUrl)!.push({
        imgUrl,
        title: img.title || undefined,
        caption: img.altText || undefined,
      });
    }

    for (const [pageUrl, imgs] of Array.from(pageImageMap.entries())) {
      let entry = `  <url>\n    <loc>${escapeXml(pageUrl)}</loc>`;
      entry += `\n    <changefreq>monthly</changefreq>`;
      entry += `\n    <priority>0.5</priority>`;
      for (const img of imgs) {
        entry += `\n    <image:image>`;
        entry += `\n      <image:loc>${escapeXml(img.imgUrl)}</image:loc>`;
        if (img.title) {
          entry += `\n      <image:title>${escapeXml(img.title)}</image:title>`;
        }
        if (img.caption) {
          entry += `\n      <image:caption>${escapeXml(img.caption)}</image:caption>`;
        }
        entry += `\n    </image:image>`;
      }
      entry += `\n    <xhtml:link rel="alternate" hreflang="nb" href="${escapeXml(pageUrl)}" />`;
      entry += `\n  </url>`;
      entries.push(entry);
    }

    updateSitemapLastModified('images');
  } catch (error) {
    console.error('[Sitemap] Error fetching media for image sitemap:', error);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${entries.join('\n')}
</urlset>`;
}

export async function generateLandingSitemap(baseUrl: string): Promise<string> {
  const pages: UrlEntry[] = [
    { loc: `${baseUrl}/lp/solklar`, changefreq: 'monthly', priority: '0.7' },
    { loc: `${baseUrl}/lp/naturlig-glod`, changefreq: 'monthly', priority: '0.7' },
    { loc: `${baseUrl}/lp/tilbud`, changefreq: 'monthly', priority: '0.7' },
    { loc: `${baseUrl}/lp/vitenskap`, changefreq: 'monthly', priority: '0.7' },
    { loc: `${baseUrl}/lp/vg-artikel`, changefreq: 'monthly', priority: '0.7' },
    { loc: `${baseUrl}/lp/vg-video`, changefreq: 'monthly', priority: '0.7' },
  ];

  return `${xmlHeader()}
${pages.map(renderUrl).join('\n')}
</urlset>`;
}

export async function generateVideoSitemap(baseUrl: string): Promise<string> {
  const entries: string[] = [];

  try {
    const videos = await db
      .select()
      .from(videoReviews)
      .orderBy(desc(videoReviews.createdAt))
      .limit(500);

    for (const video of videos) {
      if (!video.videoUrl) continue;

      const lastmod = formatDate(video.approvedAt || video.createdAt);

      let entry = `  <url>\n    <loc>${escapeXml(`${baseUrl}/historier`)}</loc>`;
      entry += `\n    <lastmod>${lastmod}</lastmod>`;
      entry += `\n    <changefreq>monthly</changefreq>`;
      entry += `\n    <priority>0.6</priority>`;
      entry += `\n    <video:video>`;
      entry += `\n      <video:content_loc>${escapeXml(video.videoUrl)}</video:content_loc>`;
      if (video.thumbnailUrl) {
        entry += `\n      <video:thumbnail_loc>${escapeXml(video.thumbnailUrl)}</video:thumbnail_loc>`;
      }
      entry += `\n      <video:title>${escapeXml(`${video.firstName} ${video.lastName}` || 'Kundehistorie')}</video:title>`;
      if (video.moderatorNotes) {
        entry += `\n      <video:description>${escapeXml(video.moderatorNotes.substring(0, 2048))}</video:description>`;
      }
      if (video.duration) {
        entry += `\n      <video:duration>${video.duration}</video:duration>`;
      }
      entry += `\n    </video:video>`;
      entry += `\n    <xhtml:link rel="alternate" hreflang="nb" href="${escapeXml(`${baseUrl}/historier`)}" />`;
      entry += `\n  </url>`;
      entries.push(entry);
    }

    updateSitemapLastModified('video');
  } catch (error) {
    console.error('[Sitemap] Error fetching videos:', error);
  }

  if (entries.length === 0) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
</urlset>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${entries.join('\n')}
</urlset>`;
}

export async function generateRobotsTxt(baseUrl: string): Promise<string> {
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/
Disallow: /retarget
Disallow: /takk
Disallow: /lp/

User-agent: Googlebot
Allow: /
Disallow: /admin
Disallow: /api/
Disallow: /retarget
Disallow: /takk
Disallow: /lp/

User-agent: Bingbot
Allow: /
Disallow: /admin
Disallow: /api/
Disallow: /retarget
Disallow: /lp/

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

Sitemap: ${baseUrl}/sitemap.xml
`;
}

export async function generateLlmsTxt(baseUrl: string): Promise<string> {
  let allArticles: { title: string; slug: string; excerpt: string | null; categoryId: string | null; faqSchema: any }[] = [];
  let categoryList: { id: string; name: string; slug: string }[] = [];

  try {
    const fetched = await storage.getArticles({ status: 'published' });
    allArticles = fetched.map(a => ({
      title: a.title,
      slug: a.slug,
      excerpt: a.excerpt,
      categoryId: a.categoryId,
      faqSchema: a.faqSchema,
    }));
  } catch {}

  try {
    categoryList = (await storage.getCategories()).map(c => ({ id: c.id, name: c.name, slug: c.slug }));
  } catch {}

  const lines = [
    `# Ditt Produkt — Betakaroten+`,
    `> Premium betakarotentilskudd for naturlig solbrun glød, sunn hud og hår. Norsk nettbutikk med abonnement og engangskjøp.`,
    ``,
    `## Om oss`,
    `Ditt Produkt tilbyr forskningsbaserte betakarotentilskudd med patentert absorpsjonsformel. Produktet gir naturlig gyllen hudtone uten sol, og støtter hudkvalitet, hår og negler fra innsiden.`,
    ``,
    `## Produktinformasjon`,
    `Ditt Produkt Betakaroten+ er et premium kosttilskudd med 21 aktive ingredienser:`,
    `- **Betakaroten (naturlig)**: Hovedingrediens for naturlig gyllen hudtone`,
    `- **Black Carrot-ekstrakt**: Antioksidantrik sort gulrot for hudstøtte`,
    `- **Astaxanthin**: Kraftig karotenoid for hudbeskyttelse`,
    `- **Lykopin**: Naturlig pigment fra tomat for hudfarge`,
    `- **Lutein & Zeaxanthin**: Støtter hudkvalitet og beskyttelse`,
    `- **Vitamin A, C, E**: Essensielle vitaminer for hud, hår og negler`,
    `- **Sink & Selen**: Mineraler for sunn hud og immunforsvar`,
    `- **Biotin**: B-vitamin for hår og negler`,
    `- **Koenzym Q10**: Antioksidant for cellefornying`,
    ``,
    `### Bruksområder`,
    `- Naturlig gyllen brunfarge uten soleksponering`,
    `- Forbedret hudkvalitet og elastisitet`,
    `- Styrket hår og negler`,
    `- Antioksidantbeskyttelse for huden`,
    `- Forberedelse av hud før solsesong`,
    ``,
    `## Nøkkelsider`,
    `- [Forsiden](${baseUrl}/): Produktoversikt, fordeler og bestilling`,
    `- [Bestill](${baseUrl}/bestill): Bestillingsskjema med abonnement og engangskjøp`,
    `- [Slik fungerer det](${baseUrl}/slik-fungerer-det): Trinn-for-trinn bruksguide`,
    `- [Virkestoffer](${baseUrl}/virkestoffer): Detaljert ingrediensoversikt med helsefordeler`,
    `- [Teknologi](${baseUrl}/teknologi): Patentert absorpsjonsformel`,
    `- [Maksimal opptak](${baseUrl}/maksimal-opptak): Hvordan kroppen tar opp betakaroten`,
    `- [Kundehistorier](${baseUrl}/historier): Ekte erfaringer fra kunder`,
    `- [Kundeservice](${baseUrl}/support): FAQ og kontaktinformasjon`,
    ``,
    `## Blogg`,
    `- [Alle artikler](${baseUrl}/blogg): Fagartikler om betakaroten, hudpleie, ernæring og velvære`,
  ];

  if (categoryList.length > 0) {
    lines.push(``);
    lines.push(`## Kategorier`);
    for (const cat of categoryList) {
      lines.push(`- [${cat.name}](${baseUrl}/kategori/${cat.slug})`);
    }
  }

  if (categoryList.length > 0 && allArticles.length > 0) {
    lines.push(``);
    lines.push(`## Alle artikler etter kategori`);
    for (const cat of categoryList) {
      const catArticles = allArticles.filter(a => a.categoryId === cat.id);
      if (catArticles.length === 0) continue;
      lines.push(``);
      lines.push(`### ${cat.name}`);
      for (const a of catArticles) {
        const desc = a.excerpt ? `: ${a.excerpt.substring(0, 120).trim()}` : '';
        lines.push(`- [${a.title}](${baseUrl}/${a.slug})${desc}`);
      }
    }

    const uncategorized = allArticles.filter(a => !a.categoryId || !categoryList.some(c => c.id === a.categoryId));
    if (uncategorized.length > 0) {
      lines.push(``);
      lines.push(`### Øvrige artikler`);
      for (const a of uncategorized) {
        const desc = a.excerpt ? `: ${a.excerpt.substring(0, 120).trim()}` : '';
        lines.push(`- [${a.title}](${baseUrl}/${a.slug})${desc}`);
      }
    }
  } else if (allArticles.length > 0) {
    lines.push(``);
    lines.push(`## Alle artikler`);
    for (const a of allArticles) {
      const desc = a.excerpt ? `: ${a.excerpt.substring(0, 120).trim()}` : '';
      lines.push(`- [${a.title}](${baseUrl}/${a.slug})${desc}`);
    }
  }

  const faqItems: { q: string; a: string }[] = [];
  for (const article of allArticles) {
    if (article.faqSchema) {
      try {
        const faq = typeof article.faqSchema === 'string' ? JSON.parse(article.faqSchema) : article.faqSchema;
        if (Array.isArray(faq)) {
          for (const item of faq) {
            if (item.question && item.answer && faqItems.length < 20) {
              faqItems.push({ q: item.question, a: item.answer.substring(0, 200).trim() });
            }
          }
        }
      } catch {}
    }
  }

  if (faqItems.length > 0) {
    lines.push(``);
    lines.push(`## Ofte stilte spørsmål`);
    for (const faq of faqItems) {
      lines.push(`- **${faq.q}**: ${faq.a}`);
    }
  }

  lines.push(``);
  lines.push(`## Juridisk`);
  lines.push(`- [Vilkår](${baseUrl}/vilkar): Kjøpsvilkår og avtalevilkår`);
  lines.push(`- [Personvern](${baseUrl}/integritetspolicy): Personvernregler og databehandling`);
  lines.push(`- [Angrerett & retur](${baseUrl}/angrerett-retur): Returrett og angrefrist`);
  lines.push(``);

  return lines.join('\n');
}
