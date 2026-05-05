// Task #1060 — Admin-kun-endepunkt som eksponerer in-memory-cache-stats
// for produkt-rating-aggregat (`server/storage/storefront.ts`). Dette er
// samme `getRatingAggregateCacheStats()` som loggene skriver periodisk,
// men eksponert som JSON så admin-diagnose-flaten kan vise hit-rate
// uten at noen må grep'e server-loggen.
//
// I tillegg eksponerer vi en POST-endepunkt for å tømme cachen — nyttig
// for QA / feilsøking når en admin vil tvinge frem ferske aggregater
// uten å måtte restarte serveren.
//
// Task #1069 — Samme behandling for storefront-list-cachen (Task #1061):
// joinen + bilde-spørringen på /products bak en 60 s TTL. Vi viser
// hit-rate, hits, misses og størrelse for begge cachene side om side i
// drift-konsoll/cache-statistikk så ops kan bekrefte at /products
// faktisk serves fra cache.
import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  getRatingAggregateCacheStats,
  invalidateRatingAggregateCache,
  getStorefrontProductsCacheStats,
  invalidateStorefrontProductsCache,
} from "../storage/storefront";

export function registerAdminCacheStatsRoutes(app: Express): void {
  app.get(
    "/api/admin/cache-stats/rating",
    requireAdmin,
    (_req: Request, res: Response) => {
      try {
        const stats = getRatingAggregateCacheStats();
        res.json({
          ...stats,
          fetchedAt: new Date().toISOString(),
        });
      } catch (err) {
        logger.error("AdminCacheStats", "GET rating-cache feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Kunne ikke hente cache-stats" });
      }
    },
  );

  app.post(
    "/api/admin/cache-stats/rating/clear",
    requireAdmin,
    (_req: Request, res: Response) => {
      try {
        const before = getRatingAggregateCacheStats();
        invalidateRatingAggregateCache();
        const after = getRatingAggregateCacheStats();
        res.json({
          cleared: before.size,
          stats: { ...after, fetchedAt: new Date().toISOString() },
        });
      } catch (err) {
        logger.error("AdminCacheStats", "POST rating-cache/clear feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Kunne ikke tømme cache" });
      }
    },
  );

  // Task #1069 — Storefront-list-cache (Task #1061).
  app.get(
    "/api/admin/cache-stats/storefront-products",
    requireAdmin,
    (_req: Request, res: Response) => {
      try {
        const stats = getStorefrontProductsCacheStats();
        res.json({
          ...stats,
          fetchedAt: new Date().toISOString(),
        });
      } catch (err) {
        logger.error("AdminCacheStats", "GET storefront-products-cache feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Kunne ikke hente cache-stats" });
      }
    },
  );

  app.post(
    "/api/admin/cache-stats/storefront-products/clear",
    requireAdmin,
    (_req: Request, res: Response) => {
      try {
        const before = getStorefrontProductsCacheStats();
        invalidateStorefrontProductsCache();
        const after = getStorefrontProductsCacheStats();
        res.json({
          cleared: before.size,
          stats: { ...after, fetchedAt: new Date().toISOString() },
        });
      } catch (err) {
        logger.error("AdminCacheStats", "POST storefront-products-cache/clear feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Kunne ikke tømme cache" });
      }
    },
  );
}
