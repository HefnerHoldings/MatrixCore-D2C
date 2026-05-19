// Task #2303 — Personaliserte produkt-anbefalinger.
//
// Strategi (i prioritert rekkefølge):
//   1) Kjøpshistorikk: produkter kjøpt sammen med nylige kjøp (co-purchase)
//   2) Vector-similarity: lignende produkter til nylig viste (embeddings)
//   3) Trending: bestselgere siste 7 dager
//   4) Bestselger-fallback: alle tider
//
// Anonyme brukere får KUN trending + bestseller (personvern — vi
// indikerer ikke profilering uten samtykke).

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { getBoughtTogether } from "./co-purchase";
import { getSimilarProducts } from "./embeddings";

const TAG = "PersonalizedRecs";

export interface RecHit {
  productId: string;
  source: "bought_together" | "similar" | "trending" | "bestseller" | "personalized";
  score: number;
}

export interface PersonalizedOpts {
  customerId?: string | null;
  visitorHash?: string | null;
  frontId?: string | null;
  excludeProductIds?: string[];
  limit?: number;
  // Task #2499 — A/B-vekter fra `search_ab_experiments`. Multipliseres
  // inn i score pr kilde slik at variant-eksperimenter faktisk endrer
  // rangering (ikke bare merker hva som ble vist). Default-vekter (1)
  // gir samme rangering som før hvis ikke satt.
  weights?: {
    boughtTogether?: number;
    similar?: number;
    trending?: number;
    // Task #2869 — RFM- og kategori-affinitets-vekter. `rfm` skalerer
    // bidraget fra kundens RFM-segment (champions/loyal/at_risk/...),
    // `categoryAffinity` skalerer boost for produkter i kundens
    // top-kategorier basert på 180-dagers kjøps-historikk.
    rfm?: number;
    categoryAffinity?: number;
  };
}

async function fetchRecentPurchases(customerId: string, limit = 10): Promise<string[]> {
  try {
    const r = await db.execute<{ product_id: string } & Record<string, unknown>>(sql`
      SELECT DISTINCT oi.product_id
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.customer_id = ${customerId}
        AND oi.product_id IS NOT NULL
        AND o.created_at > NOW() - INTERVAL '180 days'
      ORDER BY oi.product_id
      LIMIT ${limit}
    `);
    return r.rows.map((row) => String(row.product_id)).filter(Boolean);
  } catch {
    return [];
  }
}

// Task #2869 — RFM-segment-multiplier. Champions/loyal-kunder reagerer
// best på dypere/dyrere anbefalinger, mens "at_risk"/"hibernating" trenger
// trygge bestselgere. Vi multipliserer kandidat-score pr kilde slik at
// RFM påvirker rangering uten å fjerne fallback-kanaler. Verdiene er
// kalibrert konservativt — varianter kan amplifisere via `weights.rfm`.
const RFM_SOURCE_BIAS: Record<string, Partial<Record<RecHit["source"], number>>> = {
  champions:           { personalized: 1.40, similar: 1.25, trending: 0.90, bestseller: 0.80 },
  loyal_customers:     { personalized: 1.30, similar: 1.20, trending: 0.95, bestseller: 0.85 },
  potential_loyalists: { personalized: 1.15, similar: 1.15, trending: 1.05, bestseller: 0.95 },
  new_customers:       { personalized: 0.95, similar: 1.10, trending: 1.20, bestseller: 1.20 },
  promising:           { personalized: 1.05, similar: 1.10, trending: 1.10, bestseller: 1.05 },
  need_attention:      { personalized: 1.05, similar: 1.05, trending: 1.05, bestseller: 1.10 },
  about_to_sleep:      { personalized: 0.90, similar: 0.95, trending: 1.10, bestseller: 1.25 },
  at_risk:             { personalized: 0.85, similar: 0.90, trending: 1.15, bestseller: 1.30 },
  cant_lose_them:      { personalized: 1.20, similar: 1.10, trending: 1.00, bestseller: 1.00 },
  hibernating:         { personalized: 0.80, similar: 0.85, trending: 1.20, bestseller: 1.35 },
  lost:                { personalized: 0.70, similar: 0.80, trending: 1.10, bestseller: 1.40 },
};

async function fetchRfmSegment(customerId: string): Promise<string | null> {
  try {
    const r = await db.execute<{ rfm_segment: string | null }>(sql`
      SELECT rfm_segment FROM customers WHERE id = ${customerId} LIMIT 1
    `);
    const seg = r.rows[0]?.rfm_segment;
    return seg ? String(seg).toLowerCase() : null;
  } catch {
    return null;
  }
}

