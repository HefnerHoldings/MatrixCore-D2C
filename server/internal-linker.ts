import { db } from './db';
import { articles, categories } from '@shared/schema';
import { eq, ne, and, sql } from 'drizzle-orm';

interface LinkSuggestion {
  slug: string;
  title: string;
  relevanceScore: number;
  reason: string;
  suggestedAnchor: string;
}

function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    'og', 'i', 'er', 'det', 'en', 'et', 'på', 'for', 'med', 'som', 'av',
    'til', 'den', 'de', 'har', 'kan', 'vil', 'om', 'fra', 'når', 'hva',
    'ikke', 'men', 'også', 'at', 'din', 'ditt', 'sine', 'alle', 'så',
    'bli', 'blitt', 'var', 'være', 'ble', 'denne', 'dette', 'disse',
    'seg', 'sin', 'sitt', 'mer', 'enn', 'hvor', 'eller', 'da', 'hvis',
    'under', 'over', 'etter', 'ved', 'andre', 'andre', 'noen', 'mange',
    'hver', 'all', 'helt', 'bare', 'du', 'deg', 'vi', 'oss', 'han', 'hun',
  ]);
  
  return text.toLowerCase()
    .replace(/<[^>]*>/g, ' ')
    .replace(/[^a-zA-ZæøåÆØÅ\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 3 && !stopWords.has(w));
}

function calculateKeywordOverlap(keywords1: string[], keywords2: string[]): number {
  const set1 = new Set(keywords1);
  const set2 = new Set(keywords2);
  let overlap = 0;
  set1.forEach(word => {
    if (set2.has(word)) overlap++;
  });
  return overlap;
}

export async function getInternalLinkSuggestions(
  articleId: string,
  articleContent: string,
  articleCategoryId: string | null,
  articleKeywords: string | null,
  limit: number = 7,
): Promise<LinkSuggestion[]> {
  const allArticles = await db.select({
    id: articles.id,
    title: articles.title,
    slug: articles.slug,
    keywords: articles.keywords,
    categoryId: articles.categoryId,
    excerpt: articles.excerpt,
    content: articles.content,
    pillarArticleId: articles.pillarArticleId,
    clusterRole: articles.clusterRole,
  }).from(articles).where(
    and(
      ne(articles.id, articleId),
      eq(articles.status, 'published'),
    )
  );

  if (allArticles.length === 0) return [];

  const [source] = await db.select({
    pillarArticleId: articles.pillarArticleId,
    clusterRole: articles.clusterRole,
  }).from(articles).where(eq(articles.id, articleId)).limit(1);
  const sourceClusterRole = source?.clusterRole || 'standalone';
  const sourcePillarId = sourceClusterRole === 'pillar' ? articleId : source?.pillarArticleId || null;

  const sourceKeywords = extractKeywords(articleContent);
  const sourceKwList = articleKeywords ? articleKeywords.split(',').map(k => k.trim().toLowerCase()) : [];

  const scored: LinkSuggestion[] = allArticles.map(target => {
    let score = 0;
    const reasons: string[] = [];

    const targetClusterRole = target.clusterRole || 'standalone';
    const targetPillarId = targetClusterRole === 'pillar' ? target.id : target.pillarArticleId;
    const sameCluster = sourcePillarId && targetPillarId && sourcePillarId === targetPillarId;
    if (sameCluster) {
      if (sourceClusterRole === 'spoke' && targetClusterRole === 'pillar') {
        score += 5;
        reasons.push('Pillar i samme cluster');
      } else if (sourceClusterRole === 'pillar' && targetClusterRole === 'spoke') {
        score += 4;
        reasons.push('Spoke i samme cluster');
      } else {
        score += 3.5;
        reasons.push('Samme cluster');
      }
    } else if (sourcePillarId && targetPillarId && sourcePillarId !== targetPillarId) {
      score -= 0.75;
    }

    if (articleCategoryId && target.categoryId === articleCategoryId) {
      score += 3;
      reasons.push('Samme kategori');
    }

    const targetKeywords = extractKeywords(target.content || target.excerpt || target.title);
    const overlap = calculateKeywordOverlap(sourceKeywords, targetKeywords);
    const overlapScore = Math.min(overlap / 5, 2);
    score += overlapScore;
    if (overlapScore > 0) reasons.push(`${overlap} felles nøkkelord`);

    const targetKwList = target.keywords ? target.keywords.split(',').map(k => k.trim().toLowerCase()) : [];
    const kwOverlap = sourceKwList.filter(kw => targetKwList.includes(kw)).length;
    if (kwOverlap > 0) {
      score += Math.min(kwOverlap * 1.5, 3);
      reasons.push(`${kwOverlap} matchende søkeord`);
    }

    const titleWords = target.title.toLowerCase().split(/\s+/);
    const titleInContent = titleWords.filter(w => w.length > 4 && articleContent.toLowerCase().includes(w)).length;
    if (titleInContent >= 2) {
      score += 1;
      reasons.push('Tittelord nevnt i tekst');
    }

    let suggestedAnchor = target.title;
    if (target.keywords) {
      const firstKw = target.keywords.split(',')[0].trim();
      if (firstKw.length > 5 && firstKw.length < 60) {
        suggestedAnchor = firstKw.charAt(0).toUpperCase() + firstKw.slice(1);
      }
    }

    return {
      slug: target.slug,
      title: target.title,
      relevanceScore: Math.round(score * 100) / 100,
      reason: reasons.join(', ') || 'Generelt relatert',
      suggestedAnchor,
    };
  });

  return scored
    .filter(s => s.relevanceScore > 0)
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, limit);
}

export async function getInternalLinkContext(
  articleId: string,
  articleContent: string,
  articleCategoryId: string | null,
  articleKeywords: string | null,
): Promise<string> {
  const suggestions = await getInternalLinkSuggestions(articleId, articleContent, articleCategoryId, articleKeywords);
  
  if (suggestions.length === 0) return '';

  let context = '\n\n**Tilgjengelige artikler for internlenking (bruk 3-7 av disse):**\n';
  suggestions.forEach(s => {
    context += `- "${s.title}" → /blogg/${s.slug} (relevans: ${s.relevanceScore}, ${s.reason})\n`;
  });
  
  return context;
}
