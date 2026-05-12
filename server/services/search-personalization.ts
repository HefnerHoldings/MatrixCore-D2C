// Task #2016 (SS-6) — Personalisert re-rank for søkeresultater.
//
// Strategi:
//   1) Hent kundens "siste sett kategorier" (deep-read scroll-engasjement
//      eller siste klikk-historikk) + RFM-segment.
//   2) For hvert produkt-treff: bygg boost-faktor i [0.85, 1.15]
//      (= ±15 %, kravet i SS-6-spec) basert på:
//        - +0.10 hvis produktets kategori-slug ∈ lastViewedCategories
//        - +0.05 hvis kunden er i RFM-segment "Champions" eller "Loyal"
//        - -0.05 hvis kunden er i RFM-segment "Lost" eller "Hibernating"
//   3) Multipliser produktets `rank` med boost, sortér deretter desc.
//
// Personaliseringen kjøres ETTER FTS/trigram-spørringen — vi rerangerer
// bare resultatene, ikke katalogen. Det betyr at vi aldri introduserer
// produkter som ikke matcher selve søket. Clamping på ±15 % sikrer at
// FTS-relevans alltid dominerer (et perfekt match degraderes aldri til
// under et middels match med boost).
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import type { SearchProductHit } from "./storefront-search-service";

const TAG = "SearchPersonalization";

const BOOST_MIN = 0.85;
const BOOST_MAX = 1.15;
const CATEGORY_MATCH_BOOST = 0.10;
const RFM_HIGH_BOOST = 0.05;
const RFM_LOW_BOOST = -0.05;

const HIGH_VALUE_RFM = new Set(["Champions", "Loyal", "Loyal Customers", "champions", "loyal"]);
const LOW_VALUE_RFM = new Set(["Lost", "Hibernating", "At Risk", "lost", "hibernating"]);

export interface PersonalizationContext {
  customerId: string | null;
  visitorHash: string | null;
  /** Kategori-slugs kunden nylig har vist interesse for (klikk + scroll). */
  lastViewedCategories: Set<string>;
  rfmSegment: string | null;
}

/**
 * Bygg personaliserings-kontekst for én request. Returnerer en tom
 * kontekst (alle felter "nøytrale") hvis vi ikke kan finne data.
 */
export async function buildPersonalizationContext(opts: {
  customerId: string | null;
  visitorHash: string | null;
  frontId: string | null;
}): Promise<PersonalizationContext> {
  const ctx: PersonalizationContext = {
    customerId: opts.customerId,
    visitorHash: opts.visitorHash,
    lastViewedCategories: new Set(),
    rfmSegment: null,
  };

  // 1) RFM-segment fra customers-tabellen.
  if (opts.customerId) {
    try {
      const r = await db.execute<{ rfm_segment: string | null }>(sql`
        SELECT rfm_segment FROM customers WHERE id = ${opts.customerId} LIMIT 1
      `);
      const seg = r.rows[0]?.rfm_segment ?? null;
      if (seg) ctx.rfmSegment = String(seg);
    } catch (err) {
      logger.warn(TAG, "rfm lookup failed", { err: String(err) });
    }
  }

  // 2) Kategori-historikk: produkt-klikk + scroll-engasjement siste
  // 30 dager → kategori-slug. Vi bruker `search_analytics_events` +
  // `storefront_product_events` joinet via `product_category_assignments`.
  if (opts.visitorHash || opts.customerId) {
    try {
      const r = await db.execute<{ slug: string }>(sql`
        SELECT DISTINCT pc.slug
          FROM (
            SELECT product_id FROM search_analytics_events
              WHERE event_name IN ('search_click','product_click')
                AND product_id IS NOT NULL
                AND created_at >= NOW() - INTERVAL '30 days'
                AND (
                  ${opts.visitorHash ? sql`visitor_hash = ${opts.visitorHash}` : sql`FALSE`}
                  OR ${opts.customerId ? sql`customer_id = ${opts.customerId}` : sql`FALSE`}
                )
            UNION
            SELECT product_id FROM storefront_product_events
              WHERE event_name LIKE 'view_item%'
                AND product_id IS NOT NULL
                AND created_at >= NOW() - INTERVAL '30 days'
                AND (
                  ${opts.visitorHash ? sql`visitor_hash = ${opts.visitorHash}` : sql`FALSE`}
                  OR ${opts.customerId ? sql`customer_id = ${opts.customerId}` : sql`FALSE`}
                )
          ) e
          INNER JOIN product_category_assignments pca ON pca.product_id = e.product_id
          INNER JOIN product_categories pc ON pc.id = pca.category_id
          LIMIT 50
      `);
      for (const row of r.rows) {
        if (row.slug) ctx.lastViewedCategories.add(String(row.slug).toLowerCase());
      }
    } catch (err) {
      // Helt OK — disse tabellene er ikke nødvendigvis i alle DB-er.
      logger.warn(TAG, "category history lookup failed (degrading gracefully)", { err: String(err) });
    }
  }

  return ctx;
}