// Task #2869 — Top-kategori-affinitet. Henter kategoriene en kunde har
// kjøpt mest fra i de siste 180 dagene, vektet etter kjøpsfrekvens. Brukes
// til å boost-e kandidater hvor produktets `category_id` matcher kundens
// preferanser.
async function fetchCategoryAffinity(customerId: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  try {
    const r = await db.execute<{ category_id: string | null; weight: number }>(sql`
      SELECT p.category_id, COUNT(*)::float AS weight
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN products p ON p.id = oi.product_id
      WHERE o.customer_id = ${customerId}
        AND p.category_id IS NOT NULL
        AND o.created_at > NOW() - INTERVAL '180 days'
      GROUP BY p.category_id
      ORDER BY weight DESC
      LIMIT 8
    `);
    const total = r.rows.reduce((s, row) => s + Number(row.weight ?? 0), 0) || 1;
    for (const row of r.rows) {
      if (row.category_id) out.set(String(row.category_id), Number(row.weight) / total);
    }
  } catch {
    /* fall through to empty map */
  }
  return out;
}

async function fetchProductCategories(productIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (productIds.length === 0) return out;
  try {
    const r = await db.execute<{ id: string; category_id: string | null }>(sql`
      SELECT id, category_id FROM products WHERE id = ANY(${productIds}::text[])
    `);
    for (const row of r.rows) {
      if (row.category_id) out.set(String(row.id), String(row.category_id));
    }
  } catch {
    /* ignore — affinity-boost is best-effort */
  }
  return out;
}

async function fetchTrending(frontId: string | null, days: number, limit: number): Promise<string[]> {
  try {
    const frontFilter = frontId
      ? sql`AND EXISTS (SELECT 1 FROM front_products fp WHERE fp.product_id = oi.product_id AND fp.front_id = ${frontId})`
      : sql``;
    const r = await db.execute<{ product_id: string } & Record<string, unknown>>(sql`
      SELECT oi.product_id, COUNT(*)::int AS c
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.created_at > NOW() - INTERVAL '${sql.raw(String(days))} days'
        AND oi.product_id IS NOT NULL
        ${frontFilter}
      GROUP BY oi.product_id
      ORDER BY c DESC
      LIMIT ${limit}
    `);
    return r.rows.map((row) => String(row.product_id));
  } catch {
    return [];
  }
}

