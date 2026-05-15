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

export async function getPersonalizedRecommendations(opts: PersonalizedOpts): Promise<RecHit[]> {
  const limit = Math.max(1, Math.min(50, opts.limit ?? 10));
  const exclude = new Set(opts.excludeProductIds ?? []);
  const seen = new Set<string>(exclude);
  const out: RecHit[] = [];

  function push(hit: RecHit) {
    if (seen.has(hit.productId)) return;
    seen.add(hit.productId);
    out.push(hit);
  }

  // Steg 1: kjøpshistorikk + co-purchase
  if (opts.customerId) {
    const recent = await fetchRecentPurchases(opts.customerId, 5);
    for (const pid of recent) {
      if (out.length >= limit) break;
      const co = await getBoughtTogether(pid, 3);
      for (const c of co) {
        if (out.length >= limit) break;
        push({ productId: c.productId, source: "personalized", score: c.lift });
      }
    }
    // Steg 2: similarity til nylige kjøp
    if (out.length < limit) {
      for (const pid of recent) {
        if (out.length >= limit) break;
        const sim = await getSimilarProducts(pid, 3);
        for (const s of sim) {
          if (out.length >= limit) break;
          push({ productId: s.productId, source: "similar", score: s.similarity });
        }
      }
    }
  }

  // Steg 3: trending fallback
  if (out.length < limit) {
    const trending = await fetchTrending(opts.frontId ?? null, 7, limit * 2);
    for (const pid of trending) {
      if (out.length >= limit) break;
      push({ productId: pid, source: "trending", score: 0.5 });
    }
  }

  // Steg 4: bestseller fallback
  if (out.length < limit) {
    const best = await fetchTrending(opts.frontId ?? null, 365, limit * 2);
    for (const pid of best) {
      if (out.length >= limit) break;
      push({ productId: pid, source: "bestseller", score: 0.1 });
    }
  }

  return out.slice(0, limit);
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
async function ensureRecEvents(): Promise<void> {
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