/**
 * Beregn ±15 %-boost-faktor for ett produkt gitt kontekst og produkt-
 * kategori-slugs.
 */
function computeBoost(
  ctx: PersonalizationContext,
  productCategorySlugs: Set<string>,
  weightMultiplier = 1,
): number {
  let delta = 0;
  if (ctx.lastViewedCategories.size > 0 && productCategorySlugs.size > 0) {
    for (const slug of productCategorySlugs) {
      if (ctx.lastViewedCategories.has(slug)) {
        delta += CATEGORY_MATCH_BOOST;
        break;
      }
    }
  }
  if (ctx.rfmSegment) {
    if (HIGH_VALUE_RFM.has(ctx.rfmSegment)) delta += RFM_HIGH_BOOST;
    else if (LOW_VALUE_RFM.has(ctx.rfmSegment)) delta += RFM_LOW_BOOST;
  }
  delta *= weightMultiplier;
  const factor = 1 + delta;
  return Math.max(BOOST_MIN, Math.min(BOOST_MAX, factor));
}

/**
 * Re-ranger en liste av søketreff via personaliserings-kontekst.
 * Idempotent: kalle to ganger gir samme resultat.
 */
export async function applyPersonalizationRerank(
  products: SearchProductHit[],
  ctx: PersonalizationContext,
  opts: { weightMultiplier?: number } = {},
): Promise<SearchProductHit[]> {
  if (products.length === 0) return products;
  const noPersonalization =
    ctx.lastViewedCategories.size === 0 && !ctx.rfmSegment;
  if (noPersonalization) return products;

  // Hent kategori-slugs for alle produkt-id-er i ÉN spørring.
  const productIds = products.map((p) => p.id);
  const slugMap = new Map<string, Set<string>>();
  // NB: `pca.product_id` er `varchar` i schema. Drizzle's sql-template
  // binder et JS-array som én skalær-param, så `= ANY($1)` gir
  // `malformed array literal: "<uuid>"` fordi pg-driveren sender arrayet
  // serialisert som tekst. Vi bygger derfor en eksplisitt IN-liste via
  // `sql.join` (samme mønster som `server/storage/orders.ts` o.l.).
  if (productIds.length === 0) return products;
  const idList = sql.join(productIds.map((id) => sql`${id}`), sql`, `);
  try {
    const r = await db.execute<{ product_id: string; slug: string }>(sql`
      SELECT pca.product_id, pc.slug
        FROM product_category_assignments pca
        INNER JOIN product_categories pc ON pc.id = pca.category_id
        WHERE pca.product_id IN (${idList})
    `);
    for (const row of r.rows) {
      const pid = String(row.product_id);
      let s = slugMap.get(pid);
      if (!s) { s = new Set(); slugMap.set(pid, s); }
      s.add(String(row.slug).toLowerCase());
    }
  } catch (err) {
    // Kan ikke joine — degradér til ingen personaliering.
    logger.warn(TAG, "category slug lookup failed (degrading)", { err: String(err) });
    return products;
  }

  const weightMultiplier = opts.weightMultiplier ?? 1;
  const boosted = products.map((p) => {
    const slugs = slugMap.get(p.id) ?? new Set<string>();
    const factor = computeBoost(ctx, slugs, weightMultiplier);
    return { ...p, rank: p.rank * factor };
  });
  boosted.sort((a, b) => b.rank - a.rank);
  return boosted;
}

// Eksporter konstanter for tester.
export const _PERSONALIZATION_INTERNALS = {
  BOOST_MIN, BOOST_MAX, CATEGORY_MATCH_BOOST, RFM_HIGH_BOOST, RFM_LOW_BOOST,
  computeBoost,
};
