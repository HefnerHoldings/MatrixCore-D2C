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

export function registerAdminLegacyForwardsRoutes(app: Express): void {
  app.get(
    "/api/admin/storefront-legacy-forwards",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await snapshotLegacyForwards());
    }),
  );
}
