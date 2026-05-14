// Task #585 — Admin-API for å lese telemetri om hvilke v1-endepunkter
// som fortsatt round-tripper gjennom legacy-koden via `callLegacy`.
//
// In-memory teller (rullerende 24t-vindu) inkrementeres inni `callLegacy`
// i `server/routes/storefront-v1.ts`. Dette endepunktet eksponerer en
// snapshot for admin-dashbordet (storefront-deploy-panelet) slik at
// drift kan se "i siste 1h/24h, hvor mange /portal/me-kall gikk
// fortsatt via legacy?". Når et endepunkt har 0 forwards over en
// lengre periode er det trygt å løfte ut av legacy-stien.

import type { Express } from "express";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { snapshotLegacyForwards } from "../services/legacy-forwarding-telemetry";
import {
  STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS,
  getStorefrontLegacyForwardsPruneLastRun,
  getStorefrontLegacyForwardsPruneLastSuccessAt,
} from "../scheduler/storefront-legacy-forwards-prune";

export function registerAdminLegacyForwardsRoutes(app: Express): void {
  app.get(
    "/api/admin/storefront-legacy-forwards",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await snapshotLegacyForwards());
    }),
  );

  // Task #2269 — Prune-status (siste kjøring + stale-watch) for
  // `storefront_legacy_forwards_prune`-jobben. Drift bruker dette til å
  // bekrefte at den nattlige opprydningen faktisk kjører.
  app.get(
    "/api/admin/storefront-legacy-forwards/prune-status",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const [lastRun, lastSuccessAt] = await Promise.all([
        getStorefrontLegacyForwardsPruneLastRun(),
        getStorefrontLegacyForwardsPruneLastSuccessAt(),
      ]);
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    }),
  );
}
