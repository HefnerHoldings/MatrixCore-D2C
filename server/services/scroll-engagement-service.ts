import { sql } from "drizzle-orm";
import { db } from "../db";
import { categoryForProduct, type VitaPuraCategory } from "./vita-pura-product-categories";

export const SCROLL_ENGAGEMENT_THRESHOLDS = [50, 90] as const;
export type ScrollEngagementThreshold = (typeof SCROLL_ENGAGEMENT_THRESHOLDS)[number];

const PRODUCT_PATH_RE = /\/produkt\/([a-z0-9][a-z0-9-]*)/i;

export function extractProductSlugFromPage(page: string | null | undefined): string | null {
  if (!page) return null;
  const match = PRODUCT_PATH_RE.exec(page);
  return match ? match[1].toLowerCase() : null;
}

interface DeepReadRow {
  slug: string;
  maxScroll: number;
}

export async function getDeepReadProductSlugs(
  visitorId: string,
  threshold: number = 50,
): Promise<DeepReadRow[]> {
  if (!visitorId) return [];
  const minPct = Math.max(0, Math.min(100, Math.round(threshold)));
  try {
    const result = await db.execute<{ page: string; max_scroll: number }>(sql`
      SELECT page, MAX(scroll_depth_max) AS max_scroll
      FROM touchpoints
      WHERE visitor_id = ${visitorId}
        AND scroll_depth_max IS NOT NULL
        AND page ~* '/produkt/[a-z0-9][a-z0-9-]*'
      GROUP BY page
      HAVING MAX(scroll_depth_max) >= ${minPct}
    `);
    const rows =
      (result as unknown as { rows?: Array<{ page: string; max_scroll: number }> }).rows ?? [];
    const out = new Map<string, number>();
    for (const r of rows) {
      const slug = extractProductSlugFromPage(r.page);
      if (!slug) continue;
      const score = Number(r.max_scroll) || 0;
      const prev = out.get(slug) ?? 0;
      if (score > prev) out.set(slug, score);
    }
    return Array.from(out.entries())
      .map(([slug, maxScroll]) => ({ slug, maxScroll }))
      .sort((a, b) => b.maxScroll - a.maxScroll);
  } catch {
    return [];
  }
}

export async function getDeepReadCategories(
  visitorId: string,
  threshold: number = 50,
): Promise<Set<VitaPuraCategory>> {
  const slugs = await getDeepReadProductSlugs(visitorId, threshold);
  const cats = new Set<VitaPuraCategory>();
  for (const { slug } of slugs) {
    const cat = categoryForProduct(slug, null);
    if (cat) cats.add(cat);
  }
  return cats;
}

export async function hasReachedScrollThreshold(
  visitorId: string,
  threshold: number = 50,
): Promise<boolean> {
  const slugs = await getDeepReadProductSlugs(visitorId, threshold);
  return slugs.length > 0;
}