// Task #2499 — Personalized recs cache. 30 min TTL pr nøkkel
// (customer eller visitor + front + limit + exclude-fingerprint).
const PERSONALIZED_CACHE_TTL_MS = 30 * 60_000;
let personalizedCacheEnsured: Promise<void> | null = null;
async function ensurePersonalizedCache(): Promise<void> {
  if (personalizedCacheEnsured) return personalizedCacheEnsured;
  personalizedCacheEnsured = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS recommendations_personalized_cache (
          cache_key TEXT PRIMARY KEY,
          front_id VARCHAR,
          customer_id VARCHAR,
          visitor_hash TEXT,
          payload JSONB NOT NULL,
          expires_at TIMESTAMP NOT NULL,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS recommendations_personalized_cache_expires_idx ON recommendations_personalized_cache (expires_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS recommendations_personalized_cache_customer_idx ON recommendations_personalized_cache (customer_id)`);
    } catch (err) {
      logger.warn(TAG, "ensurePersonalizedCache feilet", { err: String(err) });
    }
  })();
  return personalizedCacheEnsured;
}

function buildCacheKey(opts: PersonalizedOpts, limit: number): string | null {
  const id = opts.customerId ? `c:${opts.customerId}` : opts.visitorHash ? `v:${opts.visitorHash}` : null;
  if (!id) return null;
  const exc = (opts.excludeProductIds ?? []).slice().sort().join(",");
  return `${id}|f:${opts.frontId ?? "_"}|n:${limit}|x:${exc}`;
}

async function readPersonalizedCache(key: string): Promise<RecHit[] | null> {
  try {
    const r = await db.execute<{ payload: unknown }>(sql`
      SELECT payload FROM recommendations_personalized_cache
      WHERE cache_key = ${key} AND expires_at > NOW()
      LIMIT 1
    `);
    if (r.rows.length === 0) return null;
    const payload = r.rows[0].payload;
    if (!Array.isArray(payload)) return null;
    return payload as RecHit[];
  } catch {
    return null;
  }
}

async function writePersonalizedCache(key: string, opts: PersonalizedOpts, hits: RecHit[]): Promise<void> {
  try {
    const expiresAt = new Date(Date.now() + PERSONALIZED_CACHE_TTL_MS);
    await db.execute(sql`
      INSERT INTO recommendations_personalized_cache
        (cache_key, front_id, customer_id, visitor_hash, payload, expires_at)
      VALUES
        (${key}, ${opts.frontId ?? null}, ${opts.customerId ?? null}, ${opts.visitorHash ?? null},
         ${JSON.stringify(hits)}::jsonb, ${expiresAt.toISOString()})
      ON CONFLICT (cache_key) DO UPDATE SET
        payload = EXCLUDED.payload,
        expires_at = EXCLUDED.expires_at
    `);
  } catch (err) {
    logger.warn(TAG, "writePersonalizedCache feilet", { err: String(err) });
  }
}

export async function invalidatePersonalizedCache(customerId?: string | null): Promise<void> {
  await ensurePersonalizedCache();
  try {
    if (customerId) {
      await db.execute(sql`DELETE FROM recommendations_personalized_cache WHERE customer_id = ${customerId}`);
    } else {
      await db.execute(sql`DELETE FROM recommendations_personalized_cache WHERE expires_at <= NOW()`);
    }
  } catch (err) {
    logger.warn(TAG, "invalidatePersonalizedCache feilet", { err: String(err) });
  }
}

export async function getPersonalizedRecommendations(opts: PersonalizedOpts): Promise<RecHit[]> {
  const limit = Math.max(1, Math.min(50, opts.limit ?? 10));
  const wBought = opts.weights?.boughtTogether ?? 1;
  const wSimilar = opts.weights?.similar ?? 1;
  const wTrending = opts.weights?.trending ?? 1;
  const wRfm = opts.weights?.rfm ?? 1;
  const wAffinity = opts.weights?.categoryAffinity ?? 1;
  const hasCustomWeights =
    wBought !== 1 || wSimilar !== 1 || wTrending !== 1 || wRfm !== 1 || wAffinity !== 1;

  // Cache-oppslag (kun for kjent customer eller stabil visitor + ingen
  // variant-vekter — variant-rangering må ikke deles på tvers av
  // kontroll og treatment).
  await ensurePersonalizedCache();
  const cacheKey = hasCustomWeights ? null : buildCacheKey(opts, limit);
  if (cacheKey) {
    const cached = await readPersonalizedCache(cacheKey);
    if (cached && cached.length > 0) return cached.slice(0, limit);
  }

  const exclude = new Set(opts.excludeProductIds ?? []);
  const seen = new Set<string>(exclude);
  // Task #2499 — Samle alle kandidater først, vekt-multipliser pr kilde,
  // sorter, og slice. Det er forskjellen som gjør at en variant med
  // f.eks. weights.similar=2 faktisk leder lignende-treff over
  // bought-together-treff når scoren ellers ville vært knapp.
  const candidates: RecHit[] = [];
  function push(hit: RecHit, weight: number) {
    if (seen.has(hit.productId)) return;
    seen.add(hit.productId);
    candidates.push({ ...hit, score: hit.score * weight });
  }

  // Task #2869 — RFM-segment + kategori-affinitet hentes parallelt med
  // kjøps-historikken. Begge er best-effort — får vi `null`/tom map
  // faller vi tilbake på rene vekt-multipliers fra A/B-rammeverket.
  const [rfmSegment, categoryAffinity] = opts.customerId
    ? await Promise.all([
        fetchRfmSegment(opts.customerId),
        fetchCategoryAffinity(opts.customerId),
      ])
    : [null, new Map<string, number>()];

  if (opts.customerId) {
    const recent = await fetchRecentPurchases(opts.customerId, 5);
    for (const pid of recent) {
      const co = await getBoughtTogether(pid, 5);
      for (const c of co) {
        push({ productId: c.productId, source: "personalized", score: c.lift }, wBought);
      }
      const sim = await getSimilarProducts(pid, 5);
      for (const s of sim) {
        push({ productId: s.productId, source: "similar", score: s.similarity }, wSimilar);
      }
    }
  }

  if (candidates.length < limit) {
    const trending = await fetchTrending(opts.frontId ?? null, 7, limit * 2);
    trending.forEach((pid, idx) => {
      push({ productId: pid, source: "trending", score: 0.5 - idx * 0.01 }, wTrending);
    });
  }
  if (candidates.length < limit) {
    const best = await fetchTrending(opts.frontId ?? null, 365, limit * 2);
    best.forEach((pid, idx) => {
      push({ productId: pid, source: "bestseller", score: 0.1 - idx * 0.001 }, 1);
    });
  }

  // Task #2869 — Appliser RFM-segment-bias og kategori-affinitets-boost
  // FØR sortering. RFM-bias-tabellen multipliserer pr kilde (personalized
  // for champions etc.), affinity-boost løfter produkter i kundens
  // top-kategorier proporsjonalt med deres andel av kjøpene siste 180 d.
  const segBias = rfmSegment ? RFM_SOURCE_BIAS[rfmSegment] : undefined;
  const productCategories = categoryAffinity.size > 0
    ? await fetchProductCategories(candidates.map((c) => c.productId))
    : new Map<string, string>();
  for (const c of candidates) {
    if (segBias && wRfm > 0) {
      const factor = segBias[c.source];
      if (factor != null && factor !== 1) {
        const blended = 1 + (factor - 1) * wRfm;
        c.score *= blended;
      }
    }
    if (productCategories.size > 0 && wAffinity > 0) {
      const catId = productCategories.get(c.productId);
      const share = catId ? categoryAffinity.get(catId) : undefined;
      if (share && share > 0) {
        // share ∈ (0, 1]; full match (alle kjøp i samme kategori) ⇒ +0.5 score.
        c.score *= 1 + 0.5 * share * wAffinity;
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const final = candidates.slice(0, limit);
  if (cacheKey && final.length > 0) {
    void writePersonalizedCache(cacheKey, opts, final);
  }
  return final;
}

// Task #2499 — Trending feed (rullende vindu på purchase-events).
// Eksponert separat fra getPersonalizedRecommendations for å støtte
// "Trending"-widget på Hjem og e-post.
export async function getTrendingProducts(opts: {
  frontId?: string | null;
  days?: number;
  limit?: number;
}): Promise<RecHit[]> {
  const days = Math.max(1, Math.min(90, opts.days ?? 7));
  const limit = Math.max(1, Math.min(50, opts.limit ?? 10));
  const ids = await fetchTrending(opts.frontId ?? null, days, limit);
  return ids.map((productId, idx) => ({
    productId,
    source: "trending" as const,
    score: 1 - idx / Math.max(1, ids.length),
  }));
}

export interface RecommendationLogInput {
  frontId: string | null;
  blockType: "bought_together" | "similar" | "personalized" | "trending" | "bestseller";
  sourceProductId?: string | null;
  productId: string;
  customerId?: string | null;
  visitorHash?: string | null;
  experimentId?: string | null;
  variantKey?: string | null;
  eventName: "impression" | "click" | "add_to_cart" | "purchase";
  position?: number | null;
}

let recEventsEnsured: Promise<void> | null = null;
export async function ensureRecEvents(): Promise<void> {
  if (recEventsEnsured) return recEventsEnsured;
  recEventsEnsured = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS recommendation_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          block_type TEXT NOT NULL,
          source_product_id VARCHAR,
          product_id VARCHAR,
          customer_id VARCHAR,
          visitor_hash TEXT,
          experiment_id VARCHAR,
          variant_key TEXT,
          event_name TEXT NOT NULL,
          position INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS recommendation_events_block_idx ON recommendation_events (block_type, event_name)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS recommendation_events_source_idx ON recommendation_events (source_product_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS recommendation_events_exp_idx ON recommendation_events (experiment_id, variant_key)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS recommendation_events_created_idx ON recommendation_events (created_at)`);
    } catch (err) {
      logger.warn(TAG, "ensureRecEvents feilet", { err: String(err) });
    }
  })();
  return recEventsEnsured;
}

export async function logRecommendationEvent(input: RecommendationLogInput): Promise<void> {
  await ensureRecEvents();
  try {
    await db.execute(sql`
      INSERT INTO recommendation_events
        (front_id, block_type, source_product_id, product_id, customer_id, visitor_hash, experiment_id, variant_key, event_name, position)
      VALUES
        (${input.frontId}, ${input.blockType}, ${input.sourceProductId ?? null}, ${input.productId},
         ${input.customerId ?? null}, ${input.visitorHash ?? null}, ${input.experimentId ?? null}, ${input.variantKey ?? null},
         ${input.eventName}, ${input.position ?? null})
    `);
  } catch (err) {
    logger.warn(TAG, "logRecommendationEvent feilet", { err: String(err) });
  }
}
