// Task #2296 — Periodisk feed-rebuild.
//
// Kjører fra `runHourlyTasks` i `server/scheduler/index.ts` og bygger
// alle `product_feeds` som ikke har vært bygget på minst 60 minutter
// (eller aldri har vært bygget). Idempotent — andre kjøring i samme
// time finner ingen kandidater og er en no-op.
//
// Google Merchant Center og Meta Catalog forventer at feed-en er
// fersk; uten denne jobben ville endringer i produkter (priser,
// lager, kanal-overrides, oversettelser) bare rullet ut når noen
// trykket "Re-bygg" manuelt.
import { lt, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { productFeeds } from "@shared/schema";
import { buildAndPersistFeed } from "../services/feed-generator";
import { logger } from "../logger";

const TAG = "FeedRebuild";

export interface FeedRebuildResult {
  attempted: number;
  rebuilt: number;
  failed: number;
}

export async function processFeedRebuild(): Promise<FeedRebuildResult> {
  const cutoff = new Date(Date.now() - 60 * 60 * 1000);
  const candidates = await db.select({ id: productFeeds.id, slug: productFeeds.slug })
    .from(productFeeds)
    .where(or(isNull(productFeeds.lastBuiltAt), lt(productFeeds.lastBuiltAt, cutoff)) as ReturnType<typeof sql>);

  let rebuilt = 0;
  let failed = 0;
  for (const c of candidates) {
    try {
      const r = await buildAndPersistFeed(c.id);
      rebuilt++;
      logger.info(TAG, "Feed rebygget", { id: c.id, slug: c.slug, items: r.itemCount, bytes: r.byteSize });
    } catch (err) {
      failed++;
      logger.warn(TAG, "Feed-rebuild feilet", {
        id: c.id, slug: c.slug,
        err: String(err instanceof Error ? err.message : err).slice(0, 200),
      });
    }
  }
  return { attempted: candidates.length, rebuilt, failed };
}
